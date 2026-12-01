// node:test — sealed fix channel checks on the machine side (change order 9.3). No network.
// Uses real QoreSeal ML-KEM-1024 envelopes and real ML-DSA-87 signatures (PUBLIC TEST SEEDS only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { seal, sealKeysFromSeed } from "@qorechain/qoreseal";
import { encodeFixEnvelope, FIX_SEAL, keyFromSeed, keyHash, pubHex, sign } from "@bront/pq";
import { FixRefused, hashDir, unpackAndCheck, verifyAndOpen } from "../src/fix.js";

const seed = (b: number) => new Uint8Array(32).fill(b);
const maker = keyFromSeed(seed(0x11));
const attacker = keyFromSeed(seed(0x66));
const machineKem = sealKeysFromSeed(seed(0x31));
const outsiderKem = sealKeysFromSeed(seed(0x32));
const FIX_CHANNEL = "0x00000000000000000000000000000000000f1c55" as Address;

// a real bundle: tar.gz of dist/ + package.json
const work = mkdtempSync(join(tmpdir(), "bront-fix-"));
mkdirSync(join(work, "src", "dist", "src"), { recursive: true });
writeFileSync(join(work, "src", "dist", "src", "agent.js"), "console.log('bront node 9.9.9')\n");
writeFileSync(join(work, "src", "package.json"), JSON.stringify({ version: "9.9.9" }));
execFileSync("tar", ["-czf", "bundle.tgz", "-C", "src", "dist", "package.json"], { cwd: work });
const bundle = new Uint8Array(readFileSync(join(work, "bundle.tgz")));
const manifest = hashDir(join(work, "src", "dist"));

const envelope = seal({ ...FIX_SEAL, mode: "mlkem", recipients: [{ mlkemPublicKey: machineKem.mlkemPublicKey }], plaintext: bundle });
const envelopeHash = keccak256(envelope);
const fixedReleaseId = 7n;
const sigOf = (k = maker, h: Hex = envelopeHash) => ({
  makerPubkey: pubHex(k),
  signature: sign(k, encodeFixEnvelope({ chainId: 9800n, verifyingContract: FIX_CHANNEL }, { envelopeHash: h, fixedReleaseId, fixedManifestHash: manifest })),
});
const args = (over: Partial<Parameters<typeof verifyAndOpen>[0]> = {}) => ({
  envelope, envelopeHash, fixedReleaseId, fixedManifest: manifest, fixChannel: FIX_CHANNEL, makerKeyHash: keyHash(maker), sig: sigOf(), keys: machineKem, ...over,
});

test("a recipient machine opens the sealed fix", () => {
  assert.deepEqual(Buffer.from(verifyAndOpen(args())), Buffer.from(bundle));
});

test("a non-recipient key (e.g. a revoked machine left out of the list) cannot open it", () => {
  assert.throws(() => verifyAndOpen(args({ keys: outsiderKem })), (e: unknown) => e instanceof FixRefused && /NOT_A_RECIPIENT/.test((e as Error).message));
});

test("a tampered envelope fails the on-chain hash and the maker signature check", () => {
  const t = Uint8Array.from(envelope);
  t[t.length - 3] ^= 1;
  // hash recorded on-chain no longer matches
  assert.throws(() => verifyAndOpen(args({ envelope: t })), (e: unknown) => e instanceof FixRefused && /hash does not match/.test((e as Error).message));
  // even if an attacker also swaps the hash, the maker's ML-DSA-87 signature does not cover it
  assert.throws(() => verifyAndOpen(args({ envelope: t, envelopeHash: keccak256(t) })), (e: unknown) => e instanceof FixRefused && /signature/.test((e as Error).message));
});

test("an envelope signed by a key that is not the registered maker is refused", () => {
  assert.throws(() => verifyAndOpen(args({ sig: sigOf(attacker) })), (e: unknown) => e instanceof FixRefused && /not the registered maker/.test((e as Error).message));
  // attacker presents the maker's public key with its own signature
  assert.throws(() => verifyAndOpen(args({ sig: { makerPubkey: pubHex(maker), signature: sigOf(attacker).signature } })), (e: unknown) => e instanceof FixRefused && /does not verify/.test((e as Error).message));
});

test("a bundle whose manifest differs from the approved release is refused BEFORE install", () => {
  const dir = join(work, "releases", "9.9.9");
  mkdirSync(join(work, "releases"), { recursive: true });
  assert.equal(unpackAndCheck(bundle, dir, manifest), manifest);
  const wrong = keccak256(toBytes("some other approved build"));
  assert.throws(() => unpackAndCheck(bundle, dir, wrong), (e: unknown) => e instanceof FixRefused && /NOT installed/.test((e as Error).message));
});
