// bront-1 gateway + batch submitter (change order 11.3). Runs next to the machines (VPS, 127.0.0.1:8820).
//
// Machines sign their own rollup transactions: a qledger-v1 PAY (ML-DSA-44, the rollup's account scheme) and a
// CHECKIN / BIND record signed with their BRONT ML-DSA-87 key. The gateway:
//   - BIND: checks the machine's ML-DSA-87 signature against its FleetRegistry key hash, posts the binding to the
//     inbox (public: the watchtower verifies it independently) and deposits a starting balance for consumers
//   - CHECKIN: checks the signature, posts the record to the inbox (no balance change — spike R3)
//   - PAY: checks the qledger signature + nonce + binding, then BRONT's trust rules (trust.ts) against the live EVM
//     registries; posts it only if it passes. Refused payments are listed in the batch record with a reason code.
//   - batches every BATCH_MINUTES: planQledgerBatch + submitBatch (the RDK signs the anchor with ML-DSA-87);
//     executes the withdrawals of final batches on QoreChain.
// Honest limit (ROLLUP.md): based sequencing means the gateway cannot drop a post once it is in the inbox; it can
// refuse to POST. A machine could post directly; the watchtower re-checks every executed PAY either way.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import {
  QledgerLedger, bytesToHex, decodeQledgerTx, encodeQledgerTx, hexToBytes, planQledgerBatch, qledgerAccountId,
  qledgerWithdrawalProof, verifyQledgerTx, QLEDGER_KIND_TRANSFER, QLEDGER_KIND_WITHDRAW,
} from "@qorechain/rdk";
import { keccak256, type Hex } from "viem";
import { category, encodeCheckin, encodeRollupAccount, verify } from "@bront/pq";
import { ABI, loadDeployment, publicClient, repoPath } from "@bront/scripts";
import { CHAIN, ROLLUP_ID, EXPLORER, connect } from "./bront1.js";
import { rest } from "./accounts.js";
import { REASON, REASON_NAME, checkPay } from "./trust.js";
import { encodeBind, encodeCheckinRecord } from "./records.js";

const PORT = Number(process.env.ROLLUP_GATEWAY_PORT ?? 8820);
const BATCH_MS = Number(process.env.BATCH_MINUTES ?? 10) * 60_000;
const START_DEPOSIT = BigInt(process.env.ROLLUP_START_DEPOSIT ?? 2_000_000); // 2 QOR per consumer (>= 1 QOR minimum)
const COMPUTE = category("COMPUTE");
const DATA = repoPath("apps/rollup/data/");
const FILE = new URL("gateway.json", DATA);
const dep = loadDeployment();

