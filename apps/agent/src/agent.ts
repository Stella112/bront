// BRONT machine agent — one process = one machine (an edge compute node on the VPS).
//
// Real software attestation: at start-up the agent hashes its OWN built artifact (this package's dist/
// directory, every file, sorted) — that hash is its manifestHash; its version comes from package.json.
// It attests to exactly what it is running. If that build is not an approved release, the chain refuses the
// attestation (FirmwareNotApproved) and every payment (FirmwareMismatch) until 2-of-3 roles approve it.
//
// Usage:
//   node dist/src/agent.js init <name> <port>   -> creates env/<name>.env (ML-DSA-87 seed, mode 600). Prints only public data.
//   node dist/src/agent.js run                  -> runs the loop (env from systemd EnvironmentFile or process env)
// Env: AGENT_NAME, AGENT_PORT, AGENT_SEED (0x + 64 hex, SECRET), CYCLE_MINUTES (15), PAY_AMOUNT (10000 = 0.01 fUSD),
//      RELAYER_URL (http://127.0.0.1:8790), CONTROL_URL (http://127.0.0.1:8791), FORCE_REFUSALS (1)
import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { concat, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import {
  encodeAttest, encodeMachinePoP, encodePayService, keyFromSeed, keyHash, pubHex, sign, versionToUint, type PQKey,
} from "@bront/pq";
import { ABI, loadDeployment, publicClient } from "@bront/scripts";
import { RELEASE_NOTE } from "./release.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)); // apps/agent/
const DIST = join(ROOT, "dist");
const env = process.env;

// ------------------------------------------------------------------ init (key generation)
if (process.argv[2] === "init") {
  const [name, port] = [process.argv[3], process.argv[4]];
  if (!name || !port) throw new Error("usage: agent.js init <name> <port>");
  mkdirSync(join(ROOT, "env"), { recursive: true });
  const file = join(ROOT, "env", `${name}.env`);
  if (!existsSync(file)) {
    const seed = "0x" + randomBytes(32).toString("hex");
    writeFileSync(file, `AGENT_NAME=${name}\nAGENT_PORT=${port}\nAGENT_SEED=${seed}\nCYCLE_MINUTES=15\nPAY_AMOUNT=10000\n`, { mode: 0o600 });
  }
  const seed = readFileSync(file, "utf8").match(/^AGENT_SEED=(0x[0-9a-f]{64})$/m)![1] as Hex;
  const k = keyFromSeed(toBytes(seed));
  console.log(JSON.stringify({ name, port, envFile: file, machineId: keccak256(k.publicKey), keyHash: keyHash(k) }, null, 2));
  process.exit(0);
}

// ------------------------------------------------------------------ identity + manifest
const NAME = env.AGENT_NAME ?? "agent";
const PORT = Number(env.AGENT_PORT ?? 8811);
if (!env.AGENT_SEED) throw new Error("AGENT_SEED missing (run: agent.js init <name> <port>)");
const KEY: PQKey = keyFromSeed(toBytes(env.AGENT_SEED as Hex));
const MACHINE_ID: Hex = keccak256(KEY.publicKey); // machine id = hash of its ML-DSA-87 public key
const CYCLE_MS = Number(env.CYCLE_MINUTES ?? 15) * 60_000;
const PAY_AMOUNT = BigInt(env.PAY_AMOUNT ?? 10_000); // 0.01 fUSD (6 decimals)
const RELAYER = env.RELAYER_URL ?? "http://127.0.0.1:8790";
const CONTROL = env.CONTROL_URL ?? "http://127.0.0.1:8791";
const FORCE = (env.FORCE_REFUSALS ?? "1") === "1"; // refusals go on-chain (real reverts) instead of stopping at simulation
const DEVICE_CLASS_LABEL = "bront-edge-node";

const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { version: string };
const [ma, mi, pa] = pkg.version.split(".").map(Number);
const VERSION = versionToUint(ma, mi, pa ?? 0);

/** keccak256 over every file in dist/ (sorted; each = relative path, NUL, content) — the build we actually run. */
function hashDist(): Hex {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      statSync(p).isDirectory() ? walk(p) : files.push(p);
    }
  };
  walk(DIST);
  files.sort();
  const parts = files.flatMap((f) => [toBytes(relative(DIST, f).split(sep).join("/")), new Uint8Array([0]), readFileSync(f)]);
  return keccak256(concat(parts));
}
const MANIFEST = hashDist();

