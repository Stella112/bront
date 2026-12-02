"use client";
// Services & payments: on-chain service categories, the providers trusted to sell each, and escrow activity.
import { Shell } from "../ui/shell";
import s from "../ui/shell.module.css";
import { VerifyLink } from "../ui/verify";
import { useFeed, ago, isActive, type ProofRow } from "@/lib/live";
import { short } from "@/lib/api";

const KINDS = ["PaymentEscrowed", "DeliveryConfirmed", "PaymentReclaimed", "Disputed", "DisputeResolved", "Finalized", "Withdrawn"];
const NONE: Record<string, string> = { CHARGING: "charging station", MAPS: "maps service", REPAIR: "repair service", COMPUTE: "compute service" };

export default function Services() {
  const { data: st, err } = useFeed<any>("/state", 20_000);
  const { data: proof } = useFeed<{ rows: ProofRow[] }>("/proof?limit=1000", 60_000);
  const rows = (proof?.rows ?? []).filter((r) => r.feature === "payment");
  const counts = KINDS.map((k) => [k, rows.filter((r) => r.kind === k).length] as const).filter(([, n]) => n > 0);
  const providers: any[] = st?.providers ?? [];
  const job = (st?.agents ?? []).find((a: any) => a.lastJob);
  return (
    <Shell active="/services" title="Services & payments">
      <div className={s.pageHead}>
        <div>
          <h1 className={s.h1}>Services & payments</h1>
          <p className={s.lead}>A machine can only pay a provider that is itself a registered, healthy machine on an approved, non-recalled release, in the right category. The money waits in escrow until the provider signs a delivery receipt (ML-DSA-87). If no receipt arrives in time, the payer reclaims it.</p>
        </div>
      </div>
      {err && !st && <p className={s.note} role="alert">Live data unavailable ({err}).</p>}

      <div className={s.grid3} style={{ marginTop: 0 }}>
        {Object.keys(st?.categories ?? {}).map((cat) => {
          const ps = providers.filter((p) => p.category === cat);
          const ok = ps.filter((p) => isActive(p) && p.attestationFresh && !p.stoppedByRecall);
          return (
            <section key={cat} className={s.panel}>
              <div className={s.panelHead}>
                <h2 className={s.panelTitle}>{cat}</h2>
                <span className={`${s.badge} ${ok.length ? s.bOk : s.bMuted}`}>{ok.length ? `${ok.length} trusted provider${ok.length > 1 ? "s" : ""}` : "no provider registered yet"}</span>
              </div>
              {ps.length === 0 ? (
                <p className={s.small} style={{ margin: 0 }}>A category registered on-chain (<code className={s.mono}>{short(st.categories[cat], 6)}</code>). Not built yet: no {NONE[cat] ?? "service"} is connected to BRONT, so a payment in this category has no trusted provider and reverts.</p>
              ) : (
                <ul className={s.list} style={{ paddingLeft: 0, listStyle: "none" }}>
                  {ps.map((p) => (
                    <li key={p.machineId} style={{ marginBottom: 6 }}>
                      <a href={`/m/${p.machineId}`}>{p.label}</a>{" "}
                      {p.revoked ? <span className={`${s.badge} ${s.bBad}`}>revoked</span> : p.attestationFresh ? <span className={`${s.badge} ${s.bOk}`}>trusted</span> : <span className={`${s.badge} ${s.bWarn}`}>health proof stale</span>}
                      <div className={s.small}>{p.revoked ? "payments to this key revert ProviderNotTrusted" : `edge compute node on a VPS · software ${p.attestedFirmware ?? "—"} · earned balance ${p.balance ?? "—"} fUSD`}</div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
        {!st && <section className={s.panel}><p className={s.small}>Loading categories…</p></section>}
      </div>

      {job?.lastJob && (
        <section className={s.panel} style={{ marginTop: 16 }}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Latest machine-to-machine job</h2><span className={s.small}>{ago(Date.parse(job.lastJob.at) / 1000)}</span></div>
          <div className={s.scroll}>
            <table className={s.table}><tbody>
              <tr><td>Buyer</td><td>{job.machine}</td></tr>
              <tr><td>Payload sent over HTTP</td><td className={s.mono}>{short(job.lastJob.payload, 18)}</td></tr>
              <tr><td>Result returned (SHA-256)</td><td className={s.mono}>{job.lastJob.result}</td></tr>
              <tr><td>Buyer&apos;s own hash</td><td className={s.mono}>{job.lastJob.expected} {job.lastJob.resultOk ? <span className={`${s.badge} ${s.bOk}`}>match</span> : <span className={`${s.badge} ${s.bBad}`}>mismatch</span>}</td></tr>
              <tr><td>Payment into escrow</td><td><VerifyLink hash={job.lastPayment?.evmHash} /></td></tr>
              <tr><td>Provider receipt released escrow</td><td>{job.lastJob.receiptOk ? "yes" : "no"} · <a href={job.lastJob.receiptExplorer} target="_blank" rel="noreferrer">tx ↗</a> <VerifyLink hash={job.lastJob.receiptTx} /></td></tr>
            </tbody></table>
          </div>
          <p className={s.note}>The payload, result and match are reported by the buyer machine. The payment and receipt are on-chain and you can verify them.</p>
        </section>
      )}

      <section className={s.panel} style={{ marginTop: 16 }}>
        <div className={s.panelHead}>
          <h2 className={s.panelTitle}>Escrow activity</h2>
          <span className={s.small}>{counts.map(([k, n]) => `${k} ${n}`).join(" · ") || (proof ? "none" : "loading…")}</span>
        </div>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead><tr><th>When</th><th>Event</th><th>Detail</th><th>Tx</th></tr></thead>
            <tbody>
              {!proof ? <tr><td colSpan={4} className={s.small}>Loading…</td></tr> : rows.slice(0, 40).map((r, i) => (
                <tr key={`${r.evmHash}-${i}`}>
                  <td style={{ whiteSpace: "nowrap" }}>{ago(r.at)}</td>
                  <td><span className={`${s.badge} ${r.result === "reverted" ? s.bBad : s.bOk}`}>{r.result === "reverted" ? `refused: ${r.reason ?? ""}` : r.kind}</span></td>
                  <td className={s.small} style={{ overflowWrap: "anywhere" }}>{r.detail}</td>
                  <td style={{ whiteSpace: "nowrap" }}>{r.explorerUrl && <a href={r.explorerUrl} target="_blank" rel="noreferrer">tx ↗</a>} <VerifyLink hash={r.evmHash}>verify</VerifyLink></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Shell>
  );
}
