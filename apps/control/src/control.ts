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
// POST /release/recall {releaseId, reason, severity}           [admin] (2-of-3: maker + auditor sign)
// GET  /providers                           active provider machines (from the local agents' /status)
// POST /job {providerId, paymentId, payload}  forwards a buyer's job to the local provider agent (public, rate-limited)
// GET  /proof?machine=&feature=&result=     every claim as a row with a testnet tx hash (10.1)
// GET  /maker                               Bront Devices: keys, products, releases, recalls, sealed fixes, advisories (10.2)
// GET  /vault/<file>                        sealed fix envelopes (ciphertext; public on purpose) + their .sig.json
// POST /fund-native {machineId, address}     LOCAL ONLY: 1 test QOR, once per registered machine, so its own native
//                                            account can register its ML-KEM-1024 key (MsgRegisterKEMKey)
// POST /demo/attacker-push | rollback | replay | classical | agent-overspend | agent-pay-now
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { relayerAccount, sendNative, NET } from "@bront/scripts";
import { keccak256, toBytes } from "viem";
import { proofRows, rollupRows } from "./proof.js";
import { incidentList, incidentState, processIncidents } from "./incidents.js";
import type { Hex } from "viem";
import { DEVICE_CLASS } from "@bront/scripts";
import { dep, read, classHash, fmtV, blockTime } from "./chain.js";
import { relayerHealth } from "./relayer-client.js";
import { appendRun, findMachine, loadMachines, recentRuns, upsertMachine } from "./store.js";
import {
  AGENT_PORTS, agentStatus, approveRegistration, approveRelease, checkRequest, demoAgent, demoAttackerPush,
  demoClassical, demoReplay, demoRollback, operatorOverride, phoneFirmware, recallRelease, resolveDispute, revokeMachine, setVelocity, unfreeze, type Step,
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
    const [mc, last, fw, spent, bal, relId] = await Promise.all([
      read<any>("FleetRegistry", "getMachine", [m.machineId]),
      read<bigint | number>("Attestation", "lastFreshAt", [m.machineId]),
      read<number>("Attestation", "firmwareVersion", [m.machineId]),
      read<bigint>("MachineWallet", "spentOnDay", [m.machineId, day]),
      read<bigint>("MachineWallet", "balanceOf", [m.machineId]),
      read<bigint>("Attestation", "lastReleaseId", [m.machineId]),
    ]);
    const t = BigInt(last);
    const stoppedByRecall = t > 0n && (await read<boolean>("ReleaseRegistry", "isBlockedByRecall", [relId]));
    return {
      machineId: m.machineId, label: m.label, kind: m.kind, deviceClass: m.deviceClass, shortCode: m.shortCode, status: m.status,
      role: mc.registered ? (Number(mc.kind) === 1 ? "provider" : "consumer") : m.role ?? "consumer",
      category: m.category ?? null, kemKeyBound: mc.registered && mc.kemKeyHash !== "0x" + "0".repeat(64),
      lastReleaseId: t > 0n ? Number(relId) : null, stoppedByRecall,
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
    status: r.recalled ? (Number(r.recallSeverity) === 2 ? "recalled" : "recalled (advisory)") : r.revoked ? "revoked" : r.approved ? "approved" : "pending",
    recall: r.recalled || Number(r.recallMask) ? {
      done: r.recalled, severity: Number(r.recallSeverity), reasonHash: r.recallReason, at: Number(r.recalledAt) || null,
      votes: ["maker", "auditor", "operator"].filter((_, b) => (Number(r.recallMask) >> b) & 1),
    } : null,
  })).reverse();
  const [agents, relayer, weak] = await Promise.all([
    Promise.all(AGENT_PORTS.map(agentStatus)),
    relayerHealth(),
    read<bigint>("fUSD", "balanceOf", [dep.contracts.ClassicalMachineWallet]),
  ]);
  return {
    network: { name: "QoreChain Diana testnet", evmChainId: 9800, explorer: "https://explore.qore.network" },
    contracts: dep.contracts, deviceClasses: dep.deviceClasses, categories: dep.categories ?? {}, maker: dep.maker ?? null,
    providers: machines.filter((m) => m.role === "provider"),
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

/** pqcKeyStatus precompile (0x…0A02): (registered, algorithmId, pubkey, possessionProven) — 4 values, spike S3. */
async function pqcKeyStatus(evmAddress: string) {
  const { publicClient } = await import("@bront/scripts");
  const { encodeFunctionData, decodeAbiParameters, parseAbi } = await import("viem");
  const raw = await publicClient.call({
    to: "0x0000000000000000000000000000000000000a02",
    data: encodeFunctionData({ abi: parseAbi(["function pqcKeyStatus(address)"]), functionName: "pqcKeyStatus", args: [evmAddress as `0x${string}`] }),
  });
  const [registered, algorithmId, , possessionProven] = decodeAbiParameters([{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }], raw.data!);
  return { precompile: "0x…0A02", registered, algorithmId: Number(algorithmId), algorithm: Number(algorithmId) === 1 ? "ML-DSA-87" : String(algorithmId), possessionProven };
}

/** Machine trust passport (9.5): everything from chain (+ the machine's own public /status for its native account). */
async function passport(idRaw: string) {
  const id = idRaw.toLowerCase();
  if (!/^0x[0-9a-f]{64}$/.test(id)) throw Object.assign(new Error("machine id must be bytes32 hex"), { status: 400 });
  const now = await blockTime();
  const day = now / 86400n;
  const m = await read<any>("FleetRegistry", "getMachine", [id]);
  if (!m.registered) throw Object.assign(new Error("unknown machine"), { status: 404 });
  const [last, fw, relId, credential, hw] = await Promise.all([
    read<bigint | number>("Attestation", "lastFreshAt", [id]), read<number>("Attestation", "firmwareVersion", [id]),
    read<bigint>("Attestation", "lastReleaseId", [id]), read<boolean>("FleetRegistry", "hasActiveCredential", [id]),
    read<[boolean, string, string]>("HardwareKeyRegistry" as any, "hardwareKey", [id]),
  ]);
  const rel = BigInt(last) > 0n ? await read<any>("ReleaseRegistry", "getRelease", [relId]) : null;
  const labels = Object.fromEntries(Object.entries(dep.deviceClasses ?? {}).map(([k, v]) => [String(v).toLowerCase(), k]));
  const catLabels = Object.entries(dep.categories ?? {});
  const spend = [];
  for (const [label, hash] of catLabels) {
    const [cap, perTx] = await read<[bigint, bigint, bigint]>("MachineWallet", "categoryPolicy", [id, hash]);
    const allowed = await read<boolean>("MachineWallet", "isCategoryAllowed", [id, hash]);
    if (!allowed) continue;
    const spent = await read<bigint>("MachineWallet", "categorySpentOnDay", [id, hash, day]);
    spend.push({ category: label, spentToday: Number(spent) / 1e6, dailyCap: Number(cap) / 1e6, perTxMax: Number(perTx) / 1e6 });
  }
  const rec = findMachine(id);
  const statuses = rec?.kind === "agent" ? await Promise.all(AGENT_PORTS.map(agentStatus)) : [];
  const agentIdx = statuses.findIndex((a) => a?.machineId?.toLowerCase() === id);
  const agent = agentIdx >= 0 ? statuses[agentIdx] : null;
  const nativeAccount = agent?.kem?.account ?? null;
  let pqc = null;
  if (nativeAccount) {
    const { qoreAddresses } = await import("@qorechain/sdk");
    pqc = { account: nativeAccount, ...(await pqcKeyStatus(qoreAddresses({ cosmos: nativeAccount }).evm)) };
  }
  const zero = "0x" + "0".repeat(64);
  const rows = (await proofRows()).filter((r) => r.machineId?.toLowerCase() === id).slice(0, 20);
  return {
    machineId: id, label: rec?.label ?? null, kind: rec?.kind === "agent" ? "VPS edge node (Bront Node)" : rec?.kind === "phone" ? "phone (Bront Phone Node)" : null,
    makerCredential: { active: credential, makerKeyHash: m.makerKeyHash, maker: "Bront Devices (demo manufacturer run by the BRONT team)" },
    deviceClass: labels[String(m.deviceClass).toLowerCase()] ?? m.deviceClass,
    role: Number(m.kind) === 1 ? "provider" : "consumer", serviceCategory: Number(m.kind) === 1 ? (catLabels.find(([, h]) => h.toLowerCase() === String(m.serviceCategory).toLowerCase())?.[0] ?? m.serviceCategory) : null,
    revoked: m.revoked,
    release: rel ? {
      id: Number(relId), version: fmtV(Number(rel.version)), manifestHash: rel.manifestHash,
      approvals: ["maker", "auditor", "operator"].filter((_, b) => (Number(rel.approvalMask) >> b) & 1),
      recalled: rel.recalled, recallSeverity: Number(rel.recallSeverity) || null,
      blockedByRecall: await read<boolean>("ReleaseRegistry", "isBlockedByRecall", [relId]),
    } : null,
    attestation: { lastAt: Number(last) || null, ageSec: BigInt(last) ? Number(now - BigInt(last)) : null, fresh: BigInt(last) > 0n && BigInt(last) + BigInt(dep.params.freshnessSeconds) >= now, firmware: Number(fw) ? fmtV(Number(fw)) : null },
    kemKeyBound: m.kemKeyHash !== zero, kemKeyHash: m.kemKeyHash,
    hardwareKeyBound: hw[0],
    nativeAccountPqcKeyStatus: pqc,
    spendToday: spend, balance: Number(await read<bigint>("MachineWallet", "balanceOf", [id])) / 1e6,
    txs: rows.map((r) => ({ at: r.at, feature: r.feature, detail: r.detail, result: r.result, reason: r.reason, evmHash: r.evmHash, explorerUrl: r.explorerUrl })),
    agentStatus: agentIdx >= 0 ? `/agents/${agentIdx + 1}/status` : null,
  };
}

const VAULT = new URL("../../data/vault/", import.meta.url);
const FUNDED = new URL("../../data/native-funded.json", import.meta.url);
const RECALLS = new URL("../../data/recalls.json", import.meta.url);

/** Bront Devices public page data: everything from chain (+ recall reason texts the maker published). */
async function makerPage() {
  const rows = await proofRows();
  const tx = (pred: (r: (typeof rows)[number]) => boolean) => rows.filter(pred).map((r) => ({ detail: r.detail, evmHash: r.evmHash, explorerUrl: r.explorerUrl, at: r.at }));
  const count = Number(await read<bigint>("ReleaseRegistry", "releaseCount"));
  const recallTexts = existsSync(RECALLS) ? JSON.parse(readFileSync(RECALLS, "utf8")) : {};
  const labels = Object.fromEntries(Object.entries(dep.deviceClasses ?? {}).map(([k, v]) => [String(v).toLowerCase(), k]));
  const releases = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const r = await read<any>("ReleaseRegistry", "getRelease", [BigInt(i)]);
    const re = new RegExp(`^release #${i}[: ]`);
    return {
      id: i, product: labels[String(r.deviceClass).toLowerCase()] === "bront-edge-node" ? "Bront Node" : labels[String(r.deviceClass).toLowerCase()] === "bront-phone-web" ? "Bront Phone Node" : labels[String(r.deviceClass).toLowerCase()] === "bront-journal-demo" ? "Cross-VM journal demo class (no machine runs it)" : "other",
      version: fmtV(Number(r.version)), manifestHash: r.manifestHash,
      status: r.recalled ? (Number(r.recallSeverity) === 2 ? "recalled" : "recalled (advisory)") : r.revoked ? "revoked" : r.approved ? "approved" : "pending (not approved)",
      approvals: ["maker", "auditor", "operator"].filter((_, b) => (Number(r.approvalMask) >> b) & 1),
      txs: tx((x) => (x.feature === "release" || x.feature === "recall") && re.test(x.detail)),
      recall: r.recalled ? {
        severity: Number(r.recallSeverity), reasonHash: r.recallReason, reason: recallTexts[String(i)]?.reason ?? null,
        correction: recallTexts[String(i)]?.correction ?? null, at: Number(r.recalledAt),
      } : null,
    };
  }));
  const nFix = Number(await read<bigint>("FixChannel", "fixCount"));
  const fixes = await Promise.all(Array.from({ length: nFix }, async (_, i) => {
    const id = await read<string>("FixChannel", "fixIds", [BigInt(i)]);
    const f = await read<any>("FixChannel", "getFix", [id]);
    const [recipients, acks, recallToPublish, medianAck] = await read<any[]>("FixChannel", "fixStats", [id]);
    return {
      fixId: id, recalledReleaseId: Number(f.recalledReleaseId), fixedReleaseId: Number(f.fixedReleaseId), envelopeHash: f.envelopeHash, vaultUri: f.vaultUri,
      publishedAt: Number(f.publishedAt), stats: { recipients: Number(recipients), acks: Number(acks), recallToPublishSec: Number(recallToPublish), medianPublishToAckSec: Number(medianAck) },
      txs: tx((x) => x.feature === "fix" && x.detail.includes(String(id).slice(0, 10))),
      acks: rows.filter((x) => x.kind === "FixAcked").length ? tx((x) => x.kind === "FixAcked") : [],
    };
  }));
  const advisories = releases.filter((r) => r.recall).map((r) => {
    const fix = fixes.find((f) => f.recalledReleaseId === r.id);
    return {
      id: `BD-ADV-${String(r.id).padStart(3, "0")}`, product: r.product, affected: r.version, severity: r.recall!.severity === 2 ? "stop payments" : "advisory",
      reason: r.recall!.reason ?? `(reason hash ${r.recall!.reasonHash})`, reasonHash: r.recall!.reasonHash, correction: r.recall!.correction, recalledAt: r.recall!.at,
      recallTxs: r.txs.filter((t) => /recall/i.test(t.detail)),
      fix: fix ? { fixedRelease: releases[fix.fixedReleaseId]?.version, fixId: fix.fixId, publishedAt: fix.publishedAt, stats: fix.stats, txs: fix.txs } : null,
      remedy: fix ? "sealed fix delivered to the fleet (installed automatically)" : "install a newer approved release",
    };
  });
  return {
    maker: dep.maker ?? null,
    disclaimer: "Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company.",
    keys: tx((x) => x.feature === "maker"),
    products: [
      { name: "Bront Node", deviceClass: "bront-edge-node", what: "edge compute agent on a VPS (apps/agent), shipped as a versioned tarball with a manifest hash" },
      { name: "Bront Phone Node", deviceClass: "bront-phone-web", what: "the phone machine page (apps/web/machine); firmware = the page build hash (honest label: not hardware)" },
    ],
    releases: releases.reverse(), fixes, advisories,
  };
}

