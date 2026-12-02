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
//      RELAYER_URL (http://127.0.0.1:8790), CONTROL_URL (http://127.0.0.1:8791), FORCE_REFUSALS (1),
//      AGENT_ROLE (consumer | provider), AGENT_CATEGORY (COMPUTE), PROVIDER_URL (consumer: the provider agent, http://127.0.0.1:8812)
//
// v2.0.0 (contracts v3, change order 9.2): machine-to-machine. A CONSUMER pays a PROVIDER machine into escrow
// (MachineWallet.payService), sends it a real job over HTTP (a payload to hash), checks the SHA-256 result itself,
// and reclaims the escrow if no receipt arrives within the receipt window. A PROVIDER checks the escrow on-chain,
// computes SHA-256(payload), and signs a delivery receipt (confirmDelivery, resultHash = that hash) with its ML-DSA-87 key.
import { createServer } from "node:http";
import { readFileSync, readdirSync, statSync, writeFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { randomBytes, createHash } from "node:crypto";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { concat, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import {
  category, encodeAttest, encodeConfirmDelivery, encodeDispute, encodeMachinePoP, encodePayService, encodeReclaim, keyFromSeed, keyHash, pubHex, sign,
  versionToUint, type PQKey,
} from "@bront/pq";
import { ABI, loadDeployment, publicClient } from "@bront/scripts";
import { RELEASE_NOTE } from "./release.js";
import { checkFixes, ensureKem, fixState, kemState, type FixCtx } from "./fix.js";
import { tpmInit, tpmQuote, tpmState } from "./tpm.js";
import { checkin as rollupCheckin, ensureBound, payProvider, rollupState, withdrawEarnings, type RollupCtx } from "./rollup.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url)); // the build we run: apps/agent/ or apps/agent/releases/<v>/
const DIST = join(ROOT, "dist");
/** apps/agent — stable across sealed-fix installs (which run from apps/agent/releases/<version>/) */
const HOME = ROOT.replace(/[\\/]releases[\\/][^\\/]+[\\/]?$/, "/");
const env = process.env;

// ------------------------------------------------------------------ init (key generation)
if (process.argv[2] === "init") {
  const [name, port] = [process.argv[3], process.argv[4]];
  if (!name || !port) throw new Error("usage: agent.js init <name> <port>");
  mkdirSync(join(HOME, "env"), { recursive: true });
  const file = join(HOME, "env", `${name}.env`);
  if (!existsSync(file)) {
    const seed = "0x" + randomBytes(32).toString("hex");
    writeFileSync(file, `AGENT_NAME=${name}\nAGENT_PORT=${port}\nAGENT_SEED=${seed}\nCYCLE_MINUTES=15\nPAY_AMOUNT=10000\n`, { mode: 0o600 });
  }
  // v2.1.0 (9.3): the machine's own native account + ML-KEM-1024 key derive from this mnemonic (secret, never printed)
  if (!/^AGENT_MNEMONIC=/m.test(readFileSync(file, "utf8"))) {
    const { generateMnemonic } = await import("@qorechain/sdk");
    appendFileSync(file, `AGENT_MNEMONIC=${generateMnemonic(256)}\n`);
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
const ROLE = (env.AGENT_ROLE ?? "consumer") as "consumer" | "provider";
const CATEGORY_LABEL = env.AGENT_CATEGORY ?? "COMPUTE";
const CATEGORY = category(CATEGORY_LABEL);
const PROVIDER_URL = env.PROVIDER_URL ?? "http://127.0.0.1:8812";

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
const LOG_DIR = join(HOME, "data");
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
async function freshNonce(c: "MachineWallet" | "FixChannel" | "FleetRegistry", signer: Hex): Promise<bigint> {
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
      body: JSON.stringify({
        kind: "agent", role: ROLE, category: ROLE === "provider" ? CATEGORY_LABEL : undefined,
        label: NAME, deviceClass: DEVICE_CLASS_LABEL, machineId: MACHINE_ID, pubkey: pubHex(KEY), popSig: pop,
      }),
    }).catch((e) => ({ status: 0, json: async () => ({ error: String(e) }) }) as any);
    log({ action: "register-request", http: r.status, body: await r.json().catch(() => null) });
    await new Promise((res) => setTimeout(res, 30_000));
  }
}

// ------------------------------------------------------------------ the loop
const state = {
  lastAttestation: null as null | { at: string; ok: boolean; error?: string; evmHash?: string },
  lastPayment: null as null | { at: string; ok: boolean; error?: string; evmHash?: string; amount: string },
  lastJob: null as null | Record<string, unknown>,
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
  if (ok && r.evmHash) tpmQuote(MANIFEST, r.evmHash); // EMULATED TPM quote, bound to this on-chain attestation
  return ok;
}

// ------------------------------------------------------------------ consumer: escrowed payment -> job -> check -> (reclaim)
let providerId: Hex | null = null;
async function resolveProvider(): Promise<Hex | null> {
  try {
    const r = await fetch(`${PROVIDER_URL}/status`, { signal: AbortSignal.timeout(10_000) });
    if (r.ok) providerId = ((await r.json()) as { machineId: Hex }).machineId;
  } catch {
    /* provider down: keep the last known id (payments to it still go on-chain and are refused or reclaimed) */
  }
  return providerId;
}

// v5 statuses: 1 escrowed, 2 released, 3 reclaimed, 4 confirmed (receipt held for the dispute window), 5 disputed, 6 refunded
type EscrowState = "escrowed" | "released" | "reclaimed" | "confirmed" | "disputed" | "refunded";
const STATE_OF: Record<number, EscrowState> = { 1: "escrowed", 2: "released", 3: "reclaimed", 4: "confirmed", 5: "disputed", 6: "refunded" };
interface Escrow { paymentId: Hex; amount: string; at: string; block: string; state: EscrowState; result?: string; evmHash?: string; dispute?: { status: string; evmHash?: string; explorerUrl?: string; error?: unknown } }
const ESCROW_FILE = join(LOG_DIR, `${NAME}.escrows.json`);
const escrows: Escrow[] = existsSync(ESCROW_FILE) ? JSON.parse(readFileSync(ESCROW_FILE, "utf8")) : [];
const saveEscrows = () => writeFileSync(ESCROW_FILE, JSON.stringify(escrows.slice(0, 200), null, 2));

async function pay(amount: bigint, force = FORCE) {
  const nonce = await freshNonce("MachineWallet", keyHash(KEY));
  const dl = await deadline();
  const prov = (await resolveProvider()) ?? (("0x" + "0".repeat(64)) as Hex);
  const msg = encodePayService(dom("MachineWallet"), {
    machineId: MACHINE_ID, providerId: prov, category: CATEGORY, version: VERSION, manifestHash: MANIFEST, amount, nonce, deadline: dl,
  });
  const r = await intent("payService", [MACHINE_ID, prov, CATEGORY, VERSION, MANIFEST, amount, nonce, dl, pubHex(KEY), sign(KEY, msg)], force);
  // v5: over the velocity limit the tx succeeds but no payment is made and the machine is frozen
  const frozenNow = r.status === "success" && !!r.returnValue?.frozen;
  state.lastPayment = { at: new Date().toISOString(), ok: r.status === "success" && !frozenNow, error: frozenNow ? "MachineFrozenByVelocity" : (r.error?.name ?? r.error), evmHash: r.evmHash, amount: amount.toString() };
  if (frozenNow) log({ action: "frozen", note: "velocity limit: payment not made, machine frozen until the operator unfreezes it", evmHash: r.evmHash, ...r.returnValue });
  if (r.status === "success" && r.returnValue?.paymentId) {
    escrows.unshift({ paymentId: r.returnValue.paymentId, amount: amount.toString(), at: new Date().toISOString(), block: String(r.blockNumber), state: "escrowed", evmHash: r.evmHash });
    saveEscrows();
  }
  return r;
}

/** Pay into escrow, send the job to the provider, verify SHA-256 ourselves and that the receipt on-chain carries it. */
async function buyJob(amount: bigint) {
  const p = await pay(amount);
  if (p.status !== "success" || !p.returnValue?.paymentId) return p;
  const paymentId = p.returnValue.paymentId as Hex;
  const payload = "0x" + randomBytes(64).toString("hex");
  const expected = ("0x" + createHash("sha256").update(Buffer.from(payload.slice(2), "hex")).digest("hex")) as Hex;
  const job: Record<string, unknown> = { at: new Date().toISOString(), paymentId, payload, expected };
  try {
    const r = await fetch(`${PROVIDER_URL}/job`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ paymentId, payload }), signal: AbortSignal.timeout(180_000),
    });
    const b = (await r.json()) as any;
    const onChain = await read<any>("MachineWallet", "getPayment", [paymentId]);
    const resultOk = String(b.result ?? "").toLowerCase() === expected.toLowerCase();
    const st = Number(onChain.status);
    const receiptSigned = st === 2 || st === 4; // v5: 4 = receipt held for the dispute window
    const receiptOk = receiptSigned && String(onChain.resultHash).toLowerCase() === expected.toLowerCase();
    Object.assign(job, { http: r.status, result: b.result, resultOk, receiptOk, receiptTx: b.receipt?.evmHash, receiptExplorer: b.receipt?.explorerUrl });
    const e = escrows.find((x) => x.paymentId === paymentId);
    if (e && receiptOk) { e.state = STATE_OF[st]; e.result = expected; saveEscrows(); }
    // v5: the provider signed a receipt whose result is NOT what we computed -> dispute it ourselves (ML-DSA-87)
    if (e && st === 4 && !receiptOk) {
      const d = await disputePayment(paymentId, expected);
      if (d.status === "success") e.state = "disputed";
      e.dispute = d;
      saveEscrows();
      Object.assign(job, { disputed: d });
    }
  } catch (err) {
    Object.assign(job, { error: "provider unreachable: " + String((err as Error).message).split("\n")[0], note: "escrow stays locked; reclaimed after the receipt window" });
  }
  state.lastJob = job;
  log({ action: "job", ...job });
  return { ...p, job };
}

