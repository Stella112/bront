// Native-lane (Cosmos) transactions: re-verify the hybrid post-quantum signature in the browser.
// QoreChain hybrid txs carry a /qorechain.pqc.v1.PQCHybridSignature in TxBody.extension_options. Per @qorechain/sdk 0.14.0
// (dist/index.js: buildHybridTxFromSnapshot, hybridSignBytesV1/V2, pqcVerify), the ML-DSA-87 signature covers
//   v2: "qorechain-pqc-hybrid-v2" ‖ be64(len chainId) ‖ chainId ‖ be32(len b0) ‖ b0 ‖ be32(len authInfo) ‖ authInfo
//   v1: be32(len b0) ‖ b0 ‖ be32(len authInfo) ‖ authInfo
// where b0 is the TxBody WITHOUT the extension (the SDK encodes the body first, then appends the extension), and authInfo
// is the tx's AuthInfo bytes. The raw tx comes from CometBFT RPC (/tx), the signer's registered ML-DSA-87 key from
// x/pqc REST (/qorechain/pqc/v1/account/{address}). Same ML-DSA-87 implementation as the SDK (@qorechain/pqc mldsa87).
import { hexToBech32 } from "@qorechain/rdk";
import { bytesToHex, ripemd160, sha256, type Hex } from "viem";
import { verify as mldsaVerify } from "@bront/pq"; // @qorechain/pqc mldsa87.verify, the same implementation as the SDK
import { DIANA, type Check } from "./types.js";

export const COMET_RPC = "https://rpc-testnet.qore.host"; // CORS *, checked 2 Dec 2026
const HYBRID_TYPE = "/qorechain.pqc.v1.PQCHybridSignature";

// ---- minimal protobuf reader (top-level fields with their raw byte ranges)
interface Field { no: number; wire: number; start: number; end: number; value: Uint8Array | bigint }
function varint(b: Uint8Array, i: number): [bigint, number] {
  let x = 0n, shift = 0n;
  for (;;) { const c = b[i++]; if (c === undefined) throw new Error("truncated protobuf"); x |= BigInt(c & 0x7f) << shift; if (!(c & 0x80)) return [x, i]; shift += 7n; }
}
function fields(b: Uint8Array): Field[] {
  const out: Field[] = [];
  let i = 0;
  while (i < b.length) {
    const start = i;
    const [tag, j] = varint(b, i); i = j;
    const no = Number(tag >> 3n), wire = Number(tag & 7n);
    if (wire === 0) { const [v, k] = varint(b, i); i = k; out.push({ no, wire, start, end: i, value: v }); }
    else if (wire === 2) { const [len, k] = varint(b, i); const s = k, e = k + Number(len); if (e > b.length) throw new Error("truncated protobuf"); i = e; out.push({ no, wire, start, end: i, value: b.slice(s, e) }); }
    else if (wire === 1) { i += 8; out.push({ no, wire, start, end: i, value: b.slice(i - 8, i) }); }
    else if (wire === 5) { i += 4; out.push({ no, wire, start, end: i, value: b.slice(i - 4, i) }); }
    else throw new Error(`unsupported wire type ${wire}`);
  }
  return out;
}
const bytesOf = (fs: Field[], no: number) => fs.filter((f) => f.no === no && f.value instanceof Uint8Array).map((f) => f.value as Uint8Array);
const txt = (b?: Uint8Array) => (b ? new TextDecoder().decode(b) : "");
const cat = (...a: Uint8Array[]) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const be32 = (n: number) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
const be64 = (n: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(n)); return b; };
const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export function hybridSignBytes(version: "v1" | "v2", chainId: string, b0: Uint8Array, authInfo: Uint8Array): Uint8Array {
  const core = cat(be32(b0.length), b0, be32(authInfo.length), authInfo);
  if (version === "v1") return core;
  const cid = new TextEncoder().encode(chainId);
  return cat(new TextEncoder().encode("qorechain-pqc-hybrid-v2"), be64(cid.length), cid, core);
}

export interface NativeVerification { hash: string; found: boolean; height?: number; code?: number; signer?: string; hybrid: boolean; signBytes?: "v1" | "v2"; checks: Check[]; verified: boolean; note?: string }

