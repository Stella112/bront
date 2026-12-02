// Independent checks of the bront-1 rollup, using only QoreChain's public Cosmos REST (x/rdk) and EVM JSON-RPC.
//   replayRollup   — re-executes every batch from genesis with the qledger-v1 executor (@qorechain/rdk), from the browser's
//                    own copy of the ledger, and compares the state root and withdrawals root with what the chain recorded.
//                    BRONT BIND/CHECKIN records in the inbox are checked with ML-DSA-87 against each machine's public key,
//                    which is read from the calldata of its FleetRegistry.registerMachine tx (public chain data).
//                    Same algorithm as the watchtower (apps/rollup/src/watchtower.ts), credited: Workshop 4 rollup example,
//                    qorechain/build-before-qday.
//   verifyReceipt  — buildSettlementReceipt + verifySettlementReceipt with a client: every field re-read from chain.
//   verifyVerdict  — the watchtower's ML-DSA-87 verdict signature, against the key hash pinned in this source file.
import {
  EMPTY_INBOX_ACC, QLEDGER_DEPOSIT_POSTER_PREFIX, QledgerLedger, RestClient, base64ToBytes, buildSettlementReceipt, bytesToHex,
  createRdkClient, decodeQledgerTx, encodeQledgerDeposit, executeQledger, hexToBytes, isRestNotFound, postedDataHash, qledgerAccumulate,
  verifySettlementReceipt, type QledgerEntry, type SettlementReceipt,
} from "@qorechain/rdk";
import { bytesToHex as vBytesToHex, decodeFunctionData, keccak256, parseAbiItem, toBytes, type Address, type Hex, type PublicClient } from "viem";
import { encodeCheckin, encodeRollupAccount, encodeWatchVerdict, verify } from "@bront/pq";
import { ABI } from "./abi.js";
import { dianaClient } from "./evm.js";
import { DIANA, type Check } from "./types.js";

export const ROLLUP = { chainId: "qorechain-diana", rollupId: "bront-1" } as const;
/** keccak256 of the watchtower's ML-DSA-87 verdict public key, pinned here (in git) so the server cannot swap it.
 *  The key is NOT registered on-chain; this pin is the trust anchor. Source: GET /api/control/rollup/watch on 2 Dec 2026. */
export const WATCHTOWER_KEY_HASH = "0xa3d09f237fb6b00e084b0b33903a4f78a45647165daeefc7d5ca1997a7cd97d3" as Hex;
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

const pkCache = new Map<string, Hex | null>();
/** a machine's ML-DSA-87 public key from the calldata of its registerMachine tx, checked against the stored key hash */
export async function machinePubkey(machineId: Hex, client: PublicClient = dianaClient()): Promise<Hex | undefined> {
  const k = machineId.toLowerCase();
  if (pkCache.has(k)) return pkCache.get(k) ?? undefined;
  const head = await client.getBlockNumber();
  const ev = parseAbiItem("event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory)");
  for (let from = FLEET_FROM; from <= head; from += 9_000n) {
    const to = from + 8_999n > head ? head : from + 8_999n;
    const logs = await client.getLogs({ address: FLEET, event: ev, args: { machineId }, fromBlock: from, toBlock: to });
    if (!logs.length) continue;
    const tx = await client.getTransaction({ hash: logs[0].transactionHash! });
    try {
      const { args } = decodeFunctionData({ abi: ABI.FleetRegistry as any, data: tx.input }) as { args: readonly unknown[] };
      const pk = args[4] as Hex;
      const ok = keccak256(pk).toLowerCase() === String((logs[0] as any).args.machineKeyHash).toLowerCase();
      pkCache.set(k, ok ? pk : null);
      return ok ? pk : undefined;
    } catch { pkCache.set(k, null); return undefined; }
  }
  pkCache.set(k, null);
  return undefined;
}