// ------------------------------------------------------------------ chain + relayer helpers
const dep = loadDeployment();
const DEVICE_CLASS = dep.deviceClasses![DEVICE_CLASS_LABEL] as Hex;
const dom = (c: keyof typeof dep.contracts) => ({ chainId: 9800n, verifyingContract: dep.contracts[c] as Address });
const read = <T = any>(c: keyof typeof ABI, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: dep.contracts[c] as Address, abi: ABI[c], functionName, args } as any) as Promise<T>;

interface Tx { at: string; action: string; status: string; error?: string; evmHash?: string; explorerUrl?: string }
const txs: Tx[] = [];
const LOG_DIR = join(ROOT, "data");
mkdirSync(LOG_DIR, { recursive: true });
function log(entry: Record<string, unknown>) {
  const line = JSON.stringify({ at: new Date().toISOString(), agent: NAME, ...entry }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  appendFileSync(join(LOG_DIR, `${NAME}.agent.log`), line + "\n");
  console.log(line);
}

async function intent(action: string, args: unknown[], force = FORCE): Promise<any> {
  const r = await fetch(`${RELAYER}/intent`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action, args, submitIfReverts: force }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
  });
  const body = await r.json();
  const tx: Tx = {
    at: new Date().toISOString(), action,
    status: r.status === 200 ? body.status : `refused(${r.status})`,
    error: body.error?.name ?? body.error ?? undefined,
    evmHash: body.evmHash, explorerUrl: body.explorerUrl,
  };
  txs.unshift(tx);
  txs.length = Math.min(txs.length, 20);
  log({ ...tx });
  return { http: r.status, ...body };
}

const deadline = async () => (await publicClient.getBlock()).timestamp + 3600n;
async function freshNonce(c: "MachineWallet", signer: Hex): Promise<bigint> {
  for (let n = BigInt(Date.now()); ; n++) if (!(await read<boolean>(c, "nonceUsed", [signer, n]))) return n;
}

// ------------------------------------------------------------------ local verification of OUR release (verifier client)
// The machine does not just trust the contract: it fetches the approveRelease transactions for the release it
// runs, re-encodes each approval message and verifies every ML-DSA-87 signature LOCALLY with @qorechain/pqc
// (via @bront/pq), checking each signer against the on-chain role key hash. Needs 2 distinct valid roles.
import { decodeFunctionData, parseAbiItem } from "viem";
import { encodeApproveRelease, verify } from "@bront/pq";
const localCheck = { ok: false, roles: [] as string[], releaseId: null as null | string, checkedAt: "", reason: "" };
/** Diana's RPC rejects eth_getLogs ranges above ~10k blocks ("Missing or invalid parameters", tested 30 Nov):
 *  scan backwards in 9,000-block chunks (up to `maxBack`). */