interface Binding { machineId: Hex; accountId: string; kind: number; pubkeyHash: Hex; bindTx?: string; depositTx?: string }
interface Post { at: string; kind: "BIND" | "CHECKIN" | "PAY" | "WITHDRAW" | "DEPOSIT"; machineId?: string; providerId?: string; amount?: string; cosmosHash: string; height: number; explorerUrl: string }
interface Rejected { at: string; machineId: string; providerId: string; amount: string; code: number; reason: string; detail?: string }
interface BatchRec { index: number; at: string; anchorTx: string; explorerUrl: string; entries: number; stateRoot: string; inboxEnd: string; posts: Post[]; rejected: Rejected[]; withdrawals: { index: string; recipient: string; amount: string }[]; withdrawalsExecuted: string[]; withdrawalTxs?: { index: string; cosmosHash: string; explorerUrl: string }[] }
interface St {
  bindings: Record<string, Binding>; // accountId hex -> binding
  nonces: Record<string, number>; // accountId -> next nonce
  checkins: Record<string, number>; // machineId -> unix seconds
  spent: Record<string, Record<string, string>>; // machineId -> day -> uqor
  posts: Post[]; // since the last batch
  rejected: Rejected[]; // since the last batch
  ledger: { id: string; balance: string; nonce: string }[]; // state after the last batch
  batches: BatchRec[];
}
mkdirSync(DATA, { recursive: true });
const st: St = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { bindings: {}, nonces: {}, checkins: {}, spent: {}, posts: [], rejected: [], ledger: [], batches: [] };
const save = () => writeFileSync(FILE, JSON.stringify(st, null, 2));
// batch 0 was submitted by spike R3 (apps/rollup/src/spike-r3.ts): start from its ledger + withdrawals
{
  const SPIKE = new URL("bront1-state.json", DATA);
  if (!st.batches.length && existsSync(SPIKE)) {
    const sp = JSON.parse(readFileSync(SPIKE, "utf8"));
    const b0 = sp.batches?.["0"];
    const anchor = (sp.spike?.result?.txs ?? []).find((t: any) => /^batch 0/.test(t.what));
    if (b0) {
      st.ledger = b0.ledger;
      st.batches.push({ index: 0, at: sp.spike?.result?.at ?? "", anchorTx: anchor?.cosmosHash ?? "", explorerUrl: anchor?.explorerUrl ?? "", entries: sp.spike?.result?.plan?.entries ?? 0,
        stateRoot: sp.spike?.result?.receipt?.stateRoot ?? "", inboxEnd: "", posts: [], rejected: [], withdrawals: b0.withdrawals, withdrawalsExecuted: [] });
      writeFileSync(FILE, JSON.stringify(st, null, 2));
    }
  }
}
const now = () => Math.floor(Date.now() / 1000);
const dayKey = () => String(Math.floor(now() / 86400));

let txc: Awaited<ReturnType<typeof connect>> | null = null;
const tx = async () => (txc ??= await connect());
let lock: Promise<unknown> = Promise.resolve();
const serial = <T>(fn: () => Promise<T>): Promise<T> => { const r = lock.then(fn, fn); lock = r.catch(() => undefined); return r; };

async function post(kind: Post["kind"], data: Uint8Array, extra: Partial<Post> = {}): Promise<Post> {
  const res: any = await (await tx()).postRollupData({ rollupId: ROLLUP_ID, data } as any, { fee: "auto" });
  if (res.code !== 0) throw new Error(`post ${kind} refused: ${res.rawLog}`);
  const p: Post = { at: new Date().toISOString(), kind, ...extra, cosmosHash: res.transactionHash, height: res.height, explorerUrl: EXPLORER + res.transactionHash };
  st.posts.push(p);
  save();
  return p;
}

const readEvm = <T = any>(c: keyof typeof ABI, fn: string, args: unknown[]) =>
  publicClient.readContract({ address: (dep.contracts as any)[c], abi: ABI[c], functionName: fn, args } as any) as Promise<T>;

// ------------------------------------------------------------------ handlers
async function bind(b: { machineId: Hex; accountId: Hex; mldsaPubkey: Hex; sig: Hex }) {
  const m = await readEvm<any>("FleetRegistry", "getMachine", [b.machineId]);
  if (!m.registered || m.revoked) throw Object.assign(new Error("machine not registered or revoked"), { status: 403 });
  if (keccak256(b.mldsaPubkey).toLowerCase() !== String(m.machineKeyHash).toLowerCase()) throw Object.assign(new Error("not this machine's ML-DSA-87 key"), { status: 403 });
  if (!verify(b.mldsaPubkey, encodeRollupAccount({ machineId: b.machineId, accountId: b.accountId }), b.sig)) throw Object.assign(new Error("bad ML-DSA-87 signature"), { status: 403 });
  const acct = b.accountId.toLowerCase().replace(/^0x/, "");
  if (st.bindings[acct]) return st.bindings[acct];
  // compact binary record (a qledger-v1 post is at most 6,144 bytes); the public key stays in the machine's registration tx
  const p = await post("BIND", encodeBind({ machineId: b.machineId, accountId: ("0x" + acct) as Hex, sig: b.sig }), { machineId: b.machineId });
  const binding: Binding = { machineId: b.machineId, accountId: acct, kind: Number(m.kind), pubkeyHash: keccak256(b.mldsaPubkey), bindTx: p.cosmosHash };
  st.bindings[acct] = binding;
  st.nonces[acct] ??= 0;
  if (Number(m.kind) === 0) {
    const res: any = await (await tx()).depositToRollup({ rollupId: ROLLUP_ID, account: hexToBytes(acct), amount: START_DEPOSIT } as any, { fee: "auto" });
    if (res.code === 0) {
      binding.depositTx = res.transactionHash;
      st.posts.push({ at: new Date().toISOString(), kind: "DEPOSIT", machineId: b.machineId, amount: START_DEPOSIT.toString(), cosmosHash: res.transactionHash, height: res.height, explorerUrl: EXPLORER + res.transactionHash });
    }
  }
  save();
  return binding;
}

