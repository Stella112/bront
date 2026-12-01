// bront-1 watchtower (change order 11.3). Independent of the gateway: its own QoreChain account (for challenges) and
// its own ML-DSA-87 verdict key (keys/rollup/watchtower-verdict.seed). Needs no secret of the operator.
// For every batch, from CHAIN DATA only:
//   1. fetch exactly the inbox range the batch consumed (fetchQledgerEntries, accumulator tracked from EMPTY_INBOX_ACC)
//      and re-execute it with qledger-v1 from its own copy of the parent state; compare state + withdrawals roots.
//      On a mismatch: build the fraud proof and challenge the batch on-chain (buildQledgerFraudProof, challengeBatch).
//   2. check every executed PAY against BRONT's trust rules at the batch's height (trust.ts, historical EVM reads)
//      using the machines' BIND and CHECKIN records found in the inbox itself (ML-DSA-87 signatures verified here).
//   3. check the gateway's rejected list: a PAY rejected for a reason that did not hold is "wrongly rejected".
//   4. sign the verdict with ML-DSA-87 and serve it at /watch (127.0.0.1:8821; control proxies GET /rollup/watch).
// Pattern: Workshop 4 `watchtower` command (qorechain/build-before-qday workshop-4/01-rollup/rollup.mjs), credited.
import { createServer } from "node:http";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import {
  EMPTY_INBOX_ACC, QledgerLedger, buildQledgerFraudProof, bytesToHex, decodeQledgerTx, executeQledger, fetchQledgerEntries, hexToBytes,
  qledgerAccountId, qledgerAccumulate, QLEDGER_KIND_TRANSFER, verifyQledgerTx,
} from "@qorechain/rdk";
import { keccak256, toBytes, type Hex } from "viem";
import { category, encodeCheckin, encodeRollupAccount, encodeWatchVerdict, keyFromSeed, keyHash, pubHex, sign, verify } from "@bront/pq";
import { repoPath } from "@bront/scripts";
import { CHAIN, ROLLUP_ID, EXPLORER, connect } from "./bront1.js";
import { rest } from "./accounts.js";
import { REASON, REASON_NAME, checkPay } from "./trust.js";
import { decodeRecord, machinePubkey } from "./records.js";