async function getLogsChunked(q: any, maxBack = 120_000n): Promise<any[]> {
  const head = await publicClient.getBlockNumber();
  const out: any[] = [];
  for (let to = head; to + maxBack > head && to > 0n; to -= 9_000n) {
    const from = to > 9_000n ? to - 8_999n : 0n;
    out.unshift(...(await publicClient.getLogs({ ...q, fromBlock: from, toBlock: to })));
  }
  return out;
}
async function verifyReleaseLocally() {
  const ROLE_NAMES = ["maker", "auditor", "operator"];
  try {
    const proposed = await getLogsChunked({
      address: dep.contracts.ReleaseRegistry as Address,
      event: parseAbiItem("event ReleaseProposed(uint256 indexed releaseId, bytes32 indexed deviceClass, uint32 version, bytes32 manifestHash)"),
      args: { deviceClass: DEVICE_CLASS },
    });
    const mine = proposed.filter((l) => Number(l.args.version) === VERSION && String(l.args.manifestHash).toLowerCase() === MANIFEST.toLowerCase());
    if (!mine.length) return Object.assign(localCheck, { ok: false, roles: [], releaseId: null, checkedAt: new Date().toISOString(), reason: "no release proposed for this exact build" });
    const releaseId = mine[mine.length - 1].args.releaseId!;
    const added = await getLogsChunked({
      address: dep.contracts.ReleaseRegistry as Address,
      event: parseAbiItem("event ReleaseApprovalAdded(uint256 indexed releaseId, uint8 indexed role)"),
      args: { releaseId },
    });
    const roleHashes = await Promise.all([0n, 1n, 2n].map((r) => read<Hex>("ReleaseRegistry", "roleKeyHash", [r])));
    const valid = new Set<number>();
    for (const l of added) {
      const tx = await publicClient.getTransaction({ hash: l.transactionHash! });
      const { args } = decodeFunctionData({ abi: ABI.ReleaseRegistry, data: tx.input }) as { args: readonly unknown[] };
      const [rid, role, pubkey, nonce, deadline, sig] = args as [bigint, number, Hex, bigint, bigint, Hex];
      const msg = encodeApproveRelease(dom("ReleaseRegistry"), { releaseId: rid, deviceClass: DEVICE_CLASS, version: VERSION, manifestHash: MANIFEST, role: Number(role), nonce, deadline });
      if (keccak256(pubkey).toLowerCase() === roleHashes[Number(role)].toLowerCase() && verify(pubkey, msg, sig)) valid.add(Number(role));
    }
    Object.assign(localCheck, {
      ok: valid.size >= 2, roles: [...valid].sort().map((r) => ROLE_NAMES[r]), releaseId: releaseId.toString(), checkedAt: new Date().toISOString(),
      reason: valid.size >= 2 ? "2-of-3 ML-DSA-87 approvals verified locally with @qorechain/pqc" : `only ${valid.size} valid role approval(s)`,
    });
  } catch (e) {
    Object.assign(localCheck, { ok: false, checkedAt: new Date().toISOString(), reason: "check failed: " + String((e as Error).message).split("\n")[0] });
  }
  log({ action: "local-release-verification", ...localCheck });
}

