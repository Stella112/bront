// Independent checks of the bront-1 rollup, using only QoreChain's public Cosmos REST (x/rdk) and EVM JSON-RPC.
//   replayRollup   — re-executes every batch from genesis with the qledger-v1 executor (@qorechain/rdk), from the browser's
//                    own copy of the ledger, and compares the state root and withdrawals root with what the chain recorded.
//                    BRONT BIND/CHECKIN records in the inbox are checked with ML-DSA-87 against each machine's public key,
//                    which is read from the calldata of its FleetRegistry.registerMachine tx (public chain data).
//                    Same algorithm as the watchtower (apps/rollup/src/watchtower.ts), credited: Workshop 4 rollup example,
//                    qorechain/build-before-qday.
//   verifyReceipt  — buildSettlementReceipt + verifySettlementReceipt with a client: every field re-read from chain.
//   payRules       — re-applies BRONT's rollup payment rules to every executed PAY with historical EVM reads at the
//                    post's height (same rules and reason codes as apps/rollup/src/trust.ts).
//   verifyVerdict  — the watchtower's ML-DSA-87 verdict signature, with the key read from QoreChain: it is registered in
//                    FleetRegistry (class "bront-watchtower") under the Bront Devices maker credential.
import {
  EMPTY_INBOX_ACC, QLEDGER_DEPOSIT_POSTER_PREFIX, QledgerLedger, RestClient, base64ToBytes, buildSettlementReceipt, bytesToHex,
  createRdkClient, decodeQledgerTx, encodeQledgerDeposit, executeQledger, hexToBytes, isRestNotFound, postedDataHash, qledgerAccumulate,
  qledgerAccountId, verifyQledgerTx, QLEDGER_KIND_TRANSFER, verifySettlementReceipt, type QledgerEntry, type SettlementReceipt,
} from "@qorechain/rdk";
import { bytesToHex as vBytesToHex, createPublicClient, http, decodeFunctionData, keccak256, parseAbi, parseAbiItem, toBytes, type Address, type Hex, type PublicClient } from "viem";
import { category, encodeCheckin, encodeRollupAccount, encodeWatchVerdict, verify } from "@bront/pq";
import { ABI } from "./abi.js";
import { diana, dianaClient } from "./evm.js";
import { DIANA, type Check } from "./types.js";

export const ROLLUP = { chainId: "qorechain-diana", rollupId: "bront-1" } as const;
/** The watchtower's machine id in FleetRegistry (= keccak256 of its ML-DSA-87 verdict key). Registered on 2 Dec 2026 by
 *  scripts/src/register-watchtower.ts, tx 0x63477097d4877141ed22d3fc90014bd4351a3611145fc6763bcd7cc9fde5e244 (block 11157735),
 *  with the Bront Devices maker credential and the key's proof of possession, both checked on-chain by pqcVerify.
 *  The browser reads the key from that registration's calldata and checks it against the hash FleetRegistry stores. */
export const WATCHTOWER_KEY_HASH = "0xa3d09f237fb6b00e084b0b33903a4f78a45647165daeefc7d5ca1997a7cd97d3" as Hex;
export const WATCHTOWER_CLASS = keccak256(toBytes("bront-watchtower"));
/** FleetRegistry (deployments/diana.json) and its deploy block, for finding machine public keys */
const FLEET = "0x0eb82a1b72961d9319b46611e36abe796eeaf81a" as Address;
const FLEET_FROM = 11077874n;

const restClient = () => new RestClient(DIANA.rest);
const strip = (h: string) => String(h ?? "").toLowerCase().replace(/^0x/, "");

// ---- BRONT inbox records (same layout as apps/rollup/src/records.ts) ----
const MAGIC_BIND = toBytes("BRB1"), MAGIC_CHECKIN = toBytes("BRC1");
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const rd64 = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0);
type Rec =
  | { kind: "BIND"; machineId: Hex; accountId: Hex; sig: Hex }
  | { kind: "CHECKIN"; machineId: Hex; releaseId: bigint; manifestHash: Hex; challengeRef: Hex; timestamp: bigint; sig: Hex };
