"use client";
// Fleet: every machine BRONT knows, read live from FleetRegistry / Attestation / MachineWallet via /api/control/state.
import { Shell } from "../ui/shell";
import s from "../ui/shell.module.css";
import { useFeed, fusd, ago } from "@/lib/live";
import { short } from "@/lib/api";

const status = (m: any): [string, string] =>
  m.revoked ? ["revoked", s.bBad]
  : m.status !== "registered" ? ["waiting for maker", s.bWarn]
  : m.stoppedByRecall ? ["stopped by recall", s.bBad]
  : m.attestationFresh ? ["trusted", s.bOk]
  : ["health proof stale", s.bWarn];

export default function Fleet() {
  const { data: st, err } = useFeed<any>("/state", 20_000);
  const now = Math.floor(Date.now() / 1000);
  const all: any[] = st ? [...st.machines, ...st.providers].filter((m, i, a) => a.findIndex((x) => x.machineId === m.machineId) === i) : [];
  const isProv = (m: any) => (st?.providers ?? []).some((p: any) => p.machineId === m.machineId);
  const queue = all.filter((m) => m.status !== "registered" && !m.revoked);
  const agents: any[] = st?.agents ?? [];
  return (
    <Shell active="/fleet" title="Fleet">
      <div className={s.pageHead}>
        <div>
          <h1 className={s.h1}>Fleet</h1>
          <p className={s.lead}>Every machine registered with a Bront Devices maker credential (an ML-DSA-87 signature over its id and key), with its live trust state and wallet. Bront Devices is a demo manufacturer run by the BRONT team.</p>
        </div>
        <a className={`${s.btn} ${s.btnFill}`} href="/machine">Connect your own device →</a>
      </div>
      {err && !st && <p className={s.note} role="alert">Live data unavailable ({err}).</p>}

      <div className={s.kpis}>
        <div className={s.kpi}><div className={s.kpiLabel}>Machines</div><div className={s.kpiValue}>{st ? all.length : "—"}</div><div className={s.kpiSub}>{st ? `${all.filter((m) => m.revoked).length} revoked` : ""}</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Trusted right now</div><div className={s.kpiValue}>{st ? all.filter((m) => status(m)[0] === "trusted").length : "—"}</div><div className={s.kpiSub}>registered, fresh health proof, release not recalled</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>Waiting for the maker</div><div className={s.kpiValue}>{st ? queue.length : "—"}</div></div>
        <div className={s.kpi}><div className={s.kpiLabel}>ML-KEM-1024 key bound</div><div className={s.kpiValue}>{st ? all.filter((m) => m.kemKeyBound).length : "—"}</div><div className={s.kpiSub}>can open sealed fixes</div></div>
      </div>

      <section className={s.panel} style={{ marginTop: 16 }}>
        <div className={s.panelHead}><h2 className={s.panelTitle}>All machines</h2><span className={s.small}>refreshes every 20 s</span></div>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead><tr><th>Machine</th><th>Role</th><th>Status</th><th>Software</th><th>Health proof</th><th>KEM key</th><th>Balance</th><th>Spent / cap today</th><th></th></tr></thead>
            <tbody>
              {!st ? <tr><td colSpan={9} className={s.small}>Loading…</td></tr> : all.map((m) => {
                const [t, c] = status(m);
                return (
                  <tr key={m.machineId}>
                    <td><strong>{m.label}</strong><div className={s.mono} style={{ color: "var(--ink-60)" }}>{short(m.machineId, 8)}</div></td>
                    <td>{isProv(m) ? `provider · ${m.category ?? "—"}` : "consumer"}<div className={s.small}>{m.deviceClass}</div></td>
                    <td><span className={`${s.badge} ${c}`}>{t}</span></td>
                    <td>{m.attestedFirmware ?? "—"}</td>
                    <td>{m.lastAttestationAgeSec != null ? ago(now - m.lastAttestationAgeSec) : "—"}</td>
                    <td>{m.kemKeyBound ? "bound" : "—"}</td>
                    <td>{fusd(m.balance)}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{fusd(m.spentToday)} / {fusd(m.dailyCap)}</td>
                    <td><a href={`/m/${m.machineId}`}>passport →</a></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className={s.note}>Revoked entries stay listed: a revoked machine stays revoked forever and must re-register with a new key.</p>
      </section>

      <div className={s.grid3}>
        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Registration queue</h2></div>
          {!st ? <p className={s.small}>Loading…</p> : queue.length === 0 ? <p className={s.small} style={{ margin: 0 }}>No device is waiting. Open <a href="/machine">/machine</a> on a phone to generate a machine key and request registration; the maker approves it from <a href="/maker">/maker</a>.</p> : (
            <ul className={s.list}>{queue.map((m) => <li key={m.machineId}>{m.label} <code>{m.shortCode}</code></li>)}</ul>
          )}
        </section>
        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>The machines&apos; own reports</h2></div>
          {!st ? <p className={s.small}>Loading…</p> : agents.map((a) => (
            <div key={a.machine} style={{ marginBottom: 10 }}>
              <strong>{a.machine}</strong> <span className={s.small}>{a.kind} · runs {a.running?.version} {a.running?.approvedOnChain ? "(approved on-chain)" : "(not approved)"}</span>
              <div className={s.small}>last health proof {a.lastAttestation?.at ? ago(Date.parse(a.lastAttestation.at) / 1000) : "—"}{a.lastPayment?.at ? ` · last payment ${ago(Date.parse(a.lastPayment.at) / 1000)}` : ""}</div>
            </div>
          ))}
          <p className={s.note}>Reported by each machine&apos;s /status (not verified). The attestation is a software measurement of the machine&apos;s own build, with no hardware root of trust.</p>
        </section>
        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Operator actions</h2></div>
          <p className={s.small} style={{ marginTop: 0 }}>Revoke, register, set policy and the guided attacks run from the technical section of the <a href="/lab">Security Lab</a>, each as a signed on-chain transaction. Recalls and their recovery are on <a href="/security">Security</a>.</p>
        </section>
      </div>
    </Shell>
  );
}