const bindingOf = (machineId: string) => Object.values(st.bindings).find((x) => x.machineId.toLowerCase() === machineId.toLowerCase());

async function checkin(b: { machineId: Hex; releaseId: string; manifestHash: Hex; challengeRef: Hex; timestamp: string; mldsaPubkey: Hex; sig: Hex }) {
  const bd = bindingOf(b.machineId);
  if (!bd) throw Object.assign(new Error("bind first"), { status: 409 });
  if (keccak256(b.mldsaPubkey).toLowerCase() !== bd.pubkeyHash.toLowerCase()) throw Object.assign(new Error("wrong key"), { status: 403 });
  const msg = encodeCheckin({ machineId: b.machineId, releaseId: BigInt(b.releaseId), manifestHash: b.manifestHash, challengeRef: b.challengeRef, timestamp: BigInt(b.timestamp) });
  if (!verify(b.mldsaPubkey, msg, b.sig)) throw Object.assign(new Error("bad ML-DSA-87 signature"), { status: 403 });
  if (Math.abs(Number(b.timestamp) - now()) > 300) throw Object.assign(new Error("stale check-in"), { status: 400 });
  // compact binary record (<= 6,144 bytes); verifiable with the machine's public key from its registration tx
  const rec = encodeCheckinRecord({ machineId: b.machineId, releaseId: BigInt(b.releaseId), manifestHash: b.manifestHash, challengeRef: b.challengeRef, timestamp: BigInt(b.timestamp), sig: b.sig });
  const p = await post("CHECKIN", rec, { machineId: b.machineId });
  st.checkins[b.machineId.toLowerCase()] = Number(b.timestamp);
  save();
  return p;
}

async function pay(b: { machineId: Hex; providerId: Hex; qtx: Hex }) {
  const q = decodeQledgerTx(hexToBytes(b.qtx));
  if (!q || q.kind !== QLEDGER_KIND_TRANSFER || !q.to) throw Object.assign(new Error("not a qledger transfer"), { status: 400 });
  const acct = bytesToHex(qledgerAccountId(q.publicKey));
  const reject = (code: number, detail?: string) => {
    const r: Rejected = { at: new Date().toISOString(), machineId: b.machineId, providerId: b.providerId, amount: String(q.amount ?? ""), code, reason: REASON_NAME[code], detail };
    st.rejected.push(r);
    save();
    return { status: "rejected", ...r };
  };
  if (!verifyQledgerTx(q, CHAIN, ROLLUP_ID)) return reject(REASON.BAD_SIGNATURE);
  const bd = st.bindings[acct];
  if (!bd || bd.machineId.toLowerCase() !== b.machineId.toLowerCase()) return reject(REASON.NOT_BOUND);
  const pb = bindingOf(b.providerId);
  if (!pb || pb.accountId !== bytesToHex(q.to)) return reject(REASON.NOT_BOUND, "provider account");
  if (Number(q.nonce) !== (st.nonces[acct] ?? 0)) return reject(REASON.BAD_NONCE, `expected ${st.nonces[acct] ?? 0}`);
  const amount = BigInt(q.amount as any);
  const spent = BigInt(st.spent[b.machineId.toLowerCase()]?.[dayKey()] ?? "0");
  const t = await checkPay({ payer: b.machineId, provider: b.providerId, category: COMPUTE, amount, lastCheckinAt: st.checkins[b.machineId.toLowerCase()], spentToday: spent, now: now() });
  if (t.code !== REASON.OK) return reject(t.code, t.detail);
  const p = await post("PAY", hexToBytes(b.qtx), { machineId: b.machineId, providerId: b.providerId, amount: amount.toString() });
  st.nonces[acct] = (st.nonces[acct] ?? 0) + 1;
  (st.spent[b.machineId.toLowerCase()] ??= {})[dayKey()] = (spent + amount).toString();
  save();
  return { status: "posted", ...p };
}