const PORT = Number(process.env.WATCHTOWER_PORT ?? 8821);
const GATEWAY = process.env.ROLLUP_GATEWAY_URL ?? "http://127.0.0.1:8820";
const COMPUTE = category("COMPUTE");
const DATA = repoPath("apps/rollup/data/");
const FILE = new URL("watchtower.json", DATA);
const KEY_FILE = repoPath("keys/rollup/watchtower-verdict.seed");
mkdirSync(DATA, { recursive: true });
if (!existsSync(KEY_FILE)) writeFileSync(KEY_FILE, "0x" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
const VKEY = keyFromSeed(toBytes(readFileSync(KEY_FILE, "utf8").trim() as Hex));

interface Verdict {
  batchIndex: number; stateRoot: string; submittedAt: number; rootOk: boolean; withdrawalsOk: boolean; entries: number;
  pays: { machineId: string; providerId: string; amount: string; code: number; reason: string }[]; violations: number;
  checkins: number; binds: number; wronglyRejected: { machineId: string; claimed: string; actual: string }[];
  challengeTx?: string; verdictKeyHash: string; signature: string; at: string;
}
interface St { acc: string; seq: number; ledger: { id: string; balance: string; nonce: string }[]; nextBatch: number; binds: Record<string, { machineId: string; pubkey: string }>; checkins: Record<string, number>; spent: Record<string, Record<string, string>>; verdicts: Verdict[] }
const st: St = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { acc: bytesToHex(EMPTY_INBOX_ACC), seq: 0, ledger: [], nextBatch: 0, binds: {}, checkins: {}, spent: {}, verdicts: [] };
const save = () => writeFileSync(FILE, JSON.stringify(st, null, 2));

function ledgerFrom(accounts: St["ledger"]) {
  const l = new QledgerLedger();
  for (const a of accounts) l.set(hexToBytes(a.id), BigInt(a.balance), BigInt(a.nonce));
  return l;
}
const dec = new TextDecoder();

export async function checkNext(): Promise<Verdict | null> {
  const b: any = await rest.getBatch(ROLLUP_ID, st.nextBatch).catch(() => null);
  if (!b) return null;
  const from = BigInt(b.inboxStart ?? st.seq), to = BigInt(b.inboxEnd);
  const entries = await fetchQledgerEntries(rest, { chainId: CHAIN, rollupId: ROLLUP_ID, from, to, accFrom: hexToBytes(st.acc) });
  // 1. re-execute from our own parent state
  const ledger = ledgerFrom(st.ledger);
  const parent = ledgerFrom(st.ledger);
  const result = executeQledger({ chainId: CHAIN, rollupId: ROLLUP_ID }, ledger as any, entries);
  const rootOk = bytesToHex(result.stateRoot).toLowerCase() === String(b.stateRoot).toLowerCase().replace(/^0x/, "");
  const withdrawalsOk = !b.withdrawalsRoot || bytesToHex(result.withdrawalsRoot).toLowerCase() === String(b.withdrawalsRoot).toLowerCase().replace(/^0x/, "") || result.withdrawals.length === 0;
  let challengeTx: string | undefined;
  if (!rootOk && !String(b.status).toUpperCase().includes("REJECT")) {
    const { proof } = buildQledgerFraudProof({ chainId: CHAIN, rollupId: ROLLUP_ID }, parent as any, hexToBytes(st.acc), entries);
    const res: any = await (await connect("watchtower")).challengeBatch({ rollupId: ROLLUP_ID, batchIndex: BigInt(b.batchIndex), proof } as any, { fee: "auto" });
    challengeTx = res.transactionHash;
  }
  // 2. BRONT trust rules for every executed PAY, with BIND/CHECKIN records read from the same inbox range
  const pays: Verdict["pays"] = [];
  let checkins = 0, binds = 0;
  for (const e of entries) {
    const q = decodeQledgerTx(e.payload);
    if (!q) {
      // BRONT records (binary). Anyone can post to the inbox: anything malformed or unsigned is ignored, never trusted.
      const rec = decodeRecord(e.payload);
      if (!rec) continue;
      const pk = await machinePubkey(rec.machineId).catch(() => undefined);
      if (!pk) continue;
      if (rec.kind === "BIND" && verify(pk, encodeRollupAccount({ machineId: rec.machineId, accountId: rec.accountId }), rec.sig)) {
        st.binds[rec.accountId.toLowerCase().replace(/^0x/, "")] = { machineId: rec.machineId, pubkey: pk };
        binds++;
      } else if (rec.kind === "CHECKIN") {
        const msg = encodeCheckin({ machineId: rec.machineId, releaseId: rec.releaseId, manifestHash: rec.manifestHash, challengeRef: rec.challengeRef, timestamp: rec.timestamp });
        if (verify(pk, msg, rec.sig)) { st.checkins[rec.machineId.toLowerCase()] = Number(rec.timestamp); checkins++; }
      }
      continue;
    }
    if (q.kind !== QLEDGER_KIND_TRANSFER || !q.to || !verifyQledgerTx(q, CHAIN, ROLLUP_ID)) continue;
    const payer = st.binds[bytesToHex(qledgerAccountId(q.publicKey))];
    const prov = st.binds[bytesToHex(q.to)];
    const amount = BigInt(q.amount as any);
    if (!payer || !prov) { pays.push({ machineId: payer?.machineId ?? "unbound", providerId: prov?.machineId ?? "unbound", amount: amount.toString(), code: REASON.NOT_BOUND, reason: REASON_NAME[REASON.NOT_BOUND] }); continue; }
    const day = String(Math.floor(Number(b.submittedTime || Date.now() / 1000) / 86400));
    const spent = BigInt(st.spent[payer.machineId.toLowerCase()]?.[day] ?? "0");
    const t = await checkPay({ payer: payer.machineId as Hex, provider: prov.machineId as Hex, category: COMPUTE, amount, lastCheckinAt: st.checkins[payer.machineId.toLowerCase()], spentToday: spent, now: Number(b.submittedTime || Math.floor(Date.now() / 1000)), blockNumber: BigInt(e.height) });
    pays.push({ machineId: payer.machineId, providerId: prov.machineId, amount: amount.toString(), code: t.code, reason: REASON_NAME[t.code] });
    (st.spent[payer.machineId.toLowerCase()] ??= {})[day] = (spent + amount).toString();
  }
  // 3. the gateway's rejections for this batch: does each claimed reason actually hold now? (best effort, current state)
  const wronglyRejected: Verdict["wronglyRejected"] = [];
  try {
    const g: any = await (await fetch(`${GATEWAY}/state`)).json();
    const rec = (g.batches ?? []).find((x: any) => x.index === Number(b.batchIndex));
    for (const r of rec?.rejected ?? []) {
      if ([REASON.BAD_NONCE, REASON.BAD_SIGNATURE, REASON.NOT_BOUND, REASON.OVER_DAILY_CAP, REASON.NO_FRESH_CHECKIN].includes(r.code)) continue; // need the gateway's own context
      const t = await checkPay({ payer: r.machineId, provider: r.providerId, category: COMPUTE, amount: BigInt(r.amount || 0), lastCheckinAt: Math.floor(Date.now() / 1000), spentToday: 0n, now: Math.floor(Date.now() / 1000), blockNumber: BigInt(b.submittedAt) });
      if (t.code === REASON.OK) wronglyRejected.push({ machineId: r.machineId, claimed: r.reason, actual: "OK" });
    }
  } catch { /* gateway offline: skip this check */ }
  // 4. signed verdict
  const violations = pays.filter((p) => p.code !== REASON.OK).length + (rootOk ? 0 : 1) + wronglyRejected.length;
  const msg = encodeWatchVerdict({ batchIndex: BigInt(b.batchIndex), stateRoot: ("0x" + String(b.stateRoot).replace(/^0x/, "")) as Hex, rootOk, checkedPays: pays.length, violations });
  const v: Verdict = {
    batchIndex: Number(b.batchIndex), stateRoot: String(b.stateRoot), submittedAt: Number(b.submittedAt), rootOk, withdrawalsOk, entries: entries.length,
    pays, violations, checkins, binds, wronglyRejected, challengeTx, verdictKeyHash: keyHash(VKEY), signature: sign(VKEY, msg), at: new Date().toISOString(),
  };
  // advance: the honest state (ours), the accumulator, the next batch
  st.ledger = (ledger as any).accounts().map((a: any) => ({ id: bytesToHex(a.id), balance: String(a.balance), nonce: String(a.nonce) }));
  st.acc = bytesToHex(qledgerAccumulate({ chainId: CHAIN, rollupId: ROLLUP_ID, from: from, accFrom: hexToBytes(st.acc), entries }));
  st.seq = Number(to);
  st.nextBatch++;
  st.verdicts.unshift(v);
  st.verdicts.length = Math.min(st.verdicts.length, 100);
  save();
  return v;
}

if (/[\\/]src[\\/]watchtower\.js$/.test(process.argv[1] ?? "")) {
  createServer(async (req, res) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ rollupId: ROLLUP_ID, watchtower: "independent: own account + own ML-DSA-87 verdict key", verdictKey: pubHex(VKEY), verdictKeyHash: keyHash(VKEY), nextBatch: st.nextBatch, verdicts: st.verdicts.slice(0, 30), explorer: EXPLORER }));
  }).listen(PORT, "127.0.0.1", () => console.log(`bront-1 watchtower on http://127.0.0.1:${PORT}`));
  const loop = async () => { try { while (await checkNext()) { /* catch up */ } } catch (e) { console.log("watch:", String((e as Error).message).split(String.fromCharCode(10))[0]); } };
  await loop();
  setInterval(loop, 120_000);
}
export { keccak256 };
