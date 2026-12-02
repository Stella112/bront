// Passkey (WebAuthn P-256) checks: assertions built exactly as a browser + authenticator produce them (same layout as
// contracts/test/Passkey.t.sol), signed with a WebCrypto P-256 key; tampered ones must fail.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bytesToHex, keccak256, toBytes, type Hex } from "viem";
import { verifyWebAuthn, type WebAuthnAuth } from "../src/passkey.js";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const subtle = globalThis.crypto.subtle;
const b64url = (b: Uint8Array) => Buffer.from(b).toString("base64url");
const hex32 = (n: bigint) => ("0x" + n.toString(16).padStart(64, "0")) as Hex;

async function keypair() {
  const k = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
  const raw = new Uint8Array(await subtle.exportKey("raw", k.publicKey));
  return { k, qx: bytesToHex(raw.slice(1, 33)), qy: bytesToHex(raw.slice(33, 65)) };
}
async function assertion(priv: CryptoKey, challenge: Uint8Array, flags = 0x05, lowS = true): Promise<WebAuthnAuth> {
  const rpIdHash = new Uint8Array(32).fill(7);
  const ad = new Uint8Array([...rpIdHash, flags, 0, 0, 0, 1]);
  const clientDataJSON = `{"type":"webauthn.get","challenge":"${b64url(challenge)}","origin":"https://bront.38-49-209-149.sslip.io"}`;
  const cdHash = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(clientDataJSON)));
  const sig = new Uint8Array(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, priv, new Uint8Array([...ad, ...cdHash])));
  const r = BigInt(bytesToHex(sig.slice(0, 32)));
  let s = BigInt(bytesToHex(sig.slice(32)));
  if (lowS && s > N / 2n) s = N - s;
  if (!lowS && s <= N / 2n) s = N - s;
  return { r: hex32(r), s: hex32(s), typeIndex: 1, challengeIndex: 23, authenticatorData: bytesToHex(ad), clientDataJSON };
}
const allOk = (c: { ok: boolean }[]) => c.every((x) => x.ok);
const challenge = toBytes(keccak256(toBytes("payService message")));

test("a real passkey assertion over the payment digest verifies", async () => {
  const { k, qx, qy } = await keypair();
  const c = await verifyWebAuthn(challenge, await assertion(k.privateKey, challenge), qx, qy);
  assert.ok(allOk(c), JSON.stringify(c.filter((x) => !x.ok)));
});

test("tampered passkey assertions fail: wrong challenge, no user presence, flipped signature, high-s, other key, edited clientDataJSON", async () => {
  const { k, qx, qy } = await keypair();
  const other = await keypair();
  const good = await assertion(k.privateKey, challenge);
  const wrongChallenge = await verifyWebAuthn(toBytes(keccak256(toBytes("another payment"))), good, qx, qy);
  assert.ok(!allOk(wrongChallenge));
  const noUP = await verifyWebAuthn(challenge, await assertion(k.privateKey, challenge, 0x04), qx, qy);
  assert.ok(!allOk(noUP));
  assert.equal(noUP.find((x) => /user-presence/.test(x.label))!.ok, false);
  const flipped = await verifyWebAuthn(challenge, { ...good, r: hex32(BigInt(good.r) ^ 1n) }, qx, qy);
  assert.ok(!allOk(flipped));
  const highS = await verifyWebAuthn(challenge, await assertion(k.privateKey, challenge, 0x05, false), qx, qy);
  assert.equal(highS.find((x) => /canonical/.test(x.label))!.ok, false);
  const wrongKey = await verifyWebAuthn(challenge, good, other.qx, other.qy);
  assert.equal(wrongKey.find((x) => /P-256 signature/.test(x.label))!.ok, false);
  const edited = await verifyWebAuthn(challenge, { ...good, clientDataJSON: good.clientDataJSON.replace("bront.38", "evil.38") }, qx, qy);
  assert.equal(edited.find((x) => /P-256 signature/.test(x.label))!.ok, false);
});
