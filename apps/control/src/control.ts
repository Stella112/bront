// BRONT control service (node:http, 127.0.0.1). Holds the demo maker/auditor/operator ML-DSA-87 keys
// server-side; the browser never sees a key. Requests that come from the internet through Caddy carry
// `X-Bront-Public: 1` (set by the proxy): admin actions then need `X-Admin-Token`, demo refusals are
// rate-limited (per IP and globally), and only one action runs at a time.
//
// GET  /state | /pending | /firmware/phone | /runs
// POST /register-request                    (agents: auto-approved when local; phones: pending)
// POST /approve-registration {machineId}    [admin]
// POST /machines/revoke {machineId}         [admin]
// POST /release/approve {deviceClass, version, manifestHash}  [admin]
// POST /demo/attacker-push | rollback | replay | classical | agent-overspend | agent-pay-now
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { Hex } from "viem";
import { DEVICE_CLASS } from "@bront/scripts";
import { dep, read, classHash, fmtV, blockTime } from "./chain.js";
import { relayerHealth } from "./relayer-client.js";
import { appendRun, findMachine, loadMachines, recentRuns, upsertMachine } from "./store.js";
import {
  AGENT_PORTS, agentStatus, approveRegistration, approveRelease, checkRequest, demoAgent, demoAttackerPush,
  demoClassical, demoReplay, demoRollback, phoneFirmware, revokeMachine, type Step,
} from "./actions.js";

void DEVICE_CLASS;
const PORT = Number(process.env.CONTROL_PORT ?? 8791);
const ADMIN = process.env.CONTROL_ADMIN_TOKEN ?? "";
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

// ---- limits for public callers
const ipHits = new Map<string, number[]>();
let globalHits: number[] = [];
function limited(ip: string, perIp = 8, global = 40): boolean {
  const now = Date.now();
  const mine = (ipHits.get(ip) ?? []).filter((t) => now - t < 10 * 60_000);
  globalHits = globalHits.filter((t) => now - t < 60 * 60_000);
  if (mine.length >= perIp || globalHits.length >= global) return true;
  mine.push(now);
  ipHits.set(ip, mine);
  globalHits.push(now);
  return false;
}
let busy: string | null = null;
async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (busy) throw Object.assign(new Error(`busy: ${busy}`), { status: 409 });
  busy = name;
  try {
    return await fn();
  } finally {
    busy = null;
  }
}

// ---- state (cached; one shared in-flight read)
let cache: { at: number; v: unknown } | undefined;
let inflight: Promise<unknown> | undefined;
async function state() {
  if (cache && Date.now() - cache.at < 5_000) return cache.v;
  inflight ??= buildState().then((v) => ((cache = { at: Date.now(), v }), v)).finally(() => (inflight = undefined));
  return inflight;
}

async function buildState() {
  const now = await blockTime();
  const day = now / 86400n;
  const fresh = BigInt(dep.params.freshnessSeconds);
  const machines = await Promise.all(loadMachines().map(async (m) => {
    const [mc, last, fw, spent, bal] = await Promise.all([
      read<any>("FleetRegistry", "getMachine", [m.machineId]),
      read<bigint | number>("Attestation", "lastFreshAt", [m.machineId]),
      read<number>("Attestation", "firmwareVersion", [m.machineId]),
      read<bigint>("MachineWallet", "spentOnDay", [m.machineId, day]),
      read<bigint>("MachineWallet", "balanceOf", [m.machineId]),
    ]);
    const t = BigInt(last);
    return {
      machineId: m.machineId, label: m.label, kind: m.kind, deviceClass: m.deviceClass, shortCode: m.shortCode, status: m.status,
      registered: mc.registered, revoked: mc.revoked, attestedFirmware: Number(fw) ? fmtV(Number(fw)) : null,
      lastAttestationAgeSec: t ? Number(now - t) : null, attestationFresh: t > 0n && t + fresh >= now,
      spentToday: Number(spent) / 1e6, dailyCap: Number(dep.params.dailyCap) / 1e6, balance: Number(bal) / 1e6, txs: m.txs.slice(-6),
    };
  }));
  const count = Number(await read<bigint>("ReleaseRegistry", "releaseCount"));
  const rels = await Promise.all(Array.from({ length: count }, (_, i) => read<any>("ReleaseRegistry", "getRelease", [BigInt(i)])));
  const labels = Object.fromEntries(Object.entries(dep.deviceClasses ?? {}).map(([k, v]) => [String(v).toLowerCase(), k]));
  const releases = rels.map((r, i) => ({
    id: i, deviceClass: labels[String(r.deviceClass).toLowerCase()] ?? "other", version: fmtV(Number(r.version)), manifestHash: r.manifestHash,
    approvals: ["maker", "auditor", "operator"].filter((_, b) => (Number(r.approvalMask) >> b) & 1),
    status: r.revoked ? "revoked" : r.approved ? "approved" : "pending",
  })).reverse();
  const [agents, relayer, weak] = await Promise.all([
    Promise.all(AGENT_PORTS.map(agentStatus)),
    relayerHealth(),
    read<bigint>("fUSD", "balanceOf", [dep.contracts.ClassicalMachineWallet]),
  ]);
  return {
    network: { name: "QoreChain Diana testnet", evmChainId: 9800, explorer: "https://explore.qore.network" },
    contracts: dep.contracts, deviceClasses: dep.deviceClasses, serviceProvider: dep.payees.chargingStation,
    blockTime: Number(now), relayer, agents: agents.filter(Boolean), machines, releases,
    lastApproved: Object.fromEntries(await Promise.all(Object.keys(dep.deviceClasses ?? {}).map(async (k) => {
      const v = Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [classHash(k)]));
      return [k, v ? fmtV(v) : null];
    }))),
    classicalWalletFusd: Number(weak) / 1e6,
    phoneFirmware: phoneFirmware(),
    runs: recentRuns().slice(0, 10),
    busy,
  };
}

