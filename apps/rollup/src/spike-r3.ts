// Spike R3 (change order 11.2) on bront-1: deposit, a signed qledger transfer (PAY), a BRONT CHECKIN record posted as
// non-ledger inbox data, then plan + submit batch 0 and check its settlement receipt. Throwaway rollup accounts A/B
// (seeds kept in apps/rollup/data/bront1-state.json, git-ignored, testnet only).
// Questions: (1) does qledger-v1 accept a batch whose range contains a non-ledger payload (the CHECKIN) and treat it as
// a no-op (no balance change)? (2) does verifySettlementReceipt pass all checks for a BRONT batch?
import { randomBytes } from "node:crypto";
import {
  QledgerLedger, buildSettlementReceipt, bytesToHex, encodeQledgerTx, planQledgerBatch, qledgerKeypairFromSeed, signQledgerTx,
  verifySettlementReceipt,
} from "@qorechain/rdk";
import { CHAIN, ROLLUP_ID, check, connect, saveState, state } from "./bront1.js";
import { rdk, rest } from "./accounts.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitBlocks(n: number) {
  const h0 = Number(await rest.getLatestHeight());
  while (Number(await rest.getLatestHeight()) < h0 + n) await sleep(1500);
}

const tx = await connect();
state.spike ??= { seedA: bytesToHex(randomBytes(32)), seedB: bytesToHex(randomBytes(32)) };
saveState();
const A = qledgerKeypairFromSeed(state.spike.seedA);
const B = qledgerKeypairFromSeed(state.spike.seedB);
const out: Record<string, any> = { rollupId: ROLLUP_ID, accounts: { A: bytesToHex(A.accountId), B: bytesToHex(B.accountId) }, txs: [] };

if (!state.spike.posted) {
  out.txs.push(check(await tx.depositToRollup({ rollupId: ROLLUP_ID, account: A.accountId, amount: 2_000_000 } as any, { fee: "auto" }), "deposit 2 QOR into rollup account A"));
  const pay = signQledgerTx({ chainId: CHAIN, rollupId: ROLLUP_ID, ...A, nonce: 0, to: B.accountId, amount: 100_000 });
  out.txs.push(check(await tx.postRollupData({ rollupId: ROLLUP_ID, data: encodeQledgerTx(pay) } as any, { fee: "auto" }), "PAY: A pays B 0.1 QOR (qledger transfer, ML-DSA-44 signed)"));
  const checkin = new TextEncoder().encode(JSON.stringify({ bront: "CHECKIN/v1", machineId: "0x" + "ab".repeat(32), releaseId: 4, note: "spike" }));
  out.txs.push(check(await tx.postRollupData({ rollupId: ROLLUP_ID, data: checkin } as any, { fee: "auto" }), "CHECKIN record posted as non-ledger inbox data"));
  const wd = signQledgerTx({ chainId: CHAIN, rollupId: ROLLUP_ID, ...B, nonce: 0, recipient: tx.address, amount: 50_000 });
  out.txs.push(check(await tx.postRollupData({ rollupId: ROLLUP_ID, data: encodeQledgerTx(wd) } as any, { fee: "auto" }), "B withdraws 0.05 QOR to QoreChain"));
  state.spike.posted = true;
  saveState();
}
await waitBlocks(2);
const plan = await planQledgerBatch(rest, { chainId: CHAIN, rollupId: ROLLUP_ID, submitter: tx.address, ledger: new QledgerLedger() });
out.plan = {
  batchIndex: plan.input.batchIndex.toString(), entries: plan.entries.length, txCount: plan.input.txCount.toString(),
  accounts: plan.ledger.accounts().map((a: any) => ({ id: bytesToHex(a.id).slice(0, 18), balance: String(a.balance), nonce: String(a.nonce) })),
  withdrawals: plan.result.withdrawals.map((w) => ({ index: String(w.index), recipient: w.recipient, amount: String(w.amount) })),
};
out.txs.push(check(await tx.submitBatch(plan.input as any, { fee: "auto" }), `batch ${plan.input.batchIndex}: ${plan.entries.length} inbox entries, anchor signed with ML-DSA-87`));
state.batches ??= {};
state.batches[plan.input.batchIndex.toString()] = {
  ledger: plan.ledger.accounts().map((a: any) => ({ id: bytesToHex(a.id), balance: String(a.balance), nonce: String(a.nonce) })),
  withdrawals: out.plan.withdrawals,
};
saveState();
await waitBlocks(2);
const receipt = await buildSettlementReceipt(rdk, ROLLUP_ID, Number(plan.input.batchIndex));
const v = await verifySettlementReceipt(receipt, { client: rdk });
const forged = { ...receipt, stateRoot: receipt.stateRoot.slice(0, -1) + (receipt.stateRoot.endsWith("0") ? "1" : "0") };
const vf = await verifySettlementReceipt(forged, { client: rdk });
out.receipt = { algorithm: (receipt as any).algorithm, stateRoot: receipt.stateRoot, valid: v.valid, checks: v.checks, forgedValid: vf.valid };
state.spike.result = out;
saveState();
console.log(JSON.stringify(out, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2));
