// Writes test-vectors/actions.json: one message per BRONT action with a REAL ML-DSA-87 signature.
// Keys come from PUBLIC TEST SEEDS (fixed bytes below) — never use them outside tests.
// contracts/test/EncodingParity.t.sol re-encodes each action in Solidity and compares bytes.
import { writeFileSync, mkdirSync } from "node:fs";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import * as E from "./encode.js";
import { keyFromSeed, keyHash, pubHex, sign, verify } from "./keys.js";

const seed = (b: number) => new Uint8Array(32).fill(b);
const maker = keyFromSeed(seed(0x11));
const machine = keyFromSeed(seed(0x22));

const d = (n: number): E.Domain => ({
  chainId: 9800n,
  verifyingContract: `0x00000000000000000000000000000000b4040${n.toString().padStart(3, "0")}` as Address,
});
const machineId = keccak256(toBytes("robot-1"));
const deviceClass = keccak256(toBytes("robot-class/charging-v1"));
const deadline = 1_800_003_600n;
const providerId = keccak256(toBytes("provider-1"));

const actions: { name: E.ActionName; domain: E.Domain; params: Record<string, unknown>; message: Hex }[] = [];
const add = <P extends Record<string, unknown>>(name: E.ActionName, domain: E.Domain, params: P, enc: (d: E.Domain, p: P) => Hex) =>
  actions.push({ name, domain, params, message: enc(domain, params) });

add("RegisterRoleKey", d(1), { role: 0, keyHash: keyHash(maker) }, E.encodeRegisterRoleKey);
add("ApproveRelease", d(1), { releaseId: 3n, deviceClass, version: E.versionToUint(1, 3), manifestHash: keccak256(toBytes("bundle v1.3")), role: 1, nonce: 5n, deadline }, E.encodeApproveRelease);
add("RevokeRelease", d(1), { releaseId: 3n, role: 2, nonce: 6n, deadline }, E.encodeRevokeRelease);
add("RegisterMachine", d(2), { machineId, deviceClass, machineKeyHash: keyHash(machine), kind: E.KIND.PROVIDER, serviceCategory: E.category("COMPUTE"), nonce: 7n, deadline }, E.encodeRegisterMachine);
add("MachinePoP", d(2), { machineId, machineKeyHash: keyHash(machine) }, E.encodeMachinePoP);
add("RevokeMachine", d(2), { machineId, nonce: 8n, deadline }, E.encodeRevokeMachine);
const manifestHash = keccak256(toBytes("dist bundle of bront-agent v1.3.0"));
add("Attest", d(3), { machineId, version: E.versionToUint(1, 3), manifestHash, challenge: keccak256(toBytes("challenge-1")) }, E.encodeAttest);
add("SetPolicy", d(4), { machineId, categories: [E.category("COMPUTE"), E.category("CHARGING")], dailyCaps: [30_000_000n, 20_000_000n], perTxMax: [10_000_000n, 20_000_000n], providers: [keccak256(toBytes("provider-1"))], nonce: 9n, deadline }, E.encodeSetPolicy);
add("PayService", d(4), { machineId, providerId, category: E.category("COMPUTE"), version: E.versionToUint(1, 3), manifestHash, amount: 30_000_000n, nonce: 10n, deadline }, E.encodePayService);