async function withdraw(b: { machineId: Hex; qtx: Hex }) {
  const q = decodeQledgerTx(hexToBytes(b.qtx));
  if (!q || q.kind !== QLEDGER_KIND_WITHDRAW || !verifyQledgerTx(q, CHAIN, ROLLUP_ID)) throw Object.assign(new Error("not a signed withdrawal"), { status: 400 });
  const acct = bytesToHex(qledgerAccountId(q.publicKey));
  if (st.bindings[acct]?.machineId.toLowerCase() !== b.machineId.toLowerCase()) throw Object.assign(new Error("account not bound to this machine"), { status: 403 });
  if (Number(q.nonce) !== (st.nonces[acct] ?? 0)) throw Object.assign(new Error(`bad nonce, expected ${st.nonces[acct] ?? 0}`), { status: 409 });
  const p = await post("WITHDRAW", hexToBytes(b.qtx), { machineId: b.machineId, amount: String(q.amount) });
  st.nonces[acct] = (st.nonces[acct] ?? 0) + 1;
  save();
  return p;
}

// ------------------------------------------------------------------ batches
function ledgerFrom(accounts: St["ledger"]) {
  const l = new QledgerLedger();
  for (const a of accounts) l.set(hexToBytes(a.id), BigInt(a.balance), BigInt(a.nonce));
  return l;
}

export async function batchNow() {
  const t = await tx();
  let plan;
  try {
    plan = await planQledgerBatch(rest, { chainId: CHAIN, rollupId: ROLLUP_ID, submitter: t.address, ledger: ledgerFrom(st.ledger) });
  } catch (e) {
    return { batched: false, reason: String((e as Error).message).split("\n")[0] };
  }
  const res: any = await t.submitBatch(plan.input as any, { fee: "auto" });
  if (res.code !== 0) return { batched: false, reason: res.rawLog };
  const rec: BatchRec = {
    index: Number(plan.input.batchIndex), at: new Date().toISOString(), anchorTx: res.transactionHash, explorerUrl: EXPLORER + res.transactionHash,
    entries: plan.entries.length, stateRoot: bytesToHex(plan.input.stateRoot), inboxEnd: plan.input.inboxEnd.toString(),
    posts: st.posts.splice(0), rejected: st.rejected.splice(0),
    withdrawals: plan.result.withdrawals.map((w) => ({ index: String(w.index), recipient: w.recipient, amount: String(w.amount) })), withdrawalsExecuted: [],
  };
  st.ledger = plan.ledger.accounts().map((a: any) => ({ id: bytesToHex(a.id), balance: String(a.balance), nonce: String(a.nonce) }));
  st.batches.push(rec);
  save();
  return { batched: true, ...rec };
}