// ---- http
function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": process.env.DASHBOARD_ORIGIN ?? "*", "access-control-allow-headers": "content-type, x-admin-token" });
  res.end(ser(body));
}
async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const c of req) { n += (c as Buffer).length; if (n > 64 * 1024) throw Object.assign(new Error("body too large"), { status: 413 }); chunks.push(c as Buffer); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch { throw Object.assign(new Error("invalid JSON"), { status: 400 }); }
}

async function runDemo(name: string, fn: () => Promise<Step[]>) {
  const startedAt = new Date().toISOString();
  const steps = await exclusive(name, fn);
  const run = { name, startedAt, finishedAt: new Date().toISOString(), allMatched: steps.every((s) => s.ok !== false), steps };
  appendRun(run);
  cache = undefined;
  return run;
}

createServer(async (req, res) => {
  const pub = req.headers["x-bront-public"] === "1";
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
  const url = (req.url ?? "/").replace(/^\/api\/control/, "") || "/";
  const admin = !pub || (ADMIN.length >= 16 && req.headers["x-admin-token"] === ADMIN);
  const needAdmin = () => { if (!admin) throw Object.assign(new Error("admin token required"), { status: 401 }); };
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && url === "/state") return send(res, 200, await state());
    if (req.method === "GET" && url === "/pending") return send(res, 200, loadMachines().filter((m) => m.status !== "registered"));
    if (req.method === "GET" && url === "/firmware/phone") return send(res, 200, phoneFirmware());
    if (req.method === "GET" && url === "/runs") return send(res, 200, recentRuns());
    if (req.method === "GET" && url.startsWith("/machine/")) {
      const m = findMachine(url.slice(9));
      if (!m) return send(res, 404, { error: "unknown machine" });
      const mc = await read<any>("FleetRegistry", "getMachine", [m.machineId]);
      return send(res, 200, { machineId: m.machineId, shortCode: m.shortCode, status: m.status, registered: mc.registered, revoked: mc.revoked, txs: m.txs });
    }
    if (req.method !== "POST") return send(res, 404, { error: "not found" });

    if (url === "/register-request") {
      if (pub && limited(ip, 5, 30)) return send(res, 429, { error: "rate limited" });
      const rec = checkRequest(await body(req));
      if (pub && rec.kind !== "phone") return send(res, 403, { error: "only phones may register from the internet" });
      if (loadMachines().filter((m) => m.status === "pending").length >= 50) return send(res, 503, { error: "too many pending requests" });
      const existing = findMachine(rec.machineId);
      if (!existing) upsertMachine(rec);
      // VPS agents are provisioned by the operator of this host: the maker approves them automatically.
      if (!pub && rec.kind === "agent" && (existing?.status ?? "pending") !== "registered") {
        const done = await exclusive("register agent", () => approveRegistration(rec.machineId));
        cache = undefined;
        return send(res, 200, done);
      }
      return send(res, 200, findMachine(rec.machineId));
    }
    if (url === "/approve-registration") {
      needAdmin();
      const b = await body(req);
      const done = await exclusive("approve registration", () => approveRegistration(String(b.machineId)));
      cache = undefined;
      return send(res, 200, done);
    }
    if (url === "/machines/revoke") {
      needAdmin();
      const b = await body(req);
      return send(res, 200, await runDemo("operator revokes machine", () => revokeMachine(b.machineId as Hex)));
    }
    if (url === "/release/approve") {
      needAdmin();
      const b = await body(req);
      return send(res, 200, await runDemo(`approve ${b.deviceClass} ${b.version}`, () => approveRelease(String(b.deviceClass), String(b.version), b.manifestHash as Hex)));
    }
    const demo = url.match(/^\/demo\/([a-z-]+)$/)?.[1];
    if (demo) {
      if (pub && limited(ip)) return send(res, 429, { error: "rate limited — the demo spends real testnet gas; try again later" });
      const fns: Record<string, () => Promise<Step[]>> = {
        "attacker-push": demoAttackerPush,
        rollback: demoRollback,
        replay: demoReplay,
        classical: demoClassical,
        "agent-overspend": () => demoAgent(AGENT_PORTS[0], "overspend"),
        "agent-pay-now": () => demoAgent(AGENT_PORTS[0], "pay-now"),
      };
      if (!fns[demo]) return send(res, 404, { error: "unknown demo" });
      return send(res, 200, await runDemo(demo, fns[demo]));
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    const err = e as Error & { status?: number };
    send(res, err.status ?? 500, { error: String(err.message).split("\n")[0] });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`BRONT control on http://127.0.0.1:${PORT}`));