export function decodeRecord(p: Uint8Array): Rec | undefined {
  if (p.length < 4) return undefined;
  const m = p.slice(0, 4);
  if (eq(m, MAGIC_BIND) && p.length === 4 + 32 + 32 + 4627)
    return { kind: "BIND", machineId: vBytesToHex(p.slice(4, 36)), accountId: vBytesToHex(p.slice(36, 68)), sig: vBytesToHex(p.slice(68)) };
  if (eq(m, MAGIC_CHECKIN) && p.length === 4 + 32 + 8 + 32 + 32 + 8 + 4627)
    return { kind: "CHECKIN", machineId: vBytesToHex(p.slice(4, 36)), releaseId: rd64(p.slice(36, 44)), manifestHash: vBytesToHex(p.slice(44, 76)),
      challengeRef: vBytesToHex(p.slice(76, 108)), timestamp: rd64(p.slice(108, 116)), sig: vBytesToHex(p.slice(116)) };
  return undefined;
}

const regCache = new Map<string, Promise<{ pubkey: Hex; tx: Hex } | null>>();
/** a machine's ML-DSA-87 public key from the calldata of its registerMachine tx, checked against the stored key hash */
export function machineReg(machineId: Hex, client: PublicClient = dianaClient()): Promise<{ pubkey: Hex; tx: Hex } | null> {
  const k = machineId.toLowerCase();
  if (!regCache.has(k)) regCache.set(k, (async () => {
    const head = await client.getBlockNumber();
    const ev = parseAbiItem("event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory)");
    const ranges: [bigint, bigint][] = [];
    for (let from = FLEET_FROM; from <= head; from += 9_000n) ranges.push([from, from + 8_999n > head ? head : from + 8_999n]);
    const found = await Promise.all(ranges.map(([from, to]) => client.getLogs({ address: FLEET, event: ev, args: { machineId }, fromBlock: from, toBlock: to })));
    const log = found.flat()[0];
    if (!log) return null;
    const tx = await client.getTransaction({ hash: log.transactionHash! });
    try {
      const { args } = decodeFunctionData({ abi: ABI.FleetRegistry as any, data: tx.input }) as { args: readonly unknown[] };
      const pk = args[4] as Hex;
      return keccak256(pk).toLowerCase() === String((log as any).args.machineKeyHash).toLowerCase() ? { pubkey: pk, tx: log.transactionHash! } : null;
    } catch { return null; }
  })().catch((e) => { regCache.delete(k); throw e; }));
  return regCache.get(k)!;
}
export async function machinePubkey(machineId: Hex, client: PublicClient = dianaClient()): Promise<Hex | undefined> {
  return (await machineReg(machineId, client))?.pubkey;
}