/** v5: dispute a receipt inside the dispute window; reasonHash = the SHA-256 result we computed ourselves. */
async function disputePayment(paymentId: Hex, expected: Hex) {
  const nonce = await freshNonce("MachineWallet", keyHash(KEY));
  const dl = await deadline();
  const msg = encodeDispute(dom("MachineWallet"), { paymentId, reasonHash: expected, nonce, deadline: dl });
  const r = await intent("dispute", [paymentId, expected, nonce, dl, pubHex(KEY), sign(KEY, msg)], true);
  log({ action: "dispute", paymentId, status: r.status, evmHash: r.evmHash, error: r.error?.name ?? r.error });
  return { status: r.status, evmHash: r.evmHash, explorerUrl: r.explorerUrl, error: r.error?.name ?? r.error };
}

/** Reclaim every escrow whose receipt window has passed without a receipt (signed by this machine). */
async function reclaimDue() {
  const head = await publicClient.getBlockNumber();
  const window = BigInt(dep.params.receiptWindowBlocks ?? 150);
  const out: unknown[] = [];
  for (const e of escrows.filter((x) => x.state === "escrowed" || x.state === "confirmed" || x.state === "disputed")) {
    const onChain = await read<any>("MachineWallet", "getPayment", [e.paymentId]);
    const st = Number(onChain.status);
    if (st !== 1) { e.state = STATE_OF[st] ?? e.state; continue; }
    if (head <= BigInt(onChain.createdBlock) + window) continue;
    const nonce = await freshNonce("MachineWallet", keyHash(KEY));
    const dl = await deadline();
    const msg = encodeReclaim(dom("MachineWallet"), { paymentId: e.paymentId, nonce, deadline: dl });
    const r = await intent("reclaim", [e.paymentId, nonce, dl, pubHex(KEY), sign(KEY, msg)], false);
    if (r.status === "success") e.state = "reclaimed";
    out.push({ paymentId: e.paymentId, status: r.status, evmHash: r.evmHash, explorerUrl: r.explorerUrl, error: r.error?.name ?? r.error });
  }
  saveEscrows();
  return { reclaimed: out };
}

