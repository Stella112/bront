// Live tests against QoreChain Diana: real BRONT transactions verify, and every tampered variant fails.
// Tx hashes from EVIDENCE.md / evidence/claims.json.
import { test } from "node:test";
import assert from "node:assert/strict";
import { decodeFunctionData, encodeFunctionData, type Hex } from "viem";
import { ABI } from "../src/abi.js";
import { verifyEvmTx } from "../src/evm.js";

const PAY = "0xaa4c3c4a213e8cdb98bd8768e338aa81102faf1073f920016b47d9340f0c7db7" as Hex;       // v6 payService (success)
const REGISTER = "0x4a9a2431c82072bf1cbf46a7cae7973617e6d1f412a82cd60d91c8db5605a11d" as Hex;  // registerMachine (2 signatures)
const RECEIPT = "0xa3be628a3f1b5c7bffb1a96024ddeaa4da10cc73ca50fb799fcfa29948036b50" as Hex;   // confirmDelivery (provider key)
const OVERSPEND = "0x29ecd58ed75782f1fa4325941243ad8ca28568fb63cb57229bfb66b97bc61ad4" as Hex; // reverted OverPerTxMax
const DRILL = "0x05ca4bc1834bd44fb083b29f47fd2d19b85116671a5e34651f5d6f027f469bcd" as Hex;     // Q-Day drill: WrongKeyHash
const MAKER_KEY = "0x4006a8f7487c21f510ee65fb19b4a38182cea9743a5d9a75788a0367a28bd990" as Hex;  // registerRoleKey(maker)

const W = ABI.MachineWallet as any;
const edit = (f: (args: any[]) => void) => (input: Hex): Hex => {
  const d = decodeFunctionData({ abi: W, data: input }) as any;
  const args = [...d.args];
  f(args);
  return encodeFunctionData({ abi: W, functionName: d.functionName, args });
};
const flip = (h: Hex, at = 100): Hex => (h.slice(0, at) + (h[at] === "0" ? "1" : "0") + h.slice(at + 1)) as Hex;
const sigCheck = (r: any) => r.checks.find((c: any) => c.label.includes("ML-DSA-87 signature"));
const keyCheck = (r: any) => r.checks.find((c: any) => c.label.includes("public key matches"));

test("a real payment verifies (key hash read from chain, ML-DSA-87 checked locally)", async () => {
  const r = await verifyEvmTx(PAY);
  assert.equal(r.fn, "payService");
  assert.equal(r.verified, true);
  assert.ok(sigCheck(r).ok && keyCheck(r).ok);
});

test("a real machine registration verifies both signatures and the stored key", async () => {
  const r = await verifyEvmTx(REGISTER);
  assert.equal(r.verified, true);
  assert.equal(r.signatures.length, 2);
});

test("a real provider receipt verifies against the provider's registered key", async () => {
  const r = await verifyEvmTx(RECEIPT);
  assert.equal(r.verified, true);
});

test("a real role-key registration verifies (proof of possession + stored key)", async () => {
  assert.equal((await verifyEvmTx(MAKER_KEY)).verified, true);
});

test("a refusal is re-derived from the chain: OverPerTxMax", async () => {
  const r = await verifyEvmTx(OVERSPEND);
  assert.equal(r.status, "reverted");
  assert.equal(r.revertReason, "OverPerTxMax");
  assert.equal(r.verified, true);
});

test("Q-Day drill refusal: attacker's keys sign validly but do not match the registered keys (WrongKeyHash)", async () => {
  const r = await verifyEvmTx(DRILL);
  assert.equal(r.revertReason, "WrongKeyHash");
  assert.ok(r.checks.filter((c) => c.label.includes("public key matches")).every((c) => !c.ok));
});

test("tamper: one flipped signature byte fails", async () => {
  const r = await verifyEvmTx(PAY, { tamper: edit((a) => { a[9] = flip(a[9]); }) });
  assert.equal(sigCheck(r).ok, false);
  assert.equal(r.verified, false);
});

test("tamper: a changed amount in the signed message fails", async () => {
  const r = await verifyEvmTx(PAY, { tamper: edit((a) => { a[5] = a[5] + 1n; }) });
  assert.equal(sigCheck(r).ok, false);
  assert.equal(r.verified, false);
});

test("tamper: a changed firmware version and manifest hash fail", async () => {
  const r1 = await verifyEvmTx(PAY, { tamper: edit((a) => { a[3] = a[3] + 1; }) });
  const r2 = await verifyEvmTx(PAY, { tamper: edit((a) => { a[4] = flip(a[4], 10); }) });
  assert.equal(r1.verified, false);
  assert.equal(r2.verified, false);
});

test("tamper: a swapped public key fails the key-hash check", async () => {
  const r = await verifyEvmTx(PAY, { tamper: edit((a) => { a[8] = flip(a[8], 50); }) });
  assert.equal(keyCheck(r).ok, false);
  assert.equal(r.verified, false);
});

test("tamper: a different contract address in the signing domain fails", async () => {
  const r = await verifyEvmTx(PAY, { domainContract: "0x0000000000000000000000000000000000000001" });
  assert.equal(sigCheck(r).ok, false);
  assert.equal(r.verified, false);
});

test("an unknown transaction hash is not verified", async () => {
  const r = await verifyEvmTx(("0x" + "ab".repeat(32)) as Hex);
  assert.equal(r.found, false);
  assert.equal(r.verified, false);
});