// ---- BRONT payment rules on bront-1, re-applied in the browser (same rules and reason codes as apps/rollup/src/trust.ts)
export const REASON_NAME: Record<number, string> = { [-1]: "STATE_NOT_READABLE", 0: "OK", 1: "NOT_BOUND", 2: "NO_CREDENTIAL", 3: "PAYER_REVOKED", 4: "NO_FRESH_CHECKIN", 5: "PAYER_FIRMWARE", 6: "PAYER_RECALLED", 7: "CATEGORY_NOT_ALLOWED", 8: "OVER_DAILY_CAP", 9: "PROVIDER_NOT_TRUSTED" };
/** deployments/diana.json: the registries never moved; MachineWallet versions and their deploy blocks (found with eth_getCode) */
const REG = { release: "0xf8b2555b1b60dda376e8c48d09cbb7e57666bd04", attestation: "0xb4ee37ad032e409813ee754c1d2434f4fcfd79a9" } as const;
const WALLETS: { v: string; address: Address; from: bigint }[] = [
  { v: "v6", address: "0x242f1ee6dd0da625405b13328c53b4b704b9df84", from: 11142738n },
  { v: "v5", address: "0xb247445d663e343d15b9958ca93c7ded487d78f2", from: 11139742n },
  { v: "v4", address: "0x147c2edf6b05322ff3ae28945ebb27f21e1cba00", from: 11093175n },
];
const FRESHNESS_SECONDS = 1800; // deployments/diana.json params.freshnessSeconds
const COMPUTE = category("COMPUTE");
// signatures from contracts/src (ReleaseRegistry.sol, Attestation.sol, FleetRegistry.sol, MachineWallet.sol)
const RULES = parseAbi([
  "function getMachine(bytes32) view returns ((bytes32 deviceClass, bytes32 machineKeyHash, bytes32 makerHash, bool registered, bool revoked))",
  "function hasActiveCredential(bytes32) view returns (bool)",
  "function firmwareVersion(bytes32) view returns (uint32)",
  "function firmwareManifest(bytes32) view returns (bytes32)",
  "function lastReleaseId(bytes32) view returns (uint256)",
  "function approvedManifest(bytes32, uint32) view returns (bytes32)",
  "function isBlockedByRecall(uint256) view returns (bool)",
  "function isCategoryAllowed(bytes32, bytes32) view returns (bool)",
  "function categoryPolicy(bytes32, bytes32) view returns (uint256)",
  "function providerTrust(bytes32, bytes32) view returns (uint8)",
]);
export interface PayRuleResult { payer: Hex; provider: Hex; amount: bigint; height: bigint; code: number; reason: string; wallet?: string }
interface PayJob { payer: Hex; provider: Hex; amount: bigint; height: bigint; lastCheckinAt?: number; spentToday: bigint; now: number }
async function payRules(client: PublicClient, p: PayJob): Promise<{ code: number; wallet?: string }> {
  const r = (address: string, functionName: string, args: unknown[]) => client.readContract({ address: address as Address, abi: RULES, functionName, args, blockNumber: p.height } as any) as Promise<any>;
  const [m, cred, fw, man, rel] = await Promise.all([
    r(FLEET, "getMachine", [p.payer]), r(FLEET, "hasActiveCredential", [p.payer]),
    r(REG.attestation, "firmwareVersion", [p.payer]), r(REG.attestation, "firmwareManifest", [p.payer]), r(REG.attestation, "lastReleaseId", [p.payer]),
  ]);
  if (!m.registered || !cred) return { code: 2 };
  if (m.revoked) return { code: 3 };
  if (!p.lastCheckinAt || p.lastCheckinAt + FRESHNESS_SECONDS < p.now) return { code: 4 };
  const [approved, recalled] = await Promise.all([r(REG.release, "approvedManifest", [m.deviceClass, fw]), r(REG.release, "isBlockedByRecall", [rel])]);
  if (String(approved).toLowerCase() !== String(man).toLowerCase()) return { code: 5 };
  if (recalled) return { code: 6 };
  // the wallet whose policy the payer used at that height: newest deployed version with the category allowed
  let wallet: (typeof WALLETS)[number] | undefined;
  let unreadable = 0;
  for (const w of WALLETS.filter((x) => x.from <= p.height)) {
    const ok = await r(w.address, "isCategoryAllowed", [p.payer, COMPUTE]).catch(() => { unreadable++; return false; });
    if (ok) { wallet = w; break; }
  }
  if (!wallet) return { code: unreadable ? -1 : 7 };
  const got = await Promise.all([r(wallet.address, "categoryPolicy", [p.payer, COMPUTE]), r(wallet.address, "providerTrust", [p.provider, COMPUTE])]).catch(() => null);
  if (!got) return { code: -1, wallet: wallet.v };
  const [cap, why] = got;
  if (p.spentToday + p.amount > BigInt(cap)) return { code: 8, wallet: wallet.v };
  if (Number(why) !== 0) return { code: 9, wallet: wallet.v };
  return { code: 0, wallet: wallet.v };
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); } }));
  return out;
}