// ---- inbox entries: read the rollup's whole post + deposit history ONCE (the RDK's fetchQledgerEntries re-reads it for every
// batch), then, per batch, check the entries against the chain's own inbox accumulator. Adapted from @qorechain/rdk 0.9.0
// fetchQledgerEntries (dist/index.js), same matching and the same accumulator check.
const attrs = (ev: any) => Object.fromEntries((Array.isArray(ev.attributes) ? ev.attributes : []).map((a: any) => [String(a.key), String(a.value ?? "")]));
async function inboxHistory(rest: RestClient): Promise<Map<bigint, QledgerEntry>> {
  const bySeq = new Map<bigint, QledgerEntry>();
  const q = (t: string) => `${t}.rollup_id='${ROLLUP.rollupId}'`;
  for (const tx of (await rest.searchTxs(q("rdk_data_posted"))) as any[]) {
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
  for (const tx of (await rest.searchTxs(q("rdk_rollup_deposit"))) as any[]) {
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
async function entriesFor(rest: RestClient, all: Map<bigint, QledgerEntry>, from: bigint, to: bigint, accFrom: Uint8Array) {
  const entries: QledgerEntry[] = [];
  for (let s = from + 1n; s <= to; s++) {
    const e = all.get(s);
    if (!e) throw new Error(`inbox entry ${s} not found in the node's transaction index`);
    entries.push(e);
  }
  const accTo = bytesToHex(qledgerAccumulate({ chainId: ROLLUP.chainId, rollupId: ROLLUP.rollupId, from, accFrom, entries }));
  let want: string | undefined;
  try { want = (await rest.getPostedData(ROLLUP.rollupId, to)).inboxAcc; } catch (err) {
    if (!isRestNotFound(err)) throw err;
    const inbox = await rest.getInbox(ROLLUP.rollupId);
    if (BigInt(inbox.headSequence) === to) want = inbox.headAcc;
  }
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
  status: string;
}
export interface ReplayOptions {
  maxBatches?: number;
  onBatch?: (b: BatchReplay) => void;
  /** test hook: change the chain's claimed roots before comparing (tamper tests) */
  tamperBatch?: (b: any) => any;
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
  const all = await inboxHistory(rest);
  for (let i = 0; i < max; i++) {
    let b: any = await rest.getBatch(ROLLUP.rollupId, i).catch(() => null);
    if (!b) break;
    if (opts.tamperBatch) b = opts.tamperBatch({ ...b });
    const from = BigInt(b.inboxStart ?? seq), to = BigInt(b.inboxEnd);
    const { entries, accOk } = await entriesFor(rest, all, from, to, acc);
    const ledger = new QledgerLedger();
    for (const a of accounts) ledger.set(a.id, a.balance, a.nonce);
    const result = executeQledger({ chainId: ROLLUP.chainId, rollupId: ROLLUP.rollupId }, ledger as any, entries);
    const computedStateRoot = bytesToHex(result.stateRoot).toLowerCase();
    const computedWithdrawalsRoot = bytesToHex(result.withdrawalsRoot).toLowerCase();
    let transfers = 0, binds = 0, checkins = 0, badSignatures = 0;
    for (const e of entries) {
      const q = decodeQledgerTx(e.payload);
      if (q) { transfers++; continue; }
      const rec = decodeRecord(e.payload);
      if (!rec) continue;
      const pk = await machinePubkey(rec.machineId, client).catch(() => undefined);
      if (!pk) { badSignatures++; continue; }
      const ok = rec.kind === "BIND"
        ? verify(pk, encodeRollupAccount({ machineId: rec.machineId, accountId: rec.accountId }), rec.sig)
        : verify(pk, encodeCheckin({ machineId: rec.machineId, releaseId: rec.releaseId, manifestHash: rec.manifestHash, challengeRef: rec.challengeRef, timestamp: rec.timestamp }), rec.sig);
      if (!ok) badSignatures++;
      else if (rec.kind === "BIND") binds++;
      else checkins++;
    }
    const chainW = strip(b.withdrawalsRoot);
    const rep: BatchReplay = {
      batchIndex: i, entries: entries.length, status: String(b.status ?? ""),
      chainStateRoot: strip(b.stateRoot), computedStateRoot, stateRootOk: computedStateRoot === strip(b.stateRoot),
      chainWithdrawalsRoot: chainW, computedWithdrawalsRoot,
      withdrawalsOk: !chainW || computedWithdrawalsRoot === chainW || (result.withdrawals.length === 0 && /^0*$/.test(chainW)),
      accumulatorOk: accOk, transfers, records: { binds, checkins, badSignatures },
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
/** The watchtower's signed verdict: key pinned in source, signature checked here, root compared with the chain's batch. */
export async function verifyVerdict(v: Verdict, verdictKey: Hex, opts: { chainStateRoot?: string } = {}): Promise<Check[]> {
  const kh = keccak256(verdictKey);
  const checks: Check[] = [
    { label: "Verdict and watchtower key come from BRONT's server", level: "reported", ok: true },
    { label: "Watchtower key matches the key hash pinned in BRONT's source (not registered on-chain)", level: "crypto", ok: kh.toLowerCase() === WATCHTOWER_KEY_HASH, detail: kh },
  ];
  const msg = encodeWatchVerdict({ batchIndex: BigInt(v.batchIndex), stateRoot: ("0x" + strip(v.stateRoot)) as Hex, rootOk: v.rootOk, checkedPays: v.pays.length, violations: v.violations });
  checks.push({ label: `Watchtower ML-DSA-87 signature on batch ${v.batchIndex} verified in this browser`, level: "crypto", ok: verify(verdictKey, msg, v.signature) });
  if (opts.chainStateRoot !== undefined)
    checks.push({ label: "The verdict's state root is the root QoreChain recorded for that batch", level: "chain", ok: strip(opts.chainStateRoot) === strip(v.stateRoot) });
  return checks;
}

export async function chainBatchRoot(batchIndex: number): Promise<string | undefined> {
  const b: any = await restClient().getBatch(ROLLUP.rollupId, batchIndex).catch(() => null);
  return b ? strip(b.stateRoot) : undefined;
}
