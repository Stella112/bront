// Native-lane hybrid signatures and older contract versions, live against QoreChain Diana.
import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyNativeTx } from "../src/native.js";
import { verifyEvmTx } from "../src/evm.js";

// bront-1 batch 67 anchor (MsgSubmitBatch from the rollup operator account), 2 Dec 2026
const ANCHOR = "4D80E7DD2B90AAACA735C72DD3DD7C2ED43737927FEDDD2478A5211FA85DAE59";

test("a native hybrid transaction's ML-DSA-87 signature verifies against the signer's registered key", async () => {
  const v = await verifyNativeTx(ANCHOR);
  assert.equal(v.hybrid, true);
  assert.ok(v.verified, JSON.stringify(v.checks.filter((c) => !c.ok)));
});

test("tamper: changed transaction bytes fail the hybrid signature check", async () => {
  for (const at of [-200, -5000, 60]) {
    const v = await verifyNativeTx(ANCHOR, { tamper: (b) => { const c = b.slice(); c[at < 0 ? c.length + at : at] ^= 1; return c; } });
    assert.equal(v.verified, false, `byte ${at}`);
  }
});

test("an EVM transaction wrapped on the native lane is reported as classically signed, not verified", async () => {
  const v = await verifyNativeTx("C4F184D017CC43236EB522B43D47136E4033E630E1947CB6E6198CD84636420E");
  assert.equal(v.hybrid, false);
  assert.equal(v.verified, false);
  assert.match(v.note ?? "", /EVM transaction/);
});

test("an older contract version (MachineWallet v2) is decoded with its own ABI and its refusal reason re-derived", async () => {
  // evidence/claims.json: "machine pays without a fresh attestation" (expected: reverted), MachineWallet v2 0xa2fc5a07…
  const v = await verifyEvmTx("0x2b623cdc4d1849f83b3110a2fe8dff1aa63b836f459b31005e102c3c58ad0344");
  assert.equal(v.contract, "MachineWallet v2");
  assert.equal(v.fn, "payService");
  assert.equal(v.revertReason, "AttestationStale");
  assert.equal(v.verified, true);
});