// ------------------------------------------------------------------ registration (maker credential via control service)
async function ensureRegistered() {
  for (;;) {
    const m = await read<any>("FleetRegistry", "getMachine", [MACHINE_ID]);
    if (m.registered) return m;
    const pop = sign(KEY, encodeMachinePoP(dom("FleetRegistry"), { machineId: MACHINE_ID, machineKeyHash: keyHash(KEY) }));
    const r = await fetch(`${CONTROL}/register-request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ kind: "agent", label: NAME, deviceClass: DEVICE_CLASS_LABEL, machineId: MACHINE_ID, pubkey: pubHex(KEY), popSig: pop }),
    }).catch((e) => ({ status: 0, json: async () => ({ error: String(e) }) }) as any);
    log({ action: "register-request", http: r.status, body: await r.json().catch(() => null) });
    await new Promise((res) => setTimeout(res, 30_000));
  }
}

// ------------------------------------------------------------------ the loop
const state = {
  lastAttestation: null as null | { at: string; ok: boolean; error?: string; evmHash?: string },
  lastPayment: null as null | { at: string; ok: boolean; error?: string; evmHash?: string; amount: string },
  nextCycleAt: "",
  revoked: false,
};

async function attest() {
  const ch = await intent("requestChallenge", [MACHINE_ID], false);
  const challenge = ch.returnValue?.challenge as Hex | undefined;
  if (!challenge) {
    state.lastAttestation = { at: new Date().toISOString(), ok: false, error: ch.error?.name ?? ch.error ?? "no challenge" };
    return false;
  }
  const msg = encodeAttest(dom("Attestation"), { machineId: MACHINE_ID, version: VERSION, manifestHash: MANIFEST, challenge });
  const r = await intent("submitAttestation", [MACHINE_ID, VERSION, MANIFEST, challenge, pubHex(KEY), sign(KEY, msg)]);
  const ok = r.status === "success";
  state.lastAttestation = { at: new Date().toISOString(), ok, error: r.error?.name ?? r.error, evmHash: r.evmHash };
  return ok;
}

async function pay(amount: bigint, force = FORCE) {
  const nonce = await freshNonce("MachineWallet", keyHash(KEY));
  const dl = await deadline();
  const payee = dep.payees.chargingStation as Address; // the registered service provider
  const msg = encodePayService(dom("MachineWallet"), { machineId: MACHINE_ID, version: VERSION, manifestHash: MANIFEST, payee, amount, nonce, deadline: dl });
  const r = await intent("payService", [MACHINE_ID, VERSION, MANIFEST, payee, amount, nonce, dl, pubHex(KEY), sign(KEY, msg)], force);
  state.lastPayment = { at: new Date().toISOString(), ok: r.status === "success", error: r.error?.name ?? r.error, evmHash: r.evmHash, amount: amount.toString() };
  return r;
}

async function cycle() {
  try {
    const m = await read<any>("FleetRegistry", "getMachine", [MACHINE_ID]);
    state.revoked = m.revoked;
    if (m.revoked) {
      log({ action: "cycle", note: "machine is revoked; not acting" });
      return;
    }
    if (!localCheck.ok) await verifyReleaseLocally(); // re-check until our build is verified locally
    await attest();
    await pay(PAY_AMOUNT); // even when attestation was refused: the chain must refuse the payment too
  } catch (e) {
    log({ action: "cycle-error", error: String((e as Error).message).split("\n")[0] });
  } finally {
    state.nextCycleAt = new Date(Date.now() + CYCLE_MS).toISOString();
  }
}

async function statusJson() {
  const day = (await publicClient.getBlock()).timestamp / 86400n;
  const [m, fresh, fw, spent, bal] = await Promise.all([
    read<any>("FleetRegistry", "getMachine", [MACHINE_ID]),
    read<bigint | number>("Attestation", "lastFreshAt", [MACHINE_ID]),
    read<number>("Attestation", "firmwareVersion", [MACHINE_ID]),
    read<bigint>("MachineWallet", "spentOnDay", [MACHINE_ID, day]),
    read<bigint>("MachineWallet", "balanceOf", [MACHINE_ID]),
  ]);
  const approved = await read<Hex>("ReleaseRegistry", "approvedManifest", [DEVICE_CLASS, VERSION]);
  return {
    machine: NAME, kind: "edge compute node (VPS)", machineId: MACHINE_ID, keyHash: keyHash(KEY),
    running: { version: pkg.version, versionUint: VERSION, manifestHash: MANIFEST, releaseNote: RELEASE_NOTE, approvedOnChain: approved.toLowerCase() === MANIFEST.toLowerCase() },
    localReleaseVerification: localCheck,
    onChain: {
      registered: m.registered, revoked: m.revoked,
      attestedVersion: Number(fw), lastAttestationUnix: Number(fresh),
      spentToday: Number(spent) / 1e6, dailyCap: Number(dep.params.dailyCap) / 1e6, balance: Number(bal) / 1e6,
    },
    lastAttestation: state.lastAttestation, lastPayment: state.lastPayment,
    cycleMinutes: CYCLE_MS / 60_000, nextCycleAt: state.nextCycleAt,
    txs,
    explorerNote: "explore.qore.network, network switch Testnet; links use the Cosmos hash",
  };
}

// ------------------------------------------------------------------ HTTP (127.0.0.1 only; Caddy exposes GET /status)
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
createServer(async (req, res) => {
  const send = (s: number, b: unknown) => { res.writeHead(s, { "content-type": "application/json", "access-control-allow-origin": "*" }); res.end(ser(b)); };
  try {
    const url = (req.url ?? "/").replace(/^\/agents\/\d+/, "");
    if (req.method === "GET" && (url === "/status" || url === "/")) return send(200, await statusJson());
    if (req.headers["x-bront-public"] === "1") return send(403, { error: "only GET /status is public" });
    if (req.method === "POST" && url === "/demo/pay-now") return send(200, await pay(PAY_AMOUNT));
    if (req.method === "POST" && url === "/demo/attest-now") return send(200, { ok: await attest(), lastAttestation: state.lastAttestation });
    if (req.method === "POST" && url === "/demo/overspend") {
      const day = (await publicClient.getBlock()).timestamp / 86400n;
      const spent = await read<bigint>("MachineWallet", "spentOnDay", [MACHINE_ID, day]);
      const amount = BigInt(dep.params.dailyCap) - spent + 10_000n; // just over today's cap
      return send(200, await pay(amount, true));
    }
    send(404, { error: "not found" });
  } catch (e) {
    send(500, { error: String((e as Error).message).split("\n")[0] });
  }
}).listen(PORT, "127.0.0.1", () => log({ action: "start", port: PORT, machineId: MACHINE_ID, version: pkg.version, manifestHash: MANIFEST }));

await ensureRegistered();
log({ action: "registered", machineId: MACHINE_ID });
await cycle();
setInterval(cycle, CYCLE_MS);
