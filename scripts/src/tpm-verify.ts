// Verify a VPS machine's EMULATED TPM quote (description §12.3; labelled: swtpm is software, not hardware).
//   node scripts/dist/tpm-verify.js [agentN ...]     (default: 1 2; reads https://<origin>/agents/N/status)
// Checks, with no trust in the agent:
//  1. the quote signature verifies with the attestation key (ECDSA P-256 / SHA-256, node:crypto);
//  2. TPMS_ATTEST is a quote (magic 0xff544347, type 0x8018) whose extraData equals the nonce;
//  3. the quoted PCR digest equals SHA-256(PCR16) and PCR16 = SHA-256(0^32 || manifestHash) of the running build;
//  4. the nonce is a successful on-chain Attestation.submitAttestation tx for this machine and this manifest.
// TPMS_ATTEST layout: TPM 2.0 Library spec Part 2, §10.12.12 (TPMS_ATTEST) and §10.12.8 (TPMS_QUOTE_INFO).
import { createHash, createPublicKey, verify } from "node:crypto";
import { decodeFunctionData, type Hex } from "viem";
import { ABI, loadDeployment, publicClient } from "./lib/index.js";

const ORIGIN = process.env.BRONT_ORIGIN ?? "https://bront.38-49-209-149.sslip.io";
const sha256 = (b: Buffer) => createHash("sha256").update(b).digest();
const hx = (h: string) => Buffer.from(h.replace(/^0x/, ""), "hex");

function parseQuote(msg: Buffer) {
  let o = 0;
  const u16 = () => { const v = msg.readUInt16BE(o); o += 2; return v; };
  const u32 = () => { const v = msg.readUInt32BE(o); o += 4; return v; };
  const tpm2b = () => { const n = u16(); const b = msg.subarray(o, o + n); o += n; return b; };
  const magic = u32(); const type = u16();
  tpm2b(); // qualifiedSigner
  const extraData = tpm2b();
  o += 17; // clockInfo: clock u64, resetCount u32, restartCount u32, safe u8
  o += 8;  // firmwareVersion u64
  const count = u32();
  for (let i = 0; i < count; i++) { u16(); const sz = msg.readUInt8(o); o += 1 + sz; }
  const pcrDigest = tpm2b();
  return { magic, type, extraData, pcrDigest };
}

const dep = loadDeployment();
let fails = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`); if (!ok) fails++; };

for (const n of process.argv.slice(2).length ? process.argv.slice(2) : ["1", "2"]) {
  const st: any = await (await fetch(`${ORIGIN}/agents/${n}/status`)).json();
  const t = st.tpm;
  console.log(`\nagent-${n} ${st.machineId}\n  ${t?.label ?? "no TPM section"}`);
  if (!t?.available || !t.last) { check(`agent-${n} has an emulated TPM quote`, false, t?.error ?? ""); continue; }
  const msg = hx(t.last.quoteMsg);
  const sigOk = verify("sha256", msg, createPublicKey(t.akPem), hx(t.last.quoteSig));
  check("quote signature (AK, ECDSA P-256)", sigOk);
  const q = parseQuote(msg);
  check("TPMS_ATTEST is a quote", q.magic === 0xff544347 && q.type === 0x8018);
  check("quote nonce = on-chain attestation tx hash", q.extraData.equals(hx(t.last.nonce)) && t.last.nonce.toLowerCase() === t.last.boundToTx.toLowerCase());
  const pcr = hx(t.last.pcr16);
  check("quoted PCR digest = SHA-256(PCR16)", q.pcrDigest.equals(sha256(pcr)));
  const manifest = hx(st.running.manifestHash);
  check("PCR16 = SHA-256(0^32 || manifestHash of the running build)", pcr.equals(sha256(Buffer.concat([Buffer.alloc(32), manifest]))), st.running.manifestHash);
  const rc = await publicClient.getTransactionReceipt({ hash: t.last.nonce as Hex }).catch(() => null);
  const tx = rc ? await publicClient.getTransaction({ hash: t.last.nonce as Hex }) : null;
  let fnOk = false;
  if (tx && tx.to?.toLowerCase() === dep.contracts.Attestation.toLowerCase()) {
    const d = decodeFunctionData({ abi: ABI.Attestation, data: tx.input });
    fnOk = d.functionName === "submitAttestation" && String(d.args?.[0]).toLowerCase() === st.machineId.toLowerCase() && String(d.args?.[2]).toLowerCase() === st.running.manifestHash.toLowerCase();
  }
  check("nonce tx: successful submitAttestation by this machine for this build", rc?.status === "success" && fnOk, t.last.nonce);
}
console.log(fails ? `\n${fails} check(s) FAILED` : "\nall emulated-TPM checks PASS (emulated: software TPM, not a hardware root of trust)");
process.exit(fails ? 1 : 0);