// ---- inbox entries: read the rollup's whole post + deposit history ONCE (the RDK's fetchQledgerEntries re-reads it for every
// batch), then, per batch, check the entries against the chain's own inbox accumulator. Adapted from @qorechain/rdk 0.9.0
// fetchQledgerEntries (dist/index.js), same matching and the same accumulator check.
const attrs = (ev: any) => Object.fromEntries((Array.isArray(ev.attributes) ? ev.attributes : []).map((a: any) => [String(a.key), String(a.value ?? "")]));
/** RestClient.searchTxs (@qorechain/rdk 0.9.0) with pages 2..n fetched in parallel once page 1 gives the total. */
async function searchAll(query: string): Promise<any[]> {
  const url = (page: number) => `${DIANA.rest}/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(query)}&page=${page}&limit=100&order_by=ORDER_BY_ASC`;
  const get = async (page: number) => { const r = await fetch(url(page)); if (!r.ok) throw new Error(`tx search page ${page}: HTTP ${r.status}`); return r.json() as Promise<any>; };
  const first = await get(1);
  const total = Number(first.total ?? 0);
  const pages = Math.min(50, Math.ceil(total / 100));
  const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => get(i + 2)));
  const out = [first, ...rest].flatMap((b) => (Array.isArray(b.tx_responses) ? b.tx_responses : []));
  if (total && out.length < total) throw new Error(`tx search returned ${out.length} of ${total} transactions`);
  return out;
}
async function inboxHistory(rest: RestClient): Promise<Map<bigint, QledgerEntry>> {
  const bySeq = new Map<bigint, QledgerEntry>();
  const q = (t: string) => `${t}.rollup_id='${ROLLUP.rollupId}'`;
  const [posted, deposits] = await Promise.all([searchAll(q("rdk_data_posted")), searchAll(q("rdk_rollup_deposit"))]);
  for (const tx of posted) {
    const height = BigInt(String(tx.height ?? "0"));
    const msgs = (tx.tx?.body?.messages ?? []).filter((m: any) => m["@type"] === "/qorechain.rdk.v1.MsgPostRollupData");
    for (const ev of tx.events ?? []) {
      if (ev.type !== "rdk_data_posted") continue;
      const a = attrs(ev);
      if (a.rollup_id !== ROLLUP.rollupId) continue;
      const m = msgs.find((x: any) => bytesToHex(postedDataHash(base64ToBytes(String(x.data ?? "")))) === a.data_hash && String(x.poster) === a.poster);
      if (!m) throw new Error(`post ${a.sequence} in ${tx.txhash}: payload does not match its data hash`);
      bySeq.set(BigInt(a.sequence ?? "0"), { height, poster: a.poster, payload: base64ToBytes(String(m.data)) } as QledgerEntry);
    }
  }
  for (const tx of deposits) {
    const height = BigInt(String(tx.height ?? "0"));
    for (const ev of tx.events ?? []) {
      if (ev.type !== "rdk_rollup_deposit") continue;
      const a = attrs(ev);
      if (a.rollup_id !== ROLLUP.rollupId) continue;
      bySeq.set(BigInt(a.sequence ?? "0"), {
        height, poster: QLEDGER_DEPOSIT_POSTER_PREFIX + a.depositor,
        payload: encodeQledgerDeposit(hexToBytes(a.account), BigInt((a.amount ?? "0").replace(/uqor$/, ""))),
      } as QledgerEntry);
    }
  }
  return bySeq;
}
async function chainAcc(rest: RestClient, to: bigint): Promise<string | undefined> {
  try { return (await rest.getPostedData(ROLLUP.rollupId, to)).inboxAcc; } catch (err) {
    if (!isRestNotFound(err)) throw err;
    const inbox = await rest.getInbox(ROLLUP.rollupId);
    return BigInt(inbox.headSequence) === to ? inbox.headAcc : undefined;
  }
}
function entriesFor(all: Map<bigint, QledgerEntry>, from: bigint, to: bigint, accFrom: Uint8Array, want: string | undefined) {
  const entries: QledgerEntry[] = [];
  for (let s = from + 1n; s <= to; s++) {
    const e = all.get(s);
    if (!e) throw new Error(`inbox entry ${s} not found in the node's transaction index`);
    entries.push(e);
  }
  const accTo = bytesToHex(qledgerAccumulate({ chainId: ROLLUP.chainId, rollupId: ROLLUP.rollupId, from, accFrom, entries }));
  return { entries, accOk: !!want && strip(want) === accTo };
}

