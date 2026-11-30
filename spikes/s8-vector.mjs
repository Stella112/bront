// Spike S8 (TS side): build the BRONT domain-separated message for one action and
// write a shared test vector that the Foundry test must reproduce byte for byte.
//
// Encoding (build prompt section 4):
//   abi.encode("BRONT", block.chainid, address(this), ACTION_TYPEHASH, ...params, nonce, deadline)
// viem encodeAbiParameters mirrors Solidity abi.encode (https://viem.sh/docs/abi/encodeAbiParameters).
//
// The ML-DSA key here is a PUBLIC TEST-VECTOR KEY from a fixed seed. Never use it for anything else.
import { writeFileSync, mkdirSync } from "node:fs";
import { encodeAbiParameters, keccak256, toHex, toBytes } from "viem";
import { mldsa87 } from "@qorechain/pqc"; // node_modules/@qorechain/pqc/src/index.d.ts

const vec = {
  description:
    "BRONT S8 shared encoding vector. TEST KEY ONLY (fixed public seed) - never use for real signing.",
  domain: "BRONT",
  chainId: 9800n,
  verifyingContract: "0x00000000000000000000000000000000B4040001",
  typeString: "ApproveRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)",
  releaseId: 1n,
  role: 2,
  nonce: 7n,
  deadline: 1800000000n,
};
const typehash = keccak256(toBytes(vec.typeString));

const message = encodeAbiParameters(
  [
    { type: "string" },
    { type: "uint256" },
    { type: "address" },
    { type: "bytes32" },
    { type: "uint256" },
    { type: "uint8" },
    { type: "uint256" },
    { type: "uint256" },
  ],
  [vec.domain, vec.chainId, vec.verifyingContract, typehash, vec.releaseId, vec.role, vec.nonce, vec.deadline],
);

const seed = new Uint8Array(32).fill(0x42); // fixed public test seed
const kp = mldsa87.keygen(seed);
const sig = mldsa87.sign(kp.secretKey, toBytes(message));
const tamperedMessage = toBytes(message);
tamperedMessage[tamperedMessage.length - 1] ^= 0x01;

const out = {
  description: vec.description,
  chainId: Number(vec.chainId),
  verifyingContract: vec.verifyingContract,
  typeString: vec.typeString,
  typehash,
  releaseId: Number(vec.releaseId),
  role: vec.role,
  nonce: Number(vec.nonce),
  deadline: Number(vec.deadline),
  message,
  messageHash: keccak256(message),
  pubkey: toHex(kp.publicKey),
  pubkeyHash: keccak256(kp.publicKey),
  signature: toHex(sig),
  tamperedMessage: toHex(tamperedMessage),
  localVerifyGood: mldsa87.verify(kp.publicKey, toBytes(message), sig),
  localVerifyTampered: mldsa87.verify(kp.publicKey, tamperedMessage, sig),
};
mkdirSync(new URL("../test-vectors/", import.meta.url), { recursive: true });
writeFileSync(new URL("../test-vectors/s8-encoding.json", import.meta.url), JSON.stringify(out, null, 2));
console.log({
  typehash,
  messageBytes: (message.length - 2) / 2,
  messageHash: out.messageHash,
  pubkeyHash: out.pubkeyHash,
  localVerifyGood: out.localVerifyGood,
  localVerifyTampered: out.localVerifyTampered,
});