/** Pay out the withdrawals of batches that became final (Merkle proof against the batch's withdrawals root). */
export async function executeFinalWithdrawals() {
  const out = [];
  for (const b of st.batches.filter((x) => x.withdrawals.length > x.withdrawalsExecuted.length)) {
    const view: any = await rest.getBatch(ROLLUP_ID, b.index);
    if (!String(view.status).toUpperCase().includes("FINAL")) continue;
    const ws = b.withdrawals.map((w) => ({ index: BigInt(w.index), recipient: w.recipient, amount: BigInt(w.amount) }));
    for (let i = 0; i < ws.length; i++) {
      if (b.withdrawalsExecuted.includes(String(ws[i].index))) continue;
      const proof = qledgerWithdrawalProof(CHAIN, ROLLUP_ID, ws, i);
      const res: any = await (await tx()).executeWithdrawal({ rollupId: ROLLUP_ID, batchIndex: b.index, withdrawalIndex: ws[i].index, recipient: ws[i].recipient, denom: "uqor", amount: ws[i].amount, proof } as any, { fee: "auto" });
      if (res.code === 0) {
        b.withdrawalsExecuted.push(String(ws[i].index));
        (b.withdrawalTxs ??= []).push({ index: String(ws[i].index), cosmosHash: res.transactionHash, explorerUrl: EXPLORER + res.transactionHash });
      }
      out.push({ batch: b.index, withdrawal: String(ws[i].index), recipient: ws[i].recipient, amount: String(ws[i].amount), code: res.code, cosmosHash: res.transactionHash, explorerUrl: EXPLORER + res.transactionHash });
      save();
    }
  }
  return out;
}

// ------------------------------------------------------------------ http (127.0.0.1; control proxies GET /rollup/*)
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
async function body(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}
function send(res: ServerResponse, s: number, b: unknown) { res.writeHead(s, { "content-type": "application/json" }); res.end(ser(b)); }

if (/[\\/]src[\\/]gateway\.js$/.test(process.argv[1] ?? "")) {
  createServer(async (req, res) => {
    try {
      const url = (req.url ?? "/").replace(/^\/rollup/, "") || "/";
      if (req.method === "GET" && url === "/state") {
        const r: any = await rest.getRollup(ROLLUP_ID);
        return send(res, 200, {
          rollupId: ROLLUP_ID, status: r.status, settlementMode: r.settlementMode, executionVm: r.executionVm, operator: r.creator,
          bindings: Object.values(st.bindings), pending: { posts: st.posts, rejected: st.rejected },
          batches: [...st.batches].reverse().slice(0, 30), ledger: st.ledger,
        });
      }
      if (req.method === "GET" && url.startsWith("/nonce/")) return send(res, 200, { nonce: st.nonces[url.slice(7).toLowerCase().replace(/^0x/, "")] ?? 0 });
      if (req.method === "GET" && url.startsWith("/binding/")) return send(res, 200, bindingOf(url.slice(9)) ?? null);
      if (req.headers["x-bront-public"] === "1") return send(res, 403, { error: "only GET is public" });
      if (req.method === "POST" && url === "/bind") return send(res, 200, await serial(async () => bind(await body(req))));
      if (req.method === "POST" && url === "/checkin") return send(res, 200, await serial(async () => checkin(await body(req))));
      if (req.method === "POST" && url === "/pay") return send(res, 200, await serial(async () => pay(await body(req))));
      if (req.method === "POST" && url === "/withdraw") return send(res, 200, await serial(async () => withdraw(await body(req))));
      if (req.method === "POST" && url === "/batch-now") return send(res, 200, await serial(() => batchNow()));
      if (req.method === "POST" && url === "/execute-withdrawals") return send(res, 200, await serial(() => executeFinalWithdrawals()));
      send(res, 404, { error: "not found" });
    } catch (e) {
      const err = e as Error & { status?: number };
      send(res, err.status ?? 500, { error: String(err.message).split("\n")[0] });
    }
  }).listen(PORT, "127.0.0.1", () => console.log(`bront-1 gateway on http://127.0.0.1:${PORT}`));
  setInterval(() => {
    serial(async () => { const b = await batchNow(); if ((b as any).batched) console.log(ser({ batch: (b as any).index, anchorTx: (b as any).anchorTx })); await executeFinalWithdrawals(); }).catch((e) => console.log("batch:", String(e.message).split(String.fromCharCode(10))[0]));
  }, BATCH_MS);
}

export { st as gatewayState, encodeQledgerTx };