export interface BatchReplay {
  batchIndex: number;
  entries: number;
  chainStateRoot: string;
  computedStateRoot: string;
  stateRootOk: boolean;
  chainWithdrawalsRoot: string;
  computedWithdrawalsRoot: string;
  withdrawalsOk: boolean;
  accumulatorOk: boolean;
  transfers: number;
  records: { binds: number; checkins: number; badSignatures: number };
  /** BRONT payment rules re-applied to every executed PAY (unless opts.rules === false) */
  pays: PayRuleResult[];
  status: string;
}
export interface ReplayOptions {
  maxBatches?: number;
  onBatch?: (b: BatchReplay) => void;
  /** test hook: change the chain's claimed roots before comparing (tamper tests) */
  tamperBatch?: (b: any) => any;
  /** re-apply BRONT's payment rules to every executed PAY with historical EVM reads (default true) */
  rules?: boolean;
  /** only re-apply the rules to batches with index >= rulesFrom (BIND/CHECKIN/spend tracking still runs from genesis) */
  rulesFrom?: number;
  /** alternative to rulesFrom: only the latest N batches */
  rulesLast?: number;
}

/** Re-execute bront-1 from genesis. Each batch's roots must equal the chain's. */
export async function replayRollup(opts: ReplayOptions = {}): Promise<{ batches: BatchReplay[]; checks: Check[] }> {
  const rest = restClient();
  const client = dianaClient();
  let acc: Uint8Array = EMPTY_INBOX_ACC;
  let seq = 0n;
  let accounts: { id: Uint8Array; balance: bigint; nonce: bigint }[] = [];
  const batches: BatchReplay[] = [];
  const max = opts.maxBatches ?? 10_000;
  const allP = inboxHistory(rest);
  // batch headers and the chain's inbox accumulators in parallel (before: ~140 sequential REST reads)
  const raw: any[] = [];
  for (let i = 0; i < max; i += 8) {
    const got = await Promise.all(Array.from({ length: Math.min(8, max - i) }, (_, j) => rest.getBatch(ROLLUP.rollupId, i + j).catch(() => null)));
    const stop = got.findIndex((x) => !x);
    raw.push(...(stop === -1 ? got : got.slice(0, stop)));
    if (stop !== -1) break;
  }
  if (opts.rulesLast !== undefined && opts.rulesFrom === undefined) opts = { ...opts, rulesFrom: Math.max(0, raw.length - opts.rulesLast) };
  const [accs, all] = await Promise.all([pool(raw, 8, (b) => chainAcc(rest, BigInt(b.inboxEnd))), allP]);
  const binds = new Map<string, Hex>(); // qledger account id (hex, no 0x) -> BRONT machine id, from signed BIND records
  const lastCheckin = new Map<string, number>(); // machine id -> timestamp of its latest signed CHECKIN
  const spent = new Map<string, bigint>(); // machine|UTC day -> rollup spend so far
  const rules = opts.rules !== false;
  // historical eth_calls go out as JSON-RPC batches (evm-testnet.qore.host accepts batch requests; checked 2 Dec 2026)
  const ruleClient = createPublicClient({ chain: diana, transport: http(DIANA.evmRpc, { batch: { batchSize: 40, wait: 15 }, retryCount: 2 }) }) as PublicClient;
  for (let i = 0; i < raw.length; i++) {
    let b: any = raw[i];
    if (opts.tamperBatch) b = opts.tamperBatch({ ...b });
    const from = BigInt(b.inboxStart ?? seq), to = BigInt(b.inboxEnd);
    const { entries, accOk } = entriesFor(all, from, to, acc, accs[i]);
    const ledger = new QledgerLedger();
    for (const a of accounts) ledger.set(a.id, a.balance, a.nonce);
    const result = executeQledger({ chainId: ROLLUP.chainId, rollupId: ROLLUP.rollupId }, ledger as any, entries);
    const computedStateRoot = bytesToHex(result.stateRoot).toLowerCase();
    const computedWithdrawalsRoot = bytesToHex(result.withdrawalsRoot).toLowerCase();
    let transfers = 0, nBinds = 0, checkins = 0, badSignatures = 0;
    const jobs: PayJob[] = [];
    const unbound: PayRuleResult[] = [];
    const now = Number(b.submittedTime || 0);
    const day = Math.floor(now / 86400);
    for (const e of entries) {
      const q = decodeQledgerTx(e.payload);
      if (q) {
        transfers++;
        if (!rules || q.kind !== QLEDGER_KIND_TRANSFER || !q.to || !verifyQledgerTx(q, ROLLUP.chainId, ROLLUP.rollupId)) continue;
        const payer = binds.get(strip(bytesToHex(qledgerAccountId(q.publicKey))));
        const provider = binds.get(strip(bytesToHex(q.to)));
        const amount = BigInt(q.amount as any);
        if (!payer || !provider) { if (i >= (opts.rulesFrom ?? 0)) unbound.push({ payer: payer ?? ("0x" as Hex), provider: provider ?? ("0x" as Hex), amount, height: BigInt(e.height), code: 1, reason: "NOT_BOUND" }); continue; }
        const key = `${payer.toLowerCase()}|${day}`;
        const before = spent.get(key) ?? 0n;
        if (i >= (opts.rulesFrom ?? 0)) jobs.push({ payer, provider, amount, height: BigInt(e.height), lastCheckinAt: lastCheckin.get(payer.toLowerCase()), spentToday: before, now });
        spent.set(key, before + amount);
        continue;
      }
      const rec = decodeRecord(e.payload);
      if (!rec) continue;
      const pk = await machinePubkey(rec.machineId, client).catch(() => undefined);
      if (!pk) { badSignatures++; continue; }
      const ok = rec.kind === "BIND"
        ? verify(pk, encodeRollupAccount({ machineId: rec.machineId, accountId: rec.accountId }), rec.sig)
        : verify(pk, encodeCheckin({ machineId: rec.machineId, releaseId: rec.releaseId, manifestHash: rec.manifestHash, challengeRef: rec.challengeRef, timestamp: rec.timestamp }), rec.sig);
      if (!ok) badSignatures++;
      else if (rec.kind === "BIND") { nBinds++; binds.set(strip(rec.accountId), rec.machineId); }
      else { checkins++; lastCheckin.set(rec.machineId.toLowerCase(), Number(rec.timestamp)); }
    }
    const pays: PayRuleResult[] = [...unbound, ...(await pool(jobs, 12, async (j) => {
      const r = await payRules(ruleClient, j);
      return { payer: j.payer, provider: j.provider, amount: j.amount, height: j.height, code: r.code, reason: REASON_NAME[r.code] ?? String(r.code), wallet: r.wallet };
    }))];
    const chainW = strip(b.withdrawalsRoot);
    const rep: BatchReplay = {
      batchIndex: i, entries: entries.length, status: String(b.status ?? ""),
      chainStateRoot: strip(b.stateRoot), computedStateRoot, stateRootOk: computedStateRoot === strip(b.stateRoot),
      chainWithdrawalsRoot: chainW, computedWithdrawalsRoot,
      withdrawalsOk: !chainW || computedWithdrawalsRoot === chainW || (result.withdrawals.length === 0 && /^0*$/.test(chainW)),
      accumulatorOk: accOk, transfers, records: { binds: nBinds, checkins, badSignatures }, pays,
    };
    batches.push(rep);
    opts.onBatch?.(rep);
    accounts = (ledger as any).accounts().map((a: any) => ({ id: a.id, balance: BigInt(a.balance), nonce: BigInt(a.nonce) }));
    acc = qledgerAccumulate({ chainId: ROLLUP.chainId, rollupId: ROLLUP.rollupId, from, accFrom: acc, entries });
    seq = to;
  }
  const bad = batches.filter((x) => !x.stateRootOk || !x.withdrawalsOk);
  const badAcc = batches.filter((x) => !x.accumulatorOk);
  const checks: Check[] = [
    { label: `Read ${batches.length} batches and their inbox entries from QoreChain (x/rdk REST)`, level: "chain", ok: batches.length > 0, detail: DIANA.rest },
    { label: `Inbox entries match the chain's inbox accumulator for ${batches.length - badAcc.length}/${batches.length} batches (nothing dropped, added or reordered)`,
      level: "chain", ok: batches.length > 0 && badAcc.length === 0, detail: badAcc.length ? `mismatch in batch ${badAcc.map((x) => x.batchIndex).join(", ")}` : undefined },
    { label: `Re-executed every batch with qledger-v1 in this browser: state and withdrawals roots match the chain for ${batches.length - bad.length}/${batches.length}`,
      level: "crypto", ok: batches.length > 0 && bad.length === 0, detail: bad.length ? `mismatch in batch ${bad.map((x) => x.batchIndex).join(", ")}` : undefined },
    { label: `BRONT records in the inbox: ${batches.reduce((n, x) => n + x.records.binds, 0)} account bindings and ${batches.reduce((n, x) => n + x.records.checkins, 0)} check-ins with valid ML-DSA-87 signatures`,
      level: "crypto", ok: true, detail: `${batches.reduce((n, x) => n + x.records.badSignatures, 0)} records ignored (unsigned or bad signature; anyone can post to the inbox)` },
  ];
  if (rules) {
    const pays = batches.flatMap((x) => x.pays.map((p) => ({ ...p, batch: x.batchIndex })));
    const bad = pays.filter((p) => p.code > 0);
    const unread = pays.filter((p) => p.code < 0);
    checks.push({
      label: `Re-applied BRONT's payment rules to ${pays.length} executed payments${opts.rulesFrom ? ` (batches ${opts.rulesFrom}–${batches.length - 1})` : ""}, reading QoreChain state at each payment's height: ${pays.length - bad.length - unread.length} pass, ${bad.length} break a rule${unread.length ? `, ${unread.length} not checkable (historical wallet state not readable)` : ""}`,
      level: "chain", ok: pays.length > 0 && bad.length === 0,
      detail: bad.length ? bad.slice(0, 6).map((p) => `batch ${p.batch}: ${p.reason}`).join("; ") : "machine credential, not revoked, fresh signed check-in, approved release, not recalled, category allowed, within daily cap, provider trusted",
    });
  }
  return { batches, checks };
}

