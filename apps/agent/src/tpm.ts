// EMULATED TPM (description §12.3: "an emulated TPM may be shown, always labelled as emulated").
// The VPS has no TPM. Each agent talks to its own swtpm 0.7.3 instance (software TPM 2.0, Ubuntu 24.04 package
// `swtpm`, unit bront-swtpm@<agent>) through tpm2-tools 5.6 (`tpm2_*` CLIs, TCTI "swtpm:host=…,port=…").
// Spiked on the VPS 2 Dec: createek/createak (ECC P-256, ECDSA-SHA256) -> evictcontrol 0x81010002 ->
// pcrreset/pcrextend 16 -> tpm2_quote -> tpm2_checkquote OK.
// What it shows: PCR 16 = SHA-256(0^32 || manifestHash of the running build), quoted by the TPM's attestation key
// with the agent's latest ON-CHAIN attestation tx hash as the quote nonce. This is NOT a hardware root of trust:
// the TPM runs in software on the same VPS, and its keys have no manufacturer certificate. Labelled everywhere.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const TPM_LABEL = "EMULATED TPM (swtpm, software) — not hardware, no manufacturer certificate";
const PORT = process.env.TPM_PORT;
const DIR = process.env.TPM_WORK_DIR ?? "/var/lib/bront/tpm-work";
const AK_HANDLE = "0x81010002";

export interface TpmQuote { at: string; nonce: string; pcr16: string; quoteMsg: string; quoteSig: string; boundToTx: string }
export const tpmState: { available: boolean; label: string; akPem?: string; error?: string; last?: TpmQuote } = { available: false, label: TPM_LABEL };

const env = () => ({ ...process.env, TPM2TOOLS_TCTI: `swtpm:host=127.0.0.1,port=${PORT}` });
const run = (args: string[]) => execFileSync(args[0], args.slice(1), { env: env(), cwd: DIR, stdio: ["ignore", "pipe", "pipe"], timeout: 20_000 }).toString();

/** Create (once) the EK and a persistent attestation key; keep the AK public key as PEM. */
export function tpmInit() {
  if (!PORT) { tpmState.error = "TPM_PORT not set (no emulated TPM for this machine)"; return; }
  try {
    mkdirSync(DIR, { recursive: true });
    const pem = join(DIR, "ak.pem");
    if (!existsSync(pem)) {
      run(["tpm2_createek", "-c", "ek.ctx", "-G", "ecc", "-u", "ek.pub"]); run(["tpm2_flushcontext", "-t"]);
      run(["tpm2_createak", "-C", "ek.ctx", "-c", "ak.ctx", "-G", "ecc", "-g", "sha256", "-s", "ecdsa", "-u", "ak.pem", "-f", "pem", "-n", "ak.name"]);
      run(["tpm2_flushcontext", "-t"]); run(["tpm2_flushcontext", "-s"]);
      run(["tpm2_evictcontrol", "-c", "ak.ctx", AK_HANDLE]); run(["tpm2_flushcontext", "-t"]);
    }
    tpmState.akPem = readFileSync(pem, "utf8");
    tpmState.available = true;
    tpmState.error = undefined;
  } catch (e) {
    tpmState.available = false;
    tpmState.error = String((e as Error).message).split("\n")[0];
  }
}

/** Measure the running build into PCR 16 and quote it, bound to an on-chain attestation tx hash. */
export function tpmQuote(manifestHash: string, attestationTx: string) {
  if (!tpmState.available) return;
  try {
    const m = manifestHash.replace(/^0x/, "");
    const nonce = attestationTx.replace(/^0x/, "");
    run(["tpm2_pcrreset", "16"]);
    run(["tpm2_pcrextend", `16:sha256=${m}`]);
    run(["tpm2_quote", "-c", AK_HANDLE, "-l", "sha256:16", "-q", nonce, "-m", "quote.msg", "-s", "quote.sig", "-f", "plain", "-o", "pcrs.out", "-g", "sha256"]);
    const pcr = run(["tpm2_pcrread", "sha256:16"]).match(/0x([0-9A-Fa-f]{64})/)?.[1] ?? "";
    tpmState.last = {
      at: new Date().toISOString(), nonce: "0x" + nonce, pcr16: "0x" + pcr.toLowerCase(),
      quoteMsg: "0x" + readFileSync(join(DIR, "quote.msg")).toString("hex"),
      quoteSig: "0x" + readFileSync(join(DIR, "quote.sig")).toString("hex"),
      boundToTx: attestationTx,
    };
  } catch (e) {
    tpmState.error = String((e as Error).message).split("\n")[0];
  }
}