async function localProviders() {
  const st = await Promise.all(AGENT_PORTS.map(async (port) => ({ port, s: await agentStatus(port) })));
  return st
    .filter((x) => x.s?.role === "provider" && x.s?.onChain?.registered && !x.s?.onChain?.revoked)
    .map((x) => ({ port: x.port, machineId: String(x.s.machineId), label: String(x.s.machine), category: String(x.s.category), version: x.s.running?.version }));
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
    if (req.method === "GET" && url === "/providers") return send(res, 200, await localProviders());
    if (req.method === "GET" && url.startsWith("/proof")) {
      const q = new URL(url, "http://x").searchParams;
      let rows = [...(await proofRows()), ...(await rollupRows())].sort((a, b) => b.at - a.at);
      const m = q.get("machine")?.toLowerCase(), f = q.get("feature"), r = q.get("result");
      if (m) rows = rows.filter((x) => x.machineId?.toLowerCase() === m);
      if (f) rows = rows.filter((x) => x.feature === f);
      if (r) rows = rows.filter((x) => x.result === r);
      return send(res, 200, { generatedAt: new Date().toISOString(), deployment: dep.version ?? "v3", contracts: dep.contracts, total: rows.length, rows: rows.slice(0, Number(q.get("limit") ?? 500)) });
    }
    if (req.method === "GET" && url === "/maker") return send(res, 200, await makerPage());
    // bront-1 (change order 11): public read-only views of the gateway and the independent watchtower
    if (req.method === "GET" && url.startsWith("/rollup/")) {
      const target = url === "/rollup/watch" ? "http://127.0.0.1:8821/" : `http://127.0.0.1:8820${url}`;
      const r = await fetch(target, { signal: AbortSignal.timeout(30_000) }).catch(() => null);
      if (!r) return send(res, 503, { error: "bront-1 service offline" });
      return send(res, r.status, await r.json());
    }
    if (req.method === "GET" && url.startsWith("/passport/")) return send(res, 200, await passport(url.slice(10)));
    if (req.method === "GET" && url === "/incidents") return send(res, 200, { ...(await incidentList()), local: incidentState().slice(0, 50) });
    if (req.method === "GET" && url.startsWith("/vault/")) {
      const name = url.slice(7);
      if (!/^[A-Za-z0-9._-]{1,120}$/.test(name)) return send(res, 400, { error: "bad name" });
      const f = new URL(name, VAULT);
      if (!existsSync(f)) return send(res, 404, { error: "not found" });
      res.writeHead(200, { "content-type": name.endsWith(".json") ? "application/json" : "application/octet-stream", "access-control-allow-origin": "*" });
      return res.end(readFileSync(f));
    }
    if (req.method === "GET" && url.startsWith("/machine/")) {
      const m = findMachine(url.slice(9));
      if (!m) return send(res, 404, { error: "unknown machine" });
      const mc = await read<any>("FleetRegistry", "getMachine", [m.machineId]);
      return send(res, 200, { machineId: m.machineId, shortCode: m.shortCode, status: m.status, registered: mc.registered, revoked: mc.revoked, txs: m.txs });
    }
    if (req.method !== "POST") return send(res, 404, { error: "not found" });

    if (url === "/incidents/process") {
      needAdmin();
      return send(res, 200, await exclusive("incident reports", () => processIncidents()));
    }
    if (url === "/reprovision") {
      // after a MachineWallet redeploy: policy + funding for every registered, unrevoked machine (idempotent)
      if (pub) return send(res, 403, { error: "local only" });
      const done: unknown[] = [];
      for (const m of loadMachines().filter((x) => x.status === "registered")) {
        const mc = await read<any>("FleetRegistry", "getMachine", [m.machineId]);
        if (!mc.registered || mc.revoked) continue;
        const r = await exclusive("reprovision", () => approveRegistration(m.machineId));
        done.push({ machineId: m.machineId, label: m.label, txs: r.txs.slice(-3) });
      }
      cache = undefined;
      return send(res, 200, done);
    }
    if (url === "/override") {
      if (pub) return send(res, 403, { error: "local only" });
      const b = await body(req);
      return send(res, 200, await operatorOverride(b.machineId as Hex, b.paymentHash as Hex));
    }
    if (url === "/fund-native") {
      const b = await body(req);
      const rec = findMachine(String(b.machineId));
      if (!rec || rec.status !== "registered") return send(res, 404, { error: "unknown or unregistered machine" });
      // public only for maker-approved PHONE machines (native KEM registry from the browser), capped in total
      if (pub && (rec as any).kind !== "phone") return send(res, 403, { error: "public funding is for registered phone machines only" });
      if (pub) {
        const f0 = existsSync(FUNDED) ? JSON.parse(readFileSync(FUNDED, "utf8")) : {};
        if (Object.keys(f0).length >= Number(process.env.FUND_NATIVE_MAX ?? 30)) return send(res, 429, { error: "funding cap reached" });
      }
      if (!/^qor1[0-9a-z]{38,60}$/.test(String(b.address))) return send(res, 400, { error: "address must be qor1…" });
      const funded = existsSync(FUNDED) ? JSON.parse(readFileSync(FUNDED, "utf8")) : {};
      if (funded[rec.machineId]) return send(res, 409, { error: "already funded", ...funded[rec.machineId] });
      const relayer = await relayerAccount();
      const msg = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: relayer.cosmos, toAddress: String(b.address), amount: [{ denom: "uqor", amount: "1000000" }] } };
      // The relayer's ONE account signs EVM txs (relayer service) and this native send: their shared sequence can
      // race ("account sequence mismatch"), so retry a few times with a fresh sequence.
      const t = await exclusive("fund native account", async () => {
        for (let i = 0; ; i++) {
          try {
            return await sendNative(relayer, [msg], 300000, 60000);
          } catch (e) {
            if (i >= 4 || !/sequence mismatch/i.test(String((e as Error).message))) throw e;
            await new Promise((r) => setTimeout(r, 3000 + 2000 * i));
          }
        }
      });
      if (t.code !== 0) return send(res, 502, { error: "bank send failed", rawLog: t.rawLog });
      funded[rec.machineId] = { address: b.address, cosmosHash: t.transactionHash, explorerUrl: `${NET.explorer}/tx/${t.transactionHash}`, at: new Date().toISOString() };
      mkdirSync(VAULT, { recursive: true });
      writeFileSync(FUNDED, JSON.stringify(funded, null, 2));
      rec.txs.push({ step: "operator funds the machine's native account with 1 test QOR (for its KEM key registration)", explorerUrl: funded[rec.machineId].explorerUrl, status: "success" });
      upsertMachine(rec);
      return send(res, 200, funded[rec.machineId]);
    }
    if (url === "/job") {
      if (pub && limited(ip, 10, 60)) return send(res, 429, { error: "rate limited" });
      const b = await body(req);
      const prov = (await localProviders()).find((p) => p.machineId.toLowerCase() === String(b.providerId).toLowerCase());
      if (!prov) return send(res, 404, { error: "provider is not running on this host" });
      const r = await fetch(`http://127.0.0.1:${prov.port}/job`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ paymentId: b.paymentId, payload: b.payload }), signal: AbortSignal.timeout(180_000),
      });
      return send(res, r.status, await r.json());
    }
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
    // v5: disputes + velocity freeze (operator-signed; admin token)
    if (url === "/dispute/resolve") {
      needAdmin();
      const b = await body(req);
      return send(res, 200, await runDemo("operator resolves dispute", () => resolveDispute(b.paymentId as Hex, b.payProvider === true)));
    }
    if (url === "/velocity") {
      needAdmin();
      const b = await body(req);
      return send(res, 200, await runDemo("operator sets velocity limit", () => setVelocity(b.machineId as Hex, Number(b.max ?? 0))));
    }
    if (url === "/unfreeze") {
      needAdmin();
      const b = await body(req);
      return send(res, 200, await runDemo("operator unfreezes machine", () => unfreeze(b.machineId as Hex)));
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
    if (url === "/release/recall") {
      needAdmin();
      const b = await body(req);
      const sev = Number(b.severity ?? 2);
      if (sev !== 1 && sev !== 2) return send(res, 400, { error: "severity must be 1 (advisory) or 2 (stop payments)" });
      const reason = String(b.reason ?? "").slice(0, 200);
      if (!reason) return send(res, 400, { error: "reason required" });
      const recalls = existsSync(RECALLS) ? JSON.parse(readFileSync(RECALLS, "utf8")) : {};
      recalls[String(b.releaseId)] = { reason, reasonHash: keccak256(toBytes(reason)), severity: sev, at: new Date().toISOString() };
      mkdirSync(VAULT, { recursive: true });
      writeFileSync(RECALLS, JSON.stringify(recalls, null, 2));
      return send(res, 200, await runDemo("recall release #" + b.releaseId, () => recallRelease(BigInt(b.releaseId), reason, sev as 1 | 2)));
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
        "agent-override": () => demoAgent(AGENT_PORTS[0], "override"),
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

// insurer feed: post new sealed incident reports every 10 minutes (bounded per run; each is a real tx)
setInterval(() => {
  if (busy) return;
  exclusive("incident reports", () => processIncidents()).then((r) => r.length && console.log(JSON.stringify({ incidents: r.map((x) => [x.kind, x.refTxHash, x.error ?? "posted"]) }))).catch((e) => console.log("incidents:", String(e.message).split(String.fromCharCode(10))[0]));
}, Number(process.env.INCIDENT_INTERVAL_MS ?? 600_000));