// ------------------------------------------------------------------ provider: serve a job for an escrowed payment
const served: { at: string; paymentId: Hex; resultHash: Hex; status: string; evmHash?: string; explorerUrl?: string; faulty?: boolean; finalized?: { status: string; evmHash?: string; explorerUrl?: string } }[] = [];
/** v5 DEMO ONLY: the next job is answered with a deliberately WRONG result and receipt (labelled), so the payer disputes. */
let faultyNext = false;
const inFlight = new Set<string>();
async function serveJob(paymentId: string, payload: string): Promise<{ http: number; body: unknown }> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(paymentId)) return { http: 400, body: { error: "paymentId must be bytes32 hex" } };
  if (!/^0x([0-9a-fA-F]{2}){1,4096}$/.test(payload)) return { http: 400, body: { error: "payload must be 0x hex, 1-4096 bytes" } };
  if (inFlight.has(paymentId)) return { http: 409, body: { error: "already serving this payment" } };
  inFlight.add(paymentId);
  try {
    const p = await read<any>("MachineWallet", "getPayment", [paymentId]);
    if (String(p.provider).toLowerCase() !== MACHINE_ID.toLowerCase()) return { http: 402, body: { error: "no payment to this provider" } };
    if (Number(p.status) !== 1) return { http: 409, body: { error: "payment is not in escrow", status: Number(p.status) } };
    if (String(p.category).toLowerCase() !== CATEGORY.toLowerCase()) return { http: 402, body: { error: "wrong service category" } };
    // the real job: SHA-256 of the payload
    let result = ("0x" + createHash("sha256").update(Buffer.from(payload.slice(2), "hex")).digest("hex")) as Hex;
    const faulty = faultyNext;
    if (faulty) { faultyNext = false; result = keccak256(toBytes("DELIBERATELY WRONG RESULT (dispute demo) " + paymentId)); }
    const nonce = await freshNonce("MachineWallet", keyHash(KEY));
    const dl = await deadline();
    const msg = encodeConfirmDelivery(dom("MachineWallet"), { paymentId: paymentId as Hex, units: 1n, resultHash: result, nonce, deadline: dl });
    const r = await intent("confirmDelivery", [paymentId, 1n, result, nonce, dl, pubHex(KEY), sign(KEY, msg)], false);
    served.unshift({ at: new Date().toISOString(), paymentId: paymentId as Hex, resultHash: result, status: r.status, evmHash: r.evmHash, explorerUrl: r.explorerUrl, ...(faulty ? { faulty: true } : {}) });
    served.length = Math.min(served.length, 50);
    return { http: 200, body: { result, receipt: { status: r.status, evmHash: r.evmHash, explorerUrl: r.explorerUrl, error: r.error?.name ?? r.error } } };
  } finally {
    inFlight.delete(paymentId);
  }
}