const paymentId = E.paymentIdOf(machineId, providerId, 10n);
const envelopeHash = keccak256(toBytes("envelope"));
add("RecallRelease", d(1), { releaseId: 3n, reasonHash: keccak256(toBytes("advisory BD-2026-01")), severity: 2, role: 0, nonce: 11n, deadline }, E.encodeRecallRelease);
add("BindKemKey", d(2), { machineId, kemKeyHash: keccak256(toBytes("ml-kem-1024 public key")), nonce: 12n, deadline }, E.encodeBindKemKey);
add("ConfirmDelivery", d(4), { paymentId, units: 1n, resultHash: keccak256(toBytes("sha256 result")), nonce: 13n, deadline }, E.encodeConfirmDelivery);
add("Reclaim", d(4), { paymentId, nonce: 14n, deadline }, E.encodeReclaim);
add("PublishFix", d(5), { recalledReleaseId: 3n, fixedReleaseId: 4n, envelopeHash, recipientsHash: keccak256(toBytes("recipients")), recipientCount: 3, vaultUri: "https://bront.example/vault/fix-1", role: 1, nonce: 15n, deadline }, E.encodePublishFix);
add("AckFix", d(5), { machineId, fixId: E.fixIdOf(3n, 4n, envelopeHash), installedManifestHash: keccak256(toBytes("dist bundle of bront-agent v1.4.0")), nonce: 16n, deadline }, E.encodeAckFix);
add("Withdraw", d(4), { machineId: providerId, to: "0x000000000000000000000000000000000000c4a6" as Address, amount: 30_000_000n, nonce: 17n, deadline }, E.encodeWithdraw);
add("Override", d(4), { machineId, paymentHash: keccak256(E.encodePayService(d(4), { machineId, providerId, category: E.category("COMPUTE"), version: E.versionToUint(1, 3), manifestHash, amount: 30_000_000n, nonce: 10n, deadline })), expiresAt: 1_800_000_600n }, E.encodeOverride);
add("BindHardwareKey", d(6), { machineId, qx: keccak256(toBytes("p256 x")), qy: keccak256(toBytes("p256 y")), nonce: 18n, deadline }, E.encodeBindHardwareKey);
add("RegisterInsurer", d(7), { insurerKeyHash: keyHash(maker), insurerKemKeyHash: keccak256(toBytes("insurer kem key")) }, E.encodeRegisterInsurer);
add("PostIncident", d(7), { machineId, kind: E.INCIDENT_KIND.REFUSED_PAYMENT, envelopeHash: keccak256(toBytes("sealed report")), refTxHash: keccak256(toBytes("refused tx")), uri: "https://bront.example/vault/incident-1.qseal", nonce: 19n, deadline }, E.encodePostIncident);
// v5 (indexes 20-23)
add("Dispute", d(4), { paymentId, reasonHash: keccak256(toBytes("expected sha256")), nonce: 20n, deadline }, E.encodeDispute);
add("ResolveDispute", d(4), { paymentId, payProvider: false, nonce: 21n, deadline }, E.encodeResolveDispute);
add("SetVelocity", d(4), { machineId, maxPaymentsPerHour: 6, nonce: 22n, deadline }, E.encodeSetVelocity);
add("Unfreeze", d(4), { machineId, nonce: 23n, deadline }, E.encodeUnfreeze);

const MACHINE_SIGNED: string[] = ["PayService", "Attest", "MachinePoP", "BindKemKey", "ConfirmDelivery", "Reclaim", "AckFix", "Withdraw", "BindHardwareKey", "Dispute"];
const signer = (name: E.ActionName) => (MACHINE_SIGNED.includes(name) ? machine : maker);
const out = {
  description: "BRONT action encoding vectors. PUBLIC TEST SEEDS (0x11.., 0x22..) — never use these keys for anything real.",
  makerPubkey: pubHex(maker),
  machinePubkey: pubHex(machine),
  actions: actions.map((a) => {
    const k = signer(a.name);
    const sig = sign(k, a.message);
    if (!verify(k.publicKey, a.message, sig)) throw new Error("local verify failed: " + a.name);
    return {
      name: a.name,
      typehash: E.typehash(a.name),
      chainId: Number(a.domain.chainId),
      verifyingContract: a.domain.verifyingContract,
      params: JSON.parse(JSON.stringify(a.params, (_k, v) => (typeof v === "bigint" ? v.toString() : v))),
      message: a.message,
      messageHash: keccak256(a.message),
      signer: k === machine ? "machine" : "maker",
      signature: sig,
    };
  }),
};
mkdirSync(new URL("../../../test-vectors/", import.meta.url), { recursive: true });
writeFileSync(new URL("../../../test-vectors/actions.json", import.meta.url), JSON.stringify(out, null, 2));
console.log(`wrote ${out.actions.length} action vectors; all signatures verified locally with ML-DSA-87`);
