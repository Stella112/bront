// Robot-side bundle verification with REAL ML-DSA-87 keys (fresh, local; no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, toBytes, type Hex } from "viem";
import { encodeApproveRelease, keyHash, pubHex, randomKey, sign, type PQKey } from "@bront/pq";
import { verifyBundle, type Approval, type Bundle } from "../src/bundle.js";

const registry = "0x03a157d00ec744f0b3b71d288f907bac5431adc4" as const;
const maker = randomKey(), auditor = randomKey(), operator = randomKey(), stranger = randomKey();
const roleHashes = [keyHash(maker), keyHash(auditor), keyHash(operator)];
const base = {
  simulated: true as const, chainId: 9800, registry, releaseId: "7",
  deviceClass: keccak256(toBytes("robot-class/charging-v1")), version: 1_003_000, manifestHash: keccak256(toBytes("bundle v1.3")),
};

function approve(k: PQKey, role: number, b: Omit<Bundle, "approvals"> = base, presentAs: PQKey = k): Approval {
  const nonce = 1n, deadline = 1_900_000_000n;
  const msg = encodeApproveRelease({ chainId: 9800n, verifyingContract: registry }, {
    releaseId: BigInt(b.releaseId), deviceClass: b.deviceClass, version: b.version, manifestHash: b.manifestHash, role, nonce, deadline,
  });
  return { role, pubkey: pubHex(presentAs), nonce: "1", deadline: "1900000000", sig: sign(k, msg) };
}

test("valid 2-of-3 bundle passes", () => {
  const r = verifyBundle({ ...base, approvals: [approve(maker, 0), approve(auditor, 1)] }, roleHashes);
  assert.equal(r.ok, true);
  assert.deepEqual(r.validRoles, [0, 1]);
});

test("tampered manifest hash fails", () => {
  const approvals = [approve(maker, 0), approve(auditor, 1)];
  const r = verifyBundle({ ...base, manifestHash: keccak256(toBytes("evil")) as Hex, approvals }, roleHashes);
  assert.equal(r.ok, false);
  assert.match(r.reason!, /does not verify/);
});

test("same role twice counts once and fails", () => {
  const r = verifyBundle({ ...base, approvals: [approve(maker, 0), approve(maker, 0)] }, roleHashes);
  assert.equal(r.ok, false);
  assert.match(r.reason!, /2 distinct roles/);
});

test("signature by a non-role key fails", () => {
  // stranger signs but presents the maker's public key
  const r = verifyBundle({ ...base, approvals: [approve(stranger, 0, base, maker), approve(auditor, 1)] }, roleHashes);
  assert.equal(r.ok, false);
  // stranger presents its own key
  const r2 = verifyBundle({ ...base, approvals: [approve(stranger, 0), approve(auditor, 1)] }, roleHashes);
  assert.equal(r2.ok, false);
  assert.match(r2.reason!, /registered role key/);
});

test("approval for a different release id fails", () => {
  const other = approve(maker, 0, { ...base, releaseId: "8" });
  const r = verifyBundle({ ...base, approvals: [other, approve(auditor, 1)] }, roleHashes);
  assert.equal(r.ok, false);
});