/** v5: release every receipt of ours whose dispute window has passed (finalize needs no signature). */
async function finalizeDue() {
  const head = await publicClient.getBlockNumber();
  const win = BigInt(await read<bigint>("MachineWallet", "disputeWindow", []));
  const out: unknown[] = [];
  for (const s of served.filter((x) => x.status === "success" && !x.finalized)) {
    const p = await read<any>("MachineWallet", "getPayment", [s.paymentId]);
    const st = Number(p.status);
    if (st !== 4) { if (st === 2 || st === 5 || st === 6) s.finalized = { status: STATE_OF[st] }; continue; }
    if (head <= BigInt(p.confirmedBlock) + win) continue;
    const r = await intent("finalize", [s.paymentId], false);
    s.finalized = { status: r.status, evmHash: r.evmHash, explorerUrl: r.explorerUrl };
    out.push({ paymentId: s.paymentId, ...s.finalized });
  }
  if (out.length) log({ action: "finalize", finalized: out });
  return { finalized: out };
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
    await attest(); // providers attest too: a payer may only pay a freshly attested provider
    // 9.3: KEM identity (once) + sealed-fix watcher (auto-install of a newer APPROVED release, then ackFix)
    if (!kemState.bound) await ensureKem(fixCtx()).catch((e) => log({ action: "kem-error", error: String((e as Error).message).split("\n")[0] }));
    await checkFixes(fixCtx()).catch((e) => log({ action: "fix-error", error: String((e as Error).message).split("\n")[0] }));
    if (fixState.installing) return;
    if (ROLE === "provider") await finalizeDue().catch((e) => log({ action: "finalize-error", error: String((e as Error).message).split("\n")[0] }));
    if (ROLE === "consumer") {
      await reclaimDue();
      await buyJob(PAY_AMOUNT); // even when attestation was refused: the chain must refuse the payment too
    }
    // 11: bront-1 — bind once, a signed CHECKIN every cycle, and (consumers) cheap rollup payments to the provider
    await rollupCycle().catch((e) => log({ action: "rollup-error", error: String((e as Error).message).split("\n")[0] }));
  } catch (e) {
    log({ action: "cycle-error", error: String((e as Error).message).split("\n")[0] });
  } finally {
    state.nextCycleAt = new Date(Date.now() + CYCLE_MS).toISOString();
  }
}