/** Re-verify a native QoreChain transaction's hybrid ML-DSA-87 signature. `tamper` is a test hook on the raw tx bytes. */
export async function verifyNativeTx(cosmosHash: string, opts: { tamper?: (raw: Uint8Array) => Uint8Array; rpc?: string; rest?: string } = {}): Promise<NativeVerification> {
  const H = cosmosHash.replace(/^0x/i, "").toUpperCase();
  const out: NativeVerification = { hash: H, found: false, hybrid: false, checks: [], verified: false };
  const res = await fetch(`${opts.rpc ?? COMET_RPC}/tx?hash=0x${H}`).then((r) => r.json()).catch(() => null) as any;
  const r = res?.result;
  if (!r?.tx) { out.checks.push({ label: "Transaction found on QoreChain (CometBFT RPC)", level: "chain", ok: false }); return out; }
  out.found = true; out.height = Number(r.height); out.code = Number(r.tx_result?.code ?? 0);
  out.checks.push({ label: `Included in block ${out.height}${out.code === 0 ? "" : ` (failed with code ${out.code})`}`, level: "chain", ok: true, detail: `${opts.rpc ?? COMET_RPC}/tx` });
  let raw: Uint8Array = b64(r.tx);
  out.checks.push({ label: "Raw transaction bytes hash to the transaction hash", level: "crypto", ok: bytesToHex(sha256(raw, "bytes")).slice(2).toUpperCase() === H });
  if (opts.tamper) raw = opts.tamper(raw);
  try {
    const txf = fields(raw);
    const [body, authInfo] = [bytesOf(txf, 1)[0], bytesOf(txf, 2)[0]];
    if (!body || !authInfo) { out.checks.push({ label: "Transaction decodes (TxRaw)", level: "crypto", ok: false }); return out; }
    const bf = fields(body);
    const ext = bytesOf(bf, 1023).map((a) => { const af = fields(a); return { type: txt(bytesOf(af, 1)[0]), value: bytesOf(af, 2)[0] ?? new Uint8Array() }; }).find((e) => e.type === HYBRID_TYPE);
    const msgTypes = bytesOf(bf, 1).map((a) => txt(bytesOf(fields(a), 1)[0]));
    if (!ext) {
      out.note = msgTypes.some((t) => /MsgEthereumTx/.test(t))
        ? "An EVM transaction: it is signed with the sender's classical EVM key. BRONT's post-quantum signatures are inside its calldata; verify it by its EVM hash."
        : "No hybrid post-quantum signature in this transaction (classical secp256k1 only).";
      out.checks.push({ label: "Carries a hybrid ML-DSA-87 signature (PQCHybridSignature extension)", level: "crypto", ok: false, informational: true, detail: msgTypes.join(", ") });
      return out;
    }
    out.hybrid = true;
    const hf = fields(ext.value);
    const alg = Number((hf.find((f) => f.no === 1)?.value as bigint) ?? 0n);
    const sig = bytesOf(hf, 2)[0] ?? new Uint8Array();
    const inlinePk = bytesOf(hf, 3)[0];
    out.checks.push({ label: `Hybrid signature extension: algorithm ${alg === 1 ? "ML-DSA-87 (Dilithium5)" : alg}, ${sig.length}-byte signature`, level: "crypto", ok: alg === 1 && sig.length === 4627 });
    // b0: the body without its extension, byte for byte (the SDK signs it before appending the extension)
    const b0 = cat(...bf.filter((f) => f.no !== 1023).map((f) => body.slice(f.start, f.end)));
    // signer: the secp256k1 key in AuthInfo.signer_infos[0].public_key -> bech32 qor address
    const si = bytesOf(fields(authInfo), 1)[0];
    const pkAny = si ? bytesOf(fields(si), 1)[0] : undefined;
    const secp = pkAny ? bytesOf(fields(bytesOf(fields(pkAny), 2)[0] ?? new Uint8Array()), 1)[0] : undefined;
    if (!secp) { out.checks.push({ label: "Signer's secp256k1 key found in AuthInfo", level: "crypto", ok: false }); return out; }
    const addr = hexToBech32(bytesToHex(ripemd160(sha256(secp, "bytes"), "bytes")).slice(2), "qor");
    out.signer = addr;
    const acct = await fetch(`${opts.rest ?? DIANA.rest}/qorechain/pqc/v1/account/${addr}`).then((x) => x.json()).catch(() => null) as any;
    const regPk = acct?.found && acct.account?.public_key ? b64(acct.account.public_key) : undefined;
    out.checks.push({ label: `Signer ${addr.slice(0, 12)}…${addr.slice(-6)} has an ML-DSA-87 key registered on QoreChain (x/pqc)`, level: "chain", ok: !!regPk, detail: regPk ? `${regPk.length}-byte key, sha256 ${bytesToHex(sha256(regPk, "bytes")).slice(0, 18)}…` : "no registered key" });
    const pk = inlinePk && inlinePk.length ? inlinePk : regPk;
    if (inlinePk && inlinePk.length && regPk) out.checks.push({ label: "The key carried in the transaction equals the registered key", level: "crypto", ok: bytesToHex(inlinePk) === bytesToHex(regPk) });
    if (!pk) return out;
    for (const v of ["v2", "v1"] as const) {
      if (mldsaVerify(pk, bytesToHex(hybridSignBytes(v, "qorechain-diana", b0, authInfo)), bytesToHex(sig))) { out.signBytes = v; break; }
    }
    out.checks.push({ label: "ML-DSA-87 signature over the transaction body and auth info verified in this browser", level: "crypto", ok: !!out.signBytes,
      detail: out.signBytes ? `sign-bytes form ${out.signBytes} (@qorechain/sdk hybridSignBytes), ${b0.length}-byte body without the extension + ${authInfo.length}-byte auth info` : "no sign-bytes form verifies" });
    out.checks.push({ label: "The registered key in use is the current one (a later key migration would change it; the chain checked the key valid at that height)", level: "chain", ok: true, informational: true });

  } catch (e) {
    out.checks.push({ label: "Transaction bytes decode and carry a valid hybrid signature", level: "crypto", ok: false, detail: (e as Error).message });
    return out;
  }
  out.verified = out.checks.filter((c) => !c.informational).every((c) => c.ok);
  return out;
}