/** Settlement receipt for one batch, re-verified against live chain state (all fields re-read; ML-DSA-87 anchor signature). */
export async function verifyReceipt(batchIndex: number, opts: { tamper?: (r: SettlementReceipt) => SettlementReceipt } = {}) {
  const client = createRdkClient({ network: "testnet", endpoints: { rest: DIANA.rest } } as any);
  let receipt = await buildSettlementReceipt(client, ROLLUP.rollupId, batchIndex);
  if (opts.tamper) receipt = opts.tamper(structuredClone(receipt));
  const v = await verifySettlementReceipt(receipt, { client });
  const checks: Check[] = Object.entries(v.checks ?? {}).map(([k, ok]) => ({
    label: `Receipt check ${k}`, level: k === "pqcSignature" ? "crypto" : "chain", ok: Boolean(ok),
  }) as Check);
  checks.push({ label: `Settlement receipt for batch ${batchIndex}: ${v.valid ? "valid" : "NOT valid"} (mode ${v.mode})`, level: "chain", ok: v.valid });
  return { receipt, result: v, checks };
}

export interface Verdict { batchIndex: number; stateRoot: string; rootOk: boolean; pays: unknown[]; violations: number; signature: Hex; verdictKeyHash?: string }

const VK = parseAbi(["function getMachine(bytes32) view returns ((bytes32 deviceClass, bytes32 machineKeyHash, bytes32 makerHash, bool registered, bool revoked))"]);
let wtCache: Promise<{ pubkey?: Hex; tx?: Hex; checks: Check[] }> | undefined;
/** The watchtower's verdict key, read from QoreChain: FleetRegistry registration calldata, stored key hash, class, revocation. */
export function watchtowerKey(client: PublicClient = dianaClient()): Promise<{ pubkey?: Hex; tx?: Hex; checks: Check[] }> {
  wtCache ??= (async () => {
    const [reg, m] = await Promise.all([machineReg(WATCHTOWER_KEY_HASH, client), client.readContract({ address: FLEET, abi: VK, functionName: "getMachine", args: [WATCHTOWER_KEY_HASH] }) as Promise<any>]);
    const checks: Check[] = [
      { label: "Watchtower key registered in FleetRegistry with the Bront Devices maker credential (ML-DSA-87, checked on-chain by pqcVerify)", level: "chain", ok: !!reg && m.registered, detail: reg?.tx },
      { label: "Registered as device class \"bront-watchtower\" and not revoked", level: "chain", ok: String(m.deviceClass).toLowerCase() === WATCHTOWER_CLASS.toLowerCase() && !m.revoked },
      { label: "The key in the registration calldata hashes to the key hash FleetRegistry stores", level: "crypto", ok: !!reg && keccak256(reg.pubkey).toLowerCase() === String(m.machineKeyHash).toLowerCase() },
    ];
    if (!checks.every((c) => c.ok)) wtCache = undefined;
    return { pubkey: reg?.pubkey, tx: reg?.tx, checks };
  })();
  return wtCache;
}

