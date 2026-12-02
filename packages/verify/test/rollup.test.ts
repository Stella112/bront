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
  // every check passes except the payment-rules line, which must flag exactly one payment: batch 0 holds the R3 spike
  // transfer (BUILD_LOG, 1 Dec), posted before BIND records existed, so it is correctly reported NOT_BOUND
  const failing = r.checks.filter((c) => !c.ok);
  assert.equal(failing.length, 1);
  assert.match(failing[0].label, /payment rules/);
  assert.equal(failing[0].detail, "batch 0: NOT_BOUND");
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

test("a watchtower verdict verifies (key read from FleetRegistry, ML-DSA-87 signature, root equals the chain's)", async () => {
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
  assert.equal(c2.find((c) => c.label.includes("root QoreChain recorded"))!.ok, false);
  assert.equal(c3.find((c) => c.label.includes("server reports is the key registered on-chain"))!.ok, false);
});

test("the watchtower key comes from the chain: registered under the maker credential, class bront-watchtower, not revoked", async () => {
  const { watchtowerKey, WATCHTOWER_KEY_HASH } = await import("../src/rollup.js");
  const { keccak256 } = await import("viem");
  const k = await watchtowerKey();
  assert.ok(k.checks.every((c) => c.ok), JSON.stringify(k.checks));
  assert.equal(keccak256(k.pubkey!).toLowerCase(), WATCHTOWER_KEY_HASH);
});

test("payment rules re-applied to the latest batches' executed payments with historical state all pass", async () => {
  const r = await replayRollup({ rulesLast: 3 });
  const pays = r.batches.flatMap((b) => b.pays);
  assert.ok(pays.length > 0, "expected executed payments in the latest 3 batches");
  assert.ok(pays.every((p) => p.code === 0), JSON.stringify(pays.filter((p) => p.code !== 0).map((p) => p.reason)));
  assert.ok(r.checks.find((c) => c.label.startsWith("Re-applied BRONT's payment rules"))!.ok);
});
