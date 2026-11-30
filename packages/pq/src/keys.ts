// ML-DSA-87 keys and signatures via @qorechain/pqc (node_modules/@qorechain/pqc/src/index.d.ts, v0.2.3):
//   mldsa87.keygen(seed?) -> { publicKey (2592 B), secretKey (4896 B) }
//   mldsa87.sign(secretKey, message) -> 4627 B, deterministic by default
//   mldsa87.verify(publicKey, message, signature) -> boolean (never throws)
import { mldsa87 } from "@qorechain/pqc";
import { keccak256, toHex, toBytes, type Hex } from "viem";

export interface PQKey {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

/** Deterministic key from a 32-byte seed. Seeds are secrets unless explicitly marked as public test seeds. */
export const keyFromSeed = (seed: Uint8Array): PQKey => {
  if (seed.length !== 32) throw new Error("ML-DSA-87 seed must be 32 bytes");
  return mldsa87.keygen(seed);
};

export const randomKey = (): PQKey => mldsa87.keygen();

/** keccak256(pubkey) — what the BRONT contracts store. */
export const keyHash = (k: PQKey | Uint8Array): Hex => keccak256(k instanceof Uint8Array ? k : k.publicKey);

export const pubHex = (k: PQKey): Hex => toHex(k.publicKey);

export const sign = (k: PQKey, message: Hex): Hex => toHex(mldsa87.sign(k.secretKey, toBytes(message)));

export const verify = (publicKey: Uint8Array | Hex, message: Hex, sig: Hex): boolean =>
  mldsa87.verify(typeof publicKey === "string" ? toBytes(publicKey) : publicKey, toBytes(message), toBytes(sig));