/** The watchtower's signed verdict: key read from QoreChain, signature checked here, root compared with the chain's batch.
 *  `reportedKey` (from BRONT's server) is only compared with the on-chain key; it is never trusted on its own. */
export async function verifyVerdict(v: Verdict, reportedKey?: Hex, opts: { chainStateRoot?: string } = {}): Promise<Check[]> {
  const wk = await watchtowerKey();
  const checks: Check[] = [{ label: "Verdict comes from BRONT's server", level: "reported", ok: true }, ...wk.checks];
  if (reportedKey) checks.push({ label: "The key BRONT's server reports is the key registered on-chain", level: "crypto", ok: !!wk.pubkey && reportedKey.toLowerCase() === wk.pubkey.toLowerCase() });
  const msg = encodeWatchVerdict({ batchIndex: BigInt(v.batchIndex), stateRoot: ("0x" + strip(v.stateRoot)) as Hex, rootOk: v.rootOk, checkedPays: v.pays.length, violations: v.violations });
  checks.push({ label: `Watchtower ML-DSA-87 signature on batch ${v.batchIndex} verified in this browser with the on-chain key`, level: "crypto", ok: !!wk.pubkey && verify(wk.pubkey, msg, v.signature) });
  if (opts.chainStateRoot !== undefined)
    checks.push({ label: "The verdict's state root is the root QoreChain recorded for that batch", level: "chain", ok: strip(opts.chainStateRoot) === strip(v.stateRoot) });
  return checks;
}

export async function chainBatchRoot(batchIndex: number): Promise<string | undefined> {
  const b: any = await restClient().getBatch(ROLLUP.rollupId, batchIndex).catch(() => null);
  return b ? strip(b.stateRoot) : undefined;
}
