"use client";
// Independent verification in the visitor's own browser (@bront/verify). Nothing here asks a BRONT server whether a record
// is valid: the browser reads QoreChain's public endpoints itself and does the cryptography itself. Results are grouped by
// what they rest on: checked by this browser, read by this browser from QoreChain, or merely reported by BRONT's server.
import { useEffect, useState } from "react";
import type { Check, TxVerification, BatchReplay } from "@bront/verify";

const OK = "#2e8b57", BAD = "#c8412b", MUTED = "rgba(127,127,127,.9)";
const RPC = "https://evm-testnet.qore.host", REST = "https://api-testnet.qore.host";

const GROUPS: { level: Check["level"]; title: string; note: string }[] = [
  { level: "crypto", title: "Checked by your browser", note: "computed on this device: ML-DSA-87 signatures, key hashes, rebuilt signed messages, roots" },
  { level: "chain", title: "Read by your browser from QoreChain", note: `straight from the public endpoints ${RPC} and ${REST}, not via BRONT's servers` },
  { level: "reported", title: "Reported by BRONT's server (not verified)", note: "shown for context only; it does not count toward the result" },
];

function Mark({ ok, info, reported }: { ok: boolean; info?: boolean; reported?: boolean }) {
  if (reported) return <span aria-label="reported, not verified" style={{ color: MUTED, fontWeight: 700, width: 18, display: "inline-block", flex: "none" }}>•</span>;
  return <span aria-label={ok ? "passed" : "failed"} style={{ color: info ? MUTED : ok ? OK : BAD, fontWeight: 700, width: 18, display: "inline-block", flex: "none" }}>{ok ? "✓" : "✗"}</span>;
}

