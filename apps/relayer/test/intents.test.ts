// node:test unit tests for the relayer core (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { encodeErrorResult, type Abi } from "viem";
import { ABI } from "@bront/scripts";
import { ACTIONS, coerceArgs, decodeRevert, IntentError, submitIntent, takePublicForced, PUBLIC_FORCED_PER_HOUR } from "../src/intents.js";

test("allowlist covers exactly the BRONT actions plus the weak-control withdraw", () => {
  assert.deepEqual(Object.keys(ACTIONS).sort(), [
    "activateRelease", "approveRelease", "payService", "proposeRelease", "registerMachine",
    "requestChallenge", "revokeMachine", "revokeRelease", "setPolicy", "submitAttestation", "withdraw",
    // v3
    "recallRelease", "bindKemKey", "confirmDelivery", "reclaim", "machineWithdraw", "publishFix", "ackFix",
    // v4
    "payServiceWithPasskey", "payServiceWithOverride", "bindHardwareKey", "postIncident",
    "journalRevokeMachine", "journalRecallRelease", "journalPublishFix", "journalRevokeThenFail",
    // v5
    "dispute", "finalize", "resolveDispute", "setVelocity", "unfreeze",
  ].concat(["approve", "deposit"]).sort());
});

test("public callers may only submit a machine's own actions", async () => {
  const pub = { public: true };
  await assert.rejects(submitIntent({ action: "revokeMachine", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "withdraw", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "approve", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "recallRelease", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "publishFix", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "machineWithdraw", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "payServiceWithOverride", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "postIncident", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "resolveDispute", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "setVelocity", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
  await assert.rejects(submitIntent({ action: "unfreeze", args: [] }, pub), (e: unknown) => e instanceof IntentError && e.status === 403);
});

test("public forced submissions share a capped hourly budget", () => {
  let granted = 0;
  for (let i = 0; i < PUBLIC_FORCED_PER_HOUR + 5; i++) if (takePublicForced()) granted++;
  assert.equal(granted, PUBLIC_FORCED_PER_HOUR);
});

test("unknown actions are rejected with 400 before any network call", async () => {
  await assert.rejects(submitIntent({ action: "registerRoleKey", args: [] }), (e: unknown) => e instanceof IntentError && e.status === 400);
  await assert.rejects(submitIntent({ action: "transfer", args: [] }), (e: unknown) => e instanceof IntentError && e.status === 400);
});

test("args are coerced from JSON by ABI type", () => {
  const out = coerceArgs("proposeRelease", ["0x" + "11".repeat(32), "1003000", "0x" + "22".repeat(32)]);
  assert.equal(out[1], 1003000); // uint32 -> number
  const pay = coerceArgs("payService", [
    "0x" + "11".repeat(32), "0x" + "55".repeat(32), "0x" + "66".repeat(32), "1003000", "0x" + "44".repeat(32), "5000000", "7", "1800000000", "0xaa", "0xbb",
  ]);
  assert.equal(pay[3], 1003000); // uint32 version -> number
  assert.equal(pay[5], 5000000n); // uint256 amount -> bigint
  // aliased action: machineWithdraw -> MachineWallet.withdraw(bytes32,address,uint256,uint256,uint256,bytes,bytes,bytes,bytes)
  // (v6: machine + operator ML-DSA-87 signatures)
  const w = coerceArgs("machineWithdraw", ["0x" + "11".repeat(32), "0x" + "33".repeat(20), "10", "1", "2", "0xaa", "0xbb", "0xcc", "0xdd"]);
  assert.equal(w[2], 10n);
  // struct arguments (PayArgs + WebAuthnAuth) from an object keyed by component name
  const args = { machineId: "0x" + "11".repeat(32), providerId: "0x" + "22".repeat(32), category: "0x" + "33".repeat(32), version: "1003000",
    manifestHash: "0x" + "44".repeat(32), amount: "5", nonce: "7", deadline: "1800000000" };
  const auth = { r: "0x" + "55".repeat(32), s: "0x" + "66".repeat(32), challengeIndex: "23", typeIndex: "1", authenticatorData: "0x" + "77".repeat(37), clientDataJSON: "{}" };
  const pk = coerceArgs("payServiceWithPasskey", [args, "0xaa", "0xbb", auth]) as any[];
  assert.equal(pk[0].version, 1003000);
  assert.equal(pk[0].amount, 5n);
  assert.equal(pk[3].typeIndex, 1n);
});

test("wrong arg count or shape is a 400", () => {
  assert.throws(() => coerceArgs("approveRelease", ["1"]), (e: unknown) => e instanceof IntentError && e.status === 400);
  assert.throws(() => coerceArgs("proposeRelease", ["0x1234", "1", "0x" + "22".repeat(32)]), (e: unknown) => e instanceof IntentError && e.status === 400);
});

test("reverts from any BRONT contract decode to named errors", () => {
  const sigErr = encodeErrorResult({ abi: ABI.ReleaseRegistry as Abi, errorName: "InvalidPQSignature" });
  assert.equal(decodeRevert(sigErr)?.name, "InvalidPQSignature");
  const cap = encodeErrorResult({ abi: ABI.MachineWallet as Abi, errorName: "OverDailyCap", args: [30_000_000n, 25_000_000n, 50_000_000n] });
  const d = decodeRevert(cap);
  assert.equal(d?.name, "OverDailyCap");
  assert.deepEqual(d?.args, [30_000_000n, 25_000_000n, 50_000_000n]);
  assert.equal(decodeRevert("0x"), undefined);
});
