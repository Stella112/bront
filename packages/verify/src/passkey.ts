// WebAuthn (passkey, P-256) assertion check in the browser, mirroring OpenZeppelin Contracts 5.6 WebAuthn.verify
// (contracts/lib/openzeppelin-contracts/utils/cryptography/WebAuthn.sol), which MachineWallet.payServiceWithPasskey calls
// with requireUV = false:
//   authenticatorData longer than 36 bytes; "type":"webauthn.get" at typeIndex; "challenge":"<base64url(challenge)>" at
//   challengeIndex; user-presence flag set; backup flags consistent (BE set, or BS clear); P-256 signature with
//   0 < r < N and 0 < s <= N/2 (P256._isProperSignature) over sha256(authenticatorData ‖ sha256(clientDataJSON)).
// The ECDSA check uses the platform's WebCrypto (crypto.subtle, ECDSA P-256 + SHA-256), present in browsers and Node.
import { bytesToHex, hexToBytes, type Hex } from "viem";
import type { Check } from "./types.js";

const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const HALF_N = 0x7fffffff800000007fffffffffffffffde737d56d38bcf4279dce5617e3192a8n;

export interface WebAuthnAuth { r: Hex; s: Hex; challengeIndex: bigint | number; typeIndex: bigint | number; authenticatorData: Hex; clientDataJSON: string }

const b64url = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const subtle = () => (globalThis.crypto as Crypto).subtle;
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const be32 = (h: Hex) => hexToBytes(h, { size: 32 });

/** All OZ WebAuthn.verify conditions, each as its own check (level crypto: computed in this browser). */
export async function verifyWebAuthn(challenge: Uint8Array, auth: WebAuthnAuth, qx: Hex, qy: Hex): Promise<Check[]> {
  const ad = hexToBytes(auth.authenticatorData);
  const cd = new TextEncoder().encode(auth.clientDataJSON);
  const ti = Number(auth.typeIndex), ci = Number(auth.challengeIndex);
  const flags = ad.length > 32 ? ad[32] : 0;
  const expType = '"type":"webauthn.get"';
  const expChal = `"challenge":"${b64url(challenge)}"`;
  const r = BigInt(auth.r), s = BigInt(auth.s);
  let sigOk = false, detail = "";
  try {
    const key = await subtle().importKey("raw", cat(new Uint8Array([4]), be32(qx), be32(qy)), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const signed = cat(ad, new Uint8Array(await subtle().digest("SHA-256", cd)));
    sigOk = await subtle().verify({ name: "ECDSA", hash: "SHA-256" }, key, cat(be32(auth.r), be32(auth.s)), signed);
    detail = `signed bytes: authenticatorData (${ad.length} B) ‖ sha256(clientDataJSON); key (${qx.slice(0, 10)}…, ${qy.slice(0, 10)}…)`;
  } catch (e) { detail = (e as Error).message; }
  return [
    { label: "Passkey: authenticator data is long enough (rpIdHash, flags, counter)", level: "crypto", ok: ad.length > 36 },
    { label: 'Passkey: clientDataJSON has "type":"webauthn.get" where the contract looks', level: "crypto", ok: auth.clientDataJSON.slice(ti, ti + expType.length) === expType },
    { label: "Passkey: the WebAuthn challenge is keccak256 of the same payment message the ML-DSA-87 signature covers", level: "crypto", ok: auth.clientDataJSON.slice(ci, ci + expChal.length) === expChal, detail: bytesToHex(challenge) },
    { label: "Passkey: user-presence flag set (someone touched the device)", level: "crypto", ok: (flags & 0x01) === 0x01 },
    { label: "Passkey: backup flags consistent", level: "crypto", ok: (flags & 0x08) === 0x08 || (flags & 0x10) === 0 },
    { label: "Passkey: signature is canonical (0 < r < N, 0 < s ≤ N/2)", level: "crypto", ok: r > 0n && r < N && s > 0n && s <= HALF_N },
    { label: "Passkey: P-256 signature verified in this browser (WebCrypto) with the hardware key bound on-chain", level: "crypto", ok: sigOk, detail },
  ];
}
