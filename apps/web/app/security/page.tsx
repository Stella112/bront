"use client";
// Security & recalls: the recall → fix → recovery lifecycle, open recalls and revocations, every on-chain refusal grouped
// by reason, the Q-Day drill and the classical control. All from live feeds or recorded testnet transactions.
import { useMemo } from "react";
import { Shell } from "../ui/shell";
import s from "../ui/shell.module.css";
import { VerifyLink } from "../ui/verify";
import { RecallReplay } from "../ui/replay";
import { useFeed, fusd, ago, type ProofRow } from "@/lib/live";
import { short } from "@/lib/api";

const REPO = "https://github.com/Stella112/bront/blob/main";
// Q-Day drill, 2 Dec 2026 (EVIDENCE.md "Q-Day drill", evidence/qday-drill.json): on-chain refusals A1–A3.
const QDAY = [
  { a: "A1 · withdraw, signing with the attacker's own ML-DSA-87 key", r: "WrongKeyHash", tx: "0x05ca4bc1834bd44fb083b29f47fd2d19b85116671a5e34651f5d6f027f469bcd" },
  { a: "A2 · withdraw with the real public keys and forged signatures", r: "InvalidPQSignature", tx: "0xa1527a169991b5aa9eadf41d7839874f88eda9529e71f8de8d111808bfc74e94" },
  { a: "A3 · move fUSD held by the classical account", r: "ERC20InsufficientBalance", tx: "0x56fd7a1a127dc835d9795a7badfa3f431dc6a67567955f226de14aa95f5f1e74" },
];

