// Spike S1: ML-DSA-87 keygen, sign, verify locally with @qorechain/pqc.
// API source: node_modules/@qorechain/pqc/src/index.d.ts (v0.2.3)
//   mldsa87: SigScheme { keygen(seed?), sign(sk, msg, opts?), verify(pk, msg, sig) }
// Expected sizes: docs.qorechain.io/developer-guide/post-quantum-signing (pk 2592, sig 4627)
import { mldsa87, VERSION } from "@qorechain/pqc";

const kp = mldsa87.keygen();
const msg = new TextEncoder().encode("BRONT spike S1");
const sig = mldsa87.sign(kp.secretKey, msg);

const tampered = Uint8Array.from(msg);
tampered[0] ^= 0x01;

const out = {
  pqcVersion: VERSION,
  scheme: mldsa87.name,
  publicKeyBytes: kp.publicKey.length,
  secretKeyBytes: kp.secretKey.length,
  signatureBytes: sig.length,
  verifyGood: mldsa87.verify(kp.publicKey, msg, sig),
  verifyTamperedMsg: mldsa87.verify(kp.publicKey, tampered, sig),
  deterministic: Buffer.from(mldsa87.sign(kp.secretKey, msg)).equals(Buffer.from(sig)),
};
console.log(JSON.stringify(out, null, 2));
const pass =
  out.publicKeyBytes === 2592 && out.signatureBytes === 4627 && out.verifyGood && !out.verifyTamperedMsg;
console.log(pass ? "S1 PASS" : "S1 FAIL");
process.exit(pass ? 0 : 1);
