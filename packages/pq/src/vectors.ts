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

const actions: { name: E.ActionName; domain: E.Domain; params: Record<string, unknown>; message: Hex }[] = [];
const add = <P extends Record<string, unknown>>(name: E.ActionName, domain: E.Domain, params: P, enc: (d: E.Domain, p: P) => Hex) =>
  actions.push({ name, domain, params, message: enc(domain, params) });

add("RegisterRoleKey", d(1), { role: 0, keyHash: keyHash(maker) }, E.encodeRegisterRoleKey);
add("ApproveRelease", d(1), { releaseId: 3n, deviceClass, version: E.versionToUint(1, 3), manifestHash: keccak256(toBytes("bundle v1.3")), role: 1, nonce: 5n, deadline }, E.encodeApproveRelease);
add("RevokeRelease", d(1), { releaseId: 3n, role: 2, nonce: 6n, deadline }, E.encodeRevokeRelease);
add("RegisterMachine", d(2), { machineId, deviceClass, machineKeyHash: keyHash(machine), nonce: 7n, deadline }, E.encodeRegisterMachine);
add("MachinePoP", d(2), { machineId, machineKeyHash: keyHash(machine) }, E.encodeMachinePoP);
add("RevokeMachine", d(2), { machineId, nonce: 8n, deadline }, E.encodeRevokeMachine);
const manifestHash = keccak256(toBytes("dist bundle of bront-agent v1.3.0"));
add("Attest", d(3), { machineId, version: E.versionToUint(1, 3), manifestHash, challenge: keccak256(toBytes("challenge-1")) }, E.encodeAttest);
add("SetPolicy", d(4), { machineId, dailyCap: 50_000_000n, payees: ["0x000000000000000000000000000000000000c4a6", "0x000000000000000000000000000000000000beef"] as Address[], nonce: 9n, deadline }, E.encodeSetPolicy);
add("PayService", d(4), { machineId, version: E.versionToUint(1, 3), manifestHash, payee: "0x000000000000000000000000000000000000c4a6" as Address, amount: 30_000_000n, nonce: 10n, deadline }, E.encodePayService);

const signer = (name: E.ActionName) => (["PayService", "Attest", "MachinePoP"].includes(name) ? machine : maker);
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
