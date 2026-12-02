// Live tests against bront-1 on QoreChain Diana: the replay, a settlement receipt and a watchtower verdict verify,
// and tampered roots, receipts and verdicts fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { replayRollup, verifyReceipt, verifyVerdict, chainBatchRoot } from "../src/rollup.js";

const flipHex = (h: string) => (h[0] === "0" ? "1" : "0") + h.slice(1);

test("replaying the first batches in-process reproduces the chain's state and withdrawals roots", async () => {
  const r = await replayRollup({ maxBatches: 4 });
  assert.equal(r.batches.length, 4);
  assert.ok(r.batches.every((b) => b.stateRootOk && b.withdrawalsOk && b.accumulatorOk));
  assert.ok(r.checks.every((c) => c.ok));
});

test("tamper: a changed state root is detected", async () => {
  const r = await replayRollup({ maxBatches: 2, tamperBatch: (b) => (b.batchIndex === 1 ? { ...b, stateRoot: flipHex(String(b.stateRoot)) } : b) });
  assert.equal(r.batches[1].stateRootOk, false);
  assert.ok(r.checks.some((c) => !c.ok));
});

test("tamper: a changed withdrawals root is detected", async () => {
  const r = await replayRollup({ maxBatches: 2, tamperBatch: (b) => (b.batchIndex === 1 ? { ...b, withdrawalsRoot: "ab".repeat(32) } : b) });
  assert.equal(r.batches[1].withdrawalsOk, false);
});

test("a settlement receipt verifies against live chain state", async () => {
  const r = await verifyReceipt(1);
  assert.equal(r.result.valid, true);
});

test("tamper: a receipt with a changed state root or signature is not valid", async () => {
  const a = await verifyReceipt(1, { tamper: (x) => ({ ...x, stateRoot: flipHex(x.stateRoot) }) });
  const b = await verifyReceipt(1, { tamper: (x) => ({ ...x, pqcSignature: flipHex(x.pqcSignature) }) });
  assert.equal(a.result.valid, false);
  assert.equal(b.result.valid, false);
});

const watch = async () => (await fetch("https://bront.38-49-209-149.sslip.io/api/control/rollup/watch")).json() as Promise<any>;

test("a watchtower verdict verifies (pinned key, ML-DSA-87 signature, root equals the chain's)", async () => {
  const w = await watch();
  const v = w.verdicts[0];
  const checks = await verifyVerdict(v, w.verdictKey, { chainStateRoot: await chainBatchRoot(v.batchIndex) });
  assert.ok(checks.every((c) => c.ok));
});

test("tamper: a changed verdict, a changed root, or a different key fails", async () => {
  const w = await watch();
  const v = w.verdicts[0];
  const c1 = await verifyVerdict({ ...v, violations: v.violations + 1 }, w.verdictKey);
  const c2 = await verifyVerdict({ ...v, stateRoot: flipHex(v.stateRoot) }, w.verdictKey, { chainStateRoot: await chainBatchRoot(v.batchIndex) });
  const otherKey = ("0x" + flipHex(w.verdictKey.slice(2))) as `0x${string}`;
  const c3 = await verifyVerdict(v, otherKey);
  assert.ok(c1.some((c) => !c.ok));
  assert.ok(c2.filter((c) => c.level !== "reported").every((c) => c.label.includes("pinned") || !c.ok));
  assert.ok(c3.some((c) => c.label.includes("pinned") && !c.ok));
});
