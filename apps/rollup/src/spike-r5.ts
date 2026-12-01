// Spike R5 (change order 11.2): fraud proof on a deliberately wrong root, decided LOCALLY exactly as the chain decides
// it (checkQledgerFraud), against the REAL bront-1 batch 1 read from Diana. Local, so the operator's bond is not
// slashed (an on-chain challenge burns half of it). The watchtower files the same proof on-chain (challengeBatch)
// whenever a submitted root differs from its re-execution (apps/rollup/src/watchtower.ts).
import { writeFileSync } from "node:fs";
import {
  EMPTY_INBOX_ACC, QledgerLedger, buildQledgerFraudProof, bytesToHex, checkQledgerFraud, fetchQledgerEntries, hexToBytes, qledgerAccumulate,
} from "@qorechain/rdk";
import { repoPath } from "@bront/scripts";
import { CHAIN, ROLLUP_ID } from "./bront1.js";
import { rest } from "./accounts.js";

const env = { chainId: CHAIN, rollupId: ROLLUP_ID };
const b0: any = await rest.getBatch(ROLLUP_ID, 0);
const b1: any = await rest.getBatch(ROLLUP_ID, 1);
// parent of batch 1 = state after batch 0, rebuilt from chain data (not from anyone's files)
const e0 = await fetchQledgerEntries(rest, { chainId: CHAIN, rollupId: ROLLUP_ID, from: 0, to: b0.inboxEnd, accFrom: EMPTY_INBOX_ACC });
const ledger0 = new QledgerLedger();
const { executeQledger } = await import("@qorechain/rdk");
executeQledger(env, ledger0 as any, e0);
const acc0 = qledgerAccumulate({ chainId: CHAIN, rollupId: ROLLUP_ID, from: 0, accFrom: EMPTY_INBOX_ACC, entries: e0 });
const e1 = await fetchQledgerEntries(rest, { chainId: CHAIN, rollupId: ROLLUP_ID, from: b1.inboxStart, to: b1.inboxEnd, accFrom: acc0 });
const { proof, honest } = buildQledgerFraudProof(env, ledger0, acc0, e1);
const claim = (stateRoot: string) => ({
  inboxStart: BigInt(b1.inboxStart), inboxEnd: BigInt(b1.inboxEnd), dataHash: hexToBytes(("0x" + String(b1.dataHash).replace(/^0x/, "")) as any),
  prevStateRoot: hexToBytes(("0x" + String(b1.prevStateRoot).replace(/^0x/, "")) as any), stateRoot: hexToBytes(("0x" + stateRoot.replace(/^0x/, "")) as any),
  withdrawalsRoot: hexToBytes(("0x" + String(b1.withdrawalsRoot || "").replace(/^0x/, "")) as any),
});
const real = String(b1.stateRoot).replace(/^0x/, "");
const wrong = real.slice(0, -1) + (real.endsWith("0") ? "1" : "0");
const out = {
  batch: 1, entries: e1.length, proofBytes: proof.length,
  chainRoot: real, honestRoot: bytesToHex(honest.stateRoot), honestMatchesChain: bytesToHex(honest.stateRoot).toLowerCase() === real.toLowerCase(),
  fraudOnRealRoot: checkQledgerFraud(env, claim(real), proof),
  fraudOnWrongRoot: checkQledgerFraud(env, claim(wrong), proof),
  note: "checkQledgerFraud decides a proof as the chain does: true = the published root is wrong (challenge succeeds)",
};
writeFileSync(repoPath("evidence/rollup-r5-fraud-proof.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