const rollupCtx = (): RollupCtx => ({ KEY, MACHINE_ID, SEED: env.AGENT_SEED as Hex, MANIFEST, log });
async function rollupCycle() {
  await ensureBound(rollupCtx());
  if (!state.lastAttestation?.ok || !state.lastAttestation.evmHash) return; // check in only on a fresh, accepted attestation
  const relId = await read<bigint>("Attestation", "lastReleaseId", [MACHINE_ID]);
  await rollupCheckin(rollupCtx(), relId, state.lastAttestation.evmHash as Hex);
  if (ROLE === "consumer") {
    const prov = await resolveProvider();
    if (prov) await payProvider(rollupCtx(), prov);
  }
}

const fixCtx = (): FixCtx => ({
  NAME, HOME, KEY, MACHINE_ID, VERSION, MANIFEST, DEVICE_CLASS, CONTROL, contracts: dep.contracts as Record<string, string>,
  read, intent, log, freshNonce, deadline, getLogsChunked,
});

async function statusJson() {
  const day = (await publicClient.getBlock()).timestamp / 86400n;
  const [frozen, maxPerHour] = await Promise.all([
    read<boolean>("MachineWallet", "frozen", [MACHINE_ID]).catch(() => false),
    read<number>("MachineWallet", "maxPaymentsPerHour", [MACHINE_ID]).catch(() => 0),
  ]);
  const [m, fresh, fw, spent, bal] = await Promise.all([
    read<any>("FleetRegistry", "getMachine", [MACHINE_ID]),
    read<bigint | number>("Attestation", "lastFreshAt", [MACHINE_ID]),
    read<number>("Attestation", "firmwareVersion", [MACHINE_ID]),
    read<bigint>("MachineWallet", "spentOnDay", [MACHINE_ID, day]),
    read<bigint>("MachineWallet", "balanceOf", [MACHINE_ID]),
  ]);
  const approved = await read<Hex>("ReleaseRegistry", "approvedManifest", [DEVICE_CLASS, VERSION]);
  return {
    machine: NAME, kind: "edge compute node (VPS)", role: ROLE, category: ROLE === "provider" ? CATEGORY_LABEL : undefined,
    machineId: MACHINE_ID, keyHash: keyHash(KEY),
    running: { version: pkg.version, versionUint: VERSION, manifestHash: MANIFEST, releaseNote: RELEASE_NOTE, approvedOnChain: approved.toLowerCase() === MANIFEST.toLowerCase() },
    localReleaseVerification: localCheck,
    onChain: {
      registered: m.registered, revoked: m.revoked,
      attestedVersion: Number(fw), lastAttestationUnix: Number(fresh),
      spentToday: Number(spent) / 1e6, dailyCap: Number(dep.params.dailyCap) / 1e6, balance: Number(bal) / 1e6,
      frozen, maxPaymentsPerHour: Number(maxPerHour),
    },
    lastAttestation: state.lastAttestation, lastPayment: state.lastPayment, lastJob: state.lastJob,
    kem: kemState, fixes: fixState, rollup: rollupState, tpm: tpmState,
    provider: ROLE === "consumer" ? { url: PROVIDER_URL, machineId: providerId } : undefined,
    escrows: ROLE === "consumer" ? escrows.slice(0, 10) : undefined,
    served: ROLE === "provider" ? served.slice(0, 10) : undefined,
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
    // provider job endpoint: public on purpose (the phone buys jobs too). It costs nothing to call: work is done
    // only for an ESCROWED payment to THIS machine that has not been served yet (checked on-chain).
    if (req.method === "POST" && url === "/job" && ROLE === "provider") {
      const chunks: Buffer[] = [];
      let n = 0;
      for await (const c of req) { n += (c as Buffer).length; if (n > 8 * 1024) return send(413, { error: "body too large" }); chunks.push(c as Buffer); }
      const b = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      const r = await serveJob(String(b.paymentId), String(b.payload));
      return send(r.http, r.body);
    }
    if (req.headers["x-bront-public"] === "1") return send(403, { error: "only GET /status and provider POST /job are public" });
    if (req.method === "POST" && url === "/demo/pay-now") return send(200, await buyJob(PAY_AMOUNT));
    if (req.method === "POST" && url === "/demo/pay-no-job") return send(200, await pay(PAY_AMOUNT)); // escrow, never ask for the job (reclaim demo)
    if (req.method === "POST" && url === "/demo/reclaim-due") return send(200, await reclaimDue());
    // v5 demos: a deliberately faulty provider answer (labelled), finalizing held receipts
    if (req.method === "POST" && url === "/demo/faulty-next" && ROLE === "provider") { faultyNext = true; return send(200, { faultyNext, note: "DEMO: the next job gets a deliberately wrong result + receipt" }); }
    if (req.method === "POST" && url === "/demo/finalize-due" && ROLE === "provider") return send(200, await finalizeDue());
    if (req.method === "POST" && url === "/demo/rollup-now") { await rollupCycle(); return send(200, rollupState); }
    if (req.method === "POST" && url === "/demo/rollup-withdraw") return send(200, await withdrawEarnings(rollupCtx(), kemState.account || ""));
    // consumer exit: withdraw PART of the unused rollup balance to the machine's own QoreChain account (description 12.6)
    if (req.method === "POST" && url === "/demo/rollup-exit") return send(200, await withdrawEarnings(rollupCtx(), kemState.account || "", BigInt(process.env.ROLLUP_EXIT_UQOR ?? "500000")));
    if (req.method === "POST" && url === "/demo/check-fixes") { await checkFixes(fixCtx()); return send(200, { fixes: fixState, kem: kemState }); }
    if (req.method === "POST" && url === "/demo/attest-now") return send(200, { ok: await attest(), lastAttestation: state.lastAttestation });
    if (req.method === "POST" && url === "/demo/overspend") {
      // v4 policy: per category a daily cap and a per-payment maximum. Go just over whichever binds first.
      const day = (await publicClient.getBlock()).timestamp / 86400n;
      const [cap, perTx] = await read<[bigint, bigint, bigint]>("MachineWallet", "categoryPolicy", [MACHINE_ID, CATEGORY]);
      const spent = await read<bigint>("MachineWallet", "categorySpentOnDay", [MACHINE_ID, CATEGORY, day]);
      const remaining = cap > spent ? cap - spent : 0n;
      const amount = remaining + 10_000n <= perTx ? remaining + 10_000n : perTx + 10_000n;
      return send(200, { ...(await pay(amount, true)), limit: remaining + 10_000n <= perTx ? "daily cap" : "per-payment maximum" });
    }
    if (req.method === "POST" && url === "/demo/override") {
      // one payment ABOVE the per-payment maximum, allowed by a single-use, expiring operator override (ML-DSA-87)
      const [, perTx] = await read<[bigint, bigint, bigint]>("MachineWallet", "categoryPolicy", [MACHINE_ID, CATEGORY]);
      const amount = perTx + 10_000n;
      const prov = (await resolveProvider()) ?? (("0x" + "0".repeat(64)) as Hex);
      const nonce = await freshNonce("MachineWallet", keyHash(KEY));
      const dl = await deadline();
      const a = { machineId: MACHINE_ID, providerId: prov, category: CATEGORY, version: VERSION, manifestHash: MANIFEST, amount, nonce, deadline: dl };
      const msg = encodePayService(dom("MachineWallet"), a);
      const o = await fetch(`${CONTROL}/override`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ machineId: MACHINE_ID, paymentHash: keccak256(msg) }) }).then((r) => r.json()) as any;
      if (!o.operatorSig) return send(502, { error: "operator override refused", detail: o });
      const r = await intent("payServiceWithOverride", [a, pubHex(KEY), sign(KEY, msg), o.expiresAt, o.operatorPubkey, o.operatorSig], true);
      if (r.status === "success" && r.returnValue?.paymentId) {
        escrows.unshift({ paymentId: r.returnValue.paymentId, amount: amount.toString(), at: new Date().toISOString(), block: String(r.blockNumber), state: "escrowed", evmHash: r.evmHash });
        saveEscrows();
      }
      return send(200, { ...r, amount: amount.toString(), perTxMax: perTx.toString(), override: { expiresAt: o.expiresAt } });
    }
    send(404, { error: "not found" });
  } catch (e) {
    send(500, { error: String((e as Error).message).split("\n")[0] });
  }
}).listen(PORT, "127.0.0.1", () => log({ action: "start", port: PORT, machineId: MACHINE_ID, version: pkg.version, manifestHash: MANIFEST }));
tpmInit();
log({ action: "tpm", available: tpmState.available, label: tpmState.label, error: tpmState.error });

await ensureRegistered();
log({ action: "registered", machineId: MACHINE_ID });
await cycle();
setInterval(cycle, CYCLE_MS);