export default function Security() {
  const { data: st, err } = useFeed<any>("/state", 20_000);
  const { data: proof } = useFeed<{ rows: ProofRow[]; total: number }>("/proof?limit=1000", 60_000);
  const rows = proof?.rows ?? [];
  const refusals = rows.filter((r) => r.result === "reverted");
  const groups = useMemo(() => {
    const g = new Map<string, ProofRow[]>();
    for (const r of refusals) { const k = r.reason || "unknown"; g.set(k, [...(g.get(k) ?? []), r]); }
    return [...g.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [refusals]);
  const releases: any[] = st?.releases ?? [];
  const recalled = releases.filter((r) => r.recall?.done);
  const all: any[] = st ? [...st.machines, ...st.providers].filter((m, i, a) => a.findIndex((x) => x.machineId === m.machineId) === i) : [];
  const revoked = all.filter((m) => m.revoked);
  const incidents = rows.filter((r) => r.feature === "insurer");
  const fixes = rows.filter((r) => r.kind === "FixPublished");

  return (
    <Shell active="/security" title="Security & recalls">
      <div className={s.pageHead}>
        <div>
          <h1 className={s.h1}>Security & recalls</h1>
          <p className={s.lead}>What BRONT refused, what it recalled, and how machines recovered. Every refusal here is a real reverted transaction on Diana, and your browser can re-derive its reason.</p>
        </div>
        <a className={s.btn} href="/lab">Attack it yourself → Security Lab</a>
      </div>
      {err && !st && <p className={s.note} role="alert">Live data unavailable ({err}).</p>}

      <div className={s.kpis}>
        <div className={s.kpi}><div className={s.kpiLabel}>On-chain refusals recorded</div><div className={s.kpiValue}>{proof ? refusals.length : "—"}</div><div className={s.kpiSub}>{proof ? `${groups.length} distinct reasons` : ""}</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Recalled releases</div><div className={s.kpiValue}>{st ? recalled.length : "—"}</div><div className={s.kpiSub}>each needed 2 of 3 roles</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Revoked machines</div><div className={s.kpiValue}>{st ? revoked.length : "—"}</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Sealed fixes published</div><div className={s.kpiValue}>{proof ? fixes.length : "—"}</div><div className={s.kpiSub}>ML-KEM-1024 to trusted machines</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Classical control wallet</div><div className={s.kpiValue}>{st ? fusd(st.classicalWalletFusd) : "—"}</div><div className={s.kpiSub}>deliberately weak; trusts msg.sender only</div></div>
      </div>

      <section className={s.panel} style={{ marginTop: 16 }}>
        <div className={s.panelHead}><h2 className={s.panelTitle}>Recall → sealed fix → recovery</h2><span className={s.small}>replayed from transactions recorded on 1 Dec 2026</span></div>
        <RecallReplay />
      </section>

      <div className={s.grid2}>
        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Refusals by reason</h2><a className={s.small} href="/proof">all evidence →</a></div>
          {!proof ? <p className={s.small}>Loading…</p> : (
            <div className={s.scroll}>
              <table className={s.table}>
                <thead><tr><th>Reason (named error)</th><th>Count</th><th>Latest</th><th>Check it yourself</th></tr></thead>
                <tbody>
                  {groups.map(([k, rs]) => (
                    <tr key={k}>
                      <td><code>{k}</code><div className={s.small}>{rs[0].kind}</div></td>
                      <td>{rs.length}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{ago(rs[0].at)}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{rs.slice(0, 3).map((r, i) => <span key={i}><VerifyLink hash={r.evmHash}>{`#${i + 1}`}</VerifyLink>{" "}</span>)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className={s.note}>From the latest {rows.length} of {proof?.total ?? "—"} evidence rows.</p>
        </section>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Recalled releases</h2></div>
            {!st ? <p className={s.small}>Loading…</p> : recalled.length === 0 ? <p className={s.small}>None.</p> : (
              <ul className={s.list}>{recalled.map((r) => (
                <li key={r.id}><code>{r.deviceClass}</code> {r.version} · severity {r.recall.severity === 2 ? "2 (stop payments)" : "1 (advisory)"} · {r.recall.at ? ago(r.recall.at) : "—"} · votes {r.recall.votes?.join(" + ")}</li>
              ))}</ul>
            )}
          </section>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Revoked machines</h2></div>
            {!st ? <p className={s.small}>Loading…</p> : revoked.length === 0 ? <p className={s.small}>None.</p> : (
              <ul className={s.list}>{revoked.map((m) => <li key={m.machineId}><a href={`/m/${m.machineId}`}>{m.label}</a> <span className={s.mono}>{short(m.machineId, 8)}</span></li>)}</ul>
            )}
          </section>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Insurer &amp; audits</h2></div>
            <p className={s.small} style={{ marginTop: 0 }}>{proof ? `${incidents.length} sealed incident report(s) in the latest evidence` : "—"}, posted on-chain and sealed with ML-KEM-1024 to a demo insurer and the auditor. <a href="/insurer">Insurer view →</a></p>
            <p className={s.small}>QCAI audits and how each finding was answered: <a href={`${REPO}/docs/AUDIT.md`} target="_blank" rel="noreferrer">docs/AUDIT.md ↗</a>. Honest limits: <a href={`${REPO}/LIMITS.md`} target="_blank" rel="noreferrer">LIMITS.md ↗</a>.</p>
          </section>
        </div>
      </div>

      <section className={s.panel} style={{ marginTop: 16 }}>
        <div className={s.panelHead}><h2 className={s.panelTitle}>Q-Day drill: an attacker holding a stolen classical key</h2><span className={s.small}>2 Dec 2026 · 8 routes tried, 0 succeeded</span></div>
        <p className={s.small} style={{ marginTop: 0 }}>The attacker had only the drill account&apos;s secp256k1 key, which is what a quantum computer would recover from a public key. Three routes reached the contracts and reverted on-chain. The other five were refused by QoreChain itself before execution: the EVM window was out of scope, or a hybrid ML-DSA-87 signature was required or invalid. The attacker ended with 0 QOR and 0 fUSD.</p>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead><tr><th>Attack</th><th>On-chain result</th><th></th></tr></thead>
            <tbody>{QDAY.map((q) => <tr key={q.tx}><td>{q.a}</td><td><code>{q.r}</code></td><td><VerifyLink hash={q.tx} /></td></tr>)}</tbody>
          </table>
        </div>
        <p className={s.note}>Full write-up: <a href={`${REPO}/EVIDENCE.md`} target="_blank" rel="noreferrer">EVIDENCE.md, Q-Day drill ↗</a></p>
      </section>
    </Shell>
  );
}