export function CheckList({ checks, notChecked = [] }: { checks: Check[]; notChecked?: string[] }) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {GROUPS.map((g) => {
        const list = checks.filter((c) => c.level === g.level);
        if (!list.length) return null;
        return (
          <div key={g.level}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{g.title}</div>
            <div style={{ fontSize: 12, color: MUTED, marginBottom: 4, overflowWrap: "anywhere" }}>{g.note}</div>
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 4 }}>
              {list.map((c, i) => (
                <li key={i} style={{ display: "flex", gap: 6, fontSize: 14, alignItems: "flex-start" }}>
                  <Mark ok={c.ok} info={c.informational} reported={c.level === "reported"} />
                  <span style={{ minWidth: 0 }}>
                    {c.label}{c.informational ? <em style={{ color: MUTED }}> (for information: the chain refused this transaction)</em> : null}
                    {c.detail ? <span style={{ display: "block", fontSize: 12, color: MUTED, fontFamily: "ui-monospace, monospace", overflowWrap: "anywhere" }}>{c.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {notChecked.length > 0 && (
        <div>
          <div style={{ fontWeight: 700, fontSize: 14 }}>Not checked independently here</div>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18, fontSize: 13 }}>{notChecked.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function headline(r: TxVerification | null, err: string | null): { text: string; color: string } {
  if (err) return { text: `Could not verify: ${err}`, color: BAD };
  if (!r) return { text: "Verifying in your browser…", color: MUTED };
  if (!r.found) return { text: "Not found on QoreChain Diana", color: BAD };
  if (r.status === "reverted") return r.verified
    ? { text: `Refusal confirmed: the chain reverted it with ${r.revertReason}`, color: OK }
    : { text: "Reverted, but the reason could not be re-derived", color: BAD };
  if (r.verified) return { text: `Verified independently: ${r.signatures.length} ML-DSA-87 signature${r.signatures.length === 1 ? "" : "s"} valid for the registered key${r.signatures.length === 1 ? "" : "s"}`, color: OK };
  if (!r.signatures.length) return { text: "Included on-chain; no ML-DSA-87 signature to check in this call", color: MUTED };
  return { text: "NOT verified: a check failed", color: BAD };
}

/** Verifies one EVM tx in the browser and shows every check. `reported` = what BRONT's server says about it (context only). */
export function VerifyPanel({ hash, reported = [] }: { hash: string; reported?: { label: string; value: string }[] }) {
  const [r, setR] = useState<TxVerification | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setR(null); setErr(null);
    import("@bront/verify")
      .then(({ verifyEvmTx }) => verifyEvmTx(hash as `0x${string}`))
      .then((x) => { if (live) setR(x); })
      .catch((e) => { if (live) setErr((e as Error).message.split("\n")[0]); });
    return () => { live = false; };
  }, [hash]);
  const h = headline(r, err);
  const checks: Check[] = [...(r?.checks ?? []), ...reported.map((x) => ({ label: `${x.label}: ${x.value}`, level: "reported" as const, ok: true }))];
  return (
    <div style={{ border: "1px solid rgba(127,127,127,.35)", borderRadius: 12, padding: 14, margin: "8px 0", textAlign: "left", maxWidth: "100%", overflowWrap: "anywhere" }}>
      <div style={{ fontWeight: 700, color: h.color, marginBottom: 6 }}>{h.text}</div>
      {r && (
        <div style={{ fontSize: 13, color: MUTED, marginBottom: 10 }}>
          {r.contract ? `${r.contract}.${r.fn}` : "transaction"}{r.to ? ` at ${r.to}` : ""} · <a href={`https://explore.qore.network/tx/${hash}`} target="_blank" rel="noreferrer">explorer ↗</a>
        </div>
      )}
      {r && <CheckList checks={checks} notChecked={r.notChecked} />}
    </div>
  );
}

/** Inline "Verify" toggle that opens a VerifyPanel under it. */
export function VerifyButton({ hash, reported, label = "Verify" }: { hash?: string; reported?: { label: string; value: string }[]; label?: string }) {
  const [open, setOpen] = useState(false);
  if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        style={{ font: "inherit", fontSize: 13, padding: "2px 10px", borderRadius: 999, border: "1px solid currentColor", background: "transparent", color: "inherit", cursor: "pointer" }}>
        {open ? "Hide" : label}
      </button>
      {open && <VerifyPanel hash={hash} reported={reported} />}
    </>
  );
}

/** Small link to the standalone /verify page. */
export function VerifyLink({ hash, children = "verify ↗" }: { hash?: string; children?: React.ReactNode }) {
  if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) return null;
  return <a href={`/verify?tx=${hash}`} title="Check this transaction's signatures yourself, in your browser, against QoreChain" style={{ whiteSpace: "nowrap" }}>{children}</a>;
}

export const CANT_CHECK = [
  "The rollup watchtower's verdict key is pinned in BRONT's source code, not registered on-chain, so the pin is the trust anchor.",
  "Native-lane (Cosmos) transactions: your browser confirms they were included and what they did, but their hybrid secp256k1 + ML-DSA-87 signatures are enforced by the chain and not re-verified here.",
  "Sealed envelopes (fixes, insurer reports) can only be opened by their recipients; only their hashes and the signatures over them are checked.",
  "Passkey (WebAuthn P-256) signatures are checked on-chain by the contract, not re-checked in the browser.",
  "BRONT's trust rules for rollup payments (machine active, release approved, within cap) are applied by the gateway and watchtower; the browser re-runs the ledger and signatures, not those rules.",
  "Rows from older contract versions whose ABI has changed show inclusion only.",
  "Machine status pages (/status), server timestamps and row labels are reported by BRONT's server.",
];

export function CantCheck() {
  return (
    <details style={{ margin: "12px 0" }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>What your browser cannot check yet</summary>
      <ul style={{ margin: "6px 0 0", paddingLeft: 18, fontSize: 14 }}>{CANT_CHECK.map((t) => <li key={t}>{t}</li>)}</ul>
    </details>
  );
}

/** bront-1: re-run every batch in the browser; verify a settlement receipt; verify watchtower verdict signatures. */
export function RollupVerify({ verdicts = [], verdictKey }: { verdicts?: any[]; verdictKey?: string }) {
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState<BatchReplay[]>([]);
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rIdx, setRIdx] = useState("1");
  const [receipt, setReceipt] = useState<{ checks: Check[]; busy: boolean } | null>(null);
  const [vChecks, setVChecks] = useState<Record<number, Check[]>>({});

  const replay = async () => {
    setRunning(true); setDone([]); setChecks(null); setErr(null);
    try {
      const { replayRollup } = await import("@bront/verify");
      const r = await replayRollup({ onBatch: (b) => setDone((d) => [...d, b]) });
      setChecks(r.checks);
    } catch (e) { setErr((e as Error).message.split("\n")[0]); }
    setRunning(false);
  };
  const doReceipt = async () => {
    setReceipt({ checks: [], busy: true });
    try {
      const { verifyReceipt } = await import("@bront/verify");
      const r = await verifyReceipt(Number(rIdx));
      setReceipt({ checks: r.checks, busy: false });
    } catch (e) { setReceipt({ checks: [{ label: `Could not verify: ${(e as Error).message.split("\n")[0]}`, level: "chain", ok: false }], busy: false }); }
  };
  const doVerdicts = async () => {
    if (!verdictKey) return;
    const { verifyVerdict, chainBatchRoot } = await import("@bront/verify");
    for (const v of verdicts.slice(0, 10)) {
      const c = await verifyVerdict(v, verdictKey as `0x${string}`, { chainStateRoot: await chainBatchRoot(v.batchIndex) });
      setVChecks((m) => ({ ...m, [v.batchIndex]: c }));
    }
  };
  const bad = done.filter((b) => !b.stateRootOk || !b.withdrawalsOk || !b.accumulatorOk);
  const btn: React.CSSProperties = { font: "inherit", padding: "6px 14px", borderRadius: 999, border: "1px solid currentColor", background: "transparent", color: "inherit", cursor: "pointer" };

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div>
        <h3 style={{ margin: "0 0 4px" }}>1 · Re-run every batch in your browser</h3>
        <p style={{ margin: "0 0 8px", fontSize: 14 }}>Your browser reads the bront-1 inbox from QoreChain, re-executes each batch with qledger-v1 from its own copy of the ledger, and compares the state and withdrawals roots with the ones the chain recorded. It also checks the machines' ML-DSA-87 check-in signatures. Takes about a minute and a half.</p>
        <button type="button" style={btn} onClick={replay} disabled={running}>{running ? `Re-running… batch ${done.length}` : "Re-run all batches"}</button>
        {done.length > 0 && (
          <p style={{ fontSize: 14, margin: "8px 0", color: bad.length ? BAD : OK, fontWeight: 600 }}>
            {done.length} batch{done.length === 1 ? "" : "es"} re-run · {done.length - bad.length} match the chain{bad.length ? ` · MISMATCH in ${bad.map((b) => b.batchIndex).join(", ")}` : ""}
          </p>
        )}
        {err && <p style={{ color: BAD }}>{err}</p>}
        {checks && <CheckList checks={checks} />}
        {done.length > 0 && (
          <details><summary style={{ cursor: "pointer" }}>Per-batch roots</summary>
            <div style={{ overflowX: "auto" }}>
              <table style={{ fontSize: 12, borderCollapse: "collapse" }}>
                <thead><tr><th align="left">batch</th><th align="left">entries</th><th align="left">root computed here = root on chain</th><th align="left">withdrawals</th><th align="left">inbox</th></tr></thead>
                <tbody>{done.map((b) => (
                  <tr key={b.batchIndex}><td>{b.batchIndex}</td><td>{b.entries}</td>
                    <td style={{ fontFamily: "ui-monospace, monospace" }}><Mark ok={b.stateRootOk} />{b.computedStateRoot.slice(0, 16)}…</td>
                    <td><Mark ok={b.withdrawalsOk} /></td><td><Mark ok={b.accumulatorOk} /></td></tr>
                ))}</tbody>
              </table>
            </div>
          </details>
        )}
      </div>

      <div>
        <h3 style={{ margin: "0 0 4px" }}>2 · Verify a settlement receipt</h3>
        <p style={{ margin: "0 0 8px", fontSize: 14 }}>Builds the receipt for a batch and verifies it against live chain state with the QoreChain RDK: the layer binding, the batch's state root, the anchor on chain, the creator's authority and the ML-DSA-87 anchor signature.</p>
        <label style={{ fontSize: 14 }}>Batch <input value={rIdx} onChange={(e) => setRIdx(e.target.value.replace(/\D/g, ""))} inputMode="numeric" style={{ width: 70, font: "inherit", padding: "4px 8px", marginRight: 8 }} /></label>
        <button type="button" style={btn} onClick={doReceipt} disabled={receipt?.busy}>{receipt?.busy ? "Verifying…" : "Verify receipt"}</button>
        {receipt && !receipt.busy && <div style={{ marginTop: 8 }}><CheckList checks={receipt.checks} /></div>}
      </div>

      {verdictKey && verdicts.length > 0 && (
        <div>
          <h3 style={{ margin: "0 0 4px" }}>3 · Check the watchtower's signed verdicts</h3>
          <p style={{ margin: "0 0 8px", fontSize: 14 }}>The verdicts come from BRONT's server. Your browser checks the watchtower key against the hash pinned in BRONT's source, verifies each ML-DSA-87 signature, and compares each verdict's root with the chain's.</p>
          <button type="button" style={btn} onClick={doVerdicts}>Verify the latest {Math.min(10, verdicts.length)} verdicts</button>
          {Object.entries(vChecks).sort((a, b) => Number(b[0]) - Number(a[0])).map(([i, c]) => (
            <div key={i} style={{ marginTop: 8 }}>
              <div style={{ fontWeight: 600, color: c.every((x) => x.ok) ? OK : BAD }}>Batch {i}: {c.every((x) => x.ok) ? "verdict verified" : "verdict NOT verified"}</div>
              <CheckList checks={c} />
            </div>
          ))}
        </div>
      )}
      <CantCheck />
    </div>
  );
}
