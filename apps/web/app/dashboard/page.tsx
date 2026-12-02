"use client";
// BRONT operational overview: the machine economy right now. Every number here is computed from BRONT's live feeds
// (/api/control/state, /proof, /rollup/*), which the VPS reads from QoreChain Diana; a tile with no data shows "—".
// Guided tests and attacks live in the Security Lab (/lab).
import { useMemo, useState } from "react";
import { Shell } from "../ui/shell";
import s from "../ui/shell.module.css";
import { VerifyLink } from "../ui/verify";
import { useFeed, fusd, ago, isActive, type ProofRow } from "@/lib/live";
import { short } from "@/lib/api";

// Two-series palette validated with the dataviz validator against the panel surface #fffaf2 (all checks PASS).
const PAY = "#2b7fb0";
const REF = "#e2562f";

const labelOf = (state: any, id?: string) => {
  if (!id) return "—";
  const m = [...(state?.machines ?? []), ...(state?.providers ?? [])].find((x: any) => x.machineId?.toLowerCase() === id.toLowerCase());
  return m ? `${m.label}${m.revoked ? " (revoked)" : ""}` : short(id, 6);
};

function HourChart({ rows, now }: { rows: ProofRow[]; now: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const buckets = useMemo(() => {
    const b = Array.from({ length: 24 }, (_, i) => ({ i, pay: 0, ref: 0, start: now - (24 - i) * 3600 }));
    for (const r of rows) {
      const age = now - r.at;
      if (age < 0 || age >= 86400) continue;
      const i = 23 - Math.floor(age / 3600);
      if (r.result === "reverted") b[i].ref++;
      else if (r.kind === "PaymentEscrowed") b[i].pay++;
    }
    return b;
  }, [rows, now]);
  const max = Math.max(1, ...buckets.map((b) => b.pay + b.ref));
  const W = 720, H = 180, padL = 28, padB = 22, padT = 8;
  const bw = (W - padL) / 24;
  const y = (v: number) => H - padB - (v / max) * (H - padB - padT);
  const ticks = [0, Math.ceil(max / 2), max].filter((v, i, a) => a.indexOf(v) === i);
  const tot = buckets.reduce((a, b) => ({ pay: a.pay + b.pay, ref: a.ref + b.ref }), { pay: 0, ref: 0 });
  const h = hover != null ? buckets[hover] : null;
  const hh = (t: number) => new Date(t * 1000).toISOString().slice(11, 16);
  return (
    <div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, marginBottom: 6 }} aria-hidden>
        <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: PAY, marginRight: 6 }} />Payments into escrow ({tot.pay})</span>
        <span><span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 3, background: REF, marginRight: 6 }} />On-chain refusals ({tot.ref})</span>
        <span className={s.small} style={{ marginLeft: "auto" }}>{h ? `${hh(h.start)}–${hh(h.start + 3600)} UTC · ${h.pay} payments · ${h.ref} refusals` : "hover a bar for the hour"}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Payments and refusals per hour, last 24 hours: ${tot.pay} payments, ${tot.ref} refusals`} style={{ display: "block" }} onMouseLeave={() => setHover(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="rgba(24,1,2,0.08)" />
            <text x={padL - 6} y={y(t) + 4} textAnchor="end" fontSize="10" fill="rgba(24,1,2,0.55)">{t}</text>
          </g>
        ))}
        {buckets.map((b) => {
          const x = padL + b.i * bw + 2;
          const w = Math.max(2, bw - 4);
          const yPay = y(b.pay), yTop = y(b.pay + b.ref);
          return (
            <g key={b.i} onMouseEnter={() => setHover(b.i)} onFocus={() => setHover(b.i)} tabIndex={0} aria-label={`${hh(b.start)} UTC: ${b.pay} payments, ${b.ref} refusals`}>
              <rect x={padL + b.i * bw} y={padT} width={bw} height={H - padB - padT} fill={hover === b.i ? "rgba(24,1,2,0.05)" : "transparent"} />
              {b.pay > 0 && <rect x={x} y={yPay} width={w} height={H - padB - yPay} rx={3} fill={PAY} />}
              {b.ref > 0 && <rect x={x} y={yTop} width={w} height={Math.max(2, yPay - yTop - 2)} rx={3} fill={REF} />}
              {b.i % 4 === 3 && <text x={x + w / 2} y={H - 6} textAnchor="middle" fontSize="10" fill="rgba(24,1,2,0.55)">{hh(b.start + 3600)}</text>}
            </g>
          );
        })}
        <line x1={padL} x2={W} y1={H - padB} y2={H - padB} stroke="rgba(24,1,2,0.25)" />
      </svg>
      <details style={{ marginTop: 6 }}>
        <summary className={s.small} style={{ cursor: "pointer" }}>Table view</summary>
        <div className={s.scroll}>
          <table className={s.table}>
            <thead><tr><th>Hour (UTC)</th><th>Payments</th><th>Refusals</th></tr></thead>
            <tbody>{buckets.filter((b) => b.pay + b.ref > 0).map((b) => <tr key={b.i}><td>{hh(b.start)}–{hh(b.start + 3600)}</td><td>{b.pay}</td><td>{b.ref}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function Kpi({ label, value, sub, href }: { label: string; value: React.ReactNode; sub?: React.ReactNode; href?: string }) {
  const body = (<><div className={s.kpiLabel}>{label}</div><div className={s.kpiValue}>{value}</div>{sub && <div className={s.kpiSub}>{sub}</div>}</>);
  return href ? <a href={href} className={s.kpi} style={{ textDecoration: "none", color: "inherit" }}>{body}</a> : <div className={s.kpi}>{body}</div>;
}

const statusBadge = (m: any) =>
  m.revoked ? <span className={`${s.badge} ${s.bBad}`}>revoked</span>
  : m.status !== "registered" ? <span className={`${s.badge} ${s.bWarn}`}>waiting for maker</span>
  : m.stoppedByRecall ? <span className={`${s.badge} ${s.bBad}`}>stopped by recall</span>
  : m.attestationFresh ? <span className={`${s.badge} ${s.bOk}`}>trusted · may pay</span>
  : <span className={`${s.badge} ${s.bWarn}`}>health proof stale</span>;

export default function Overview() {
  const { data: st, err } = useFeed<any>("/state", 20_000);
  const { data: proof } = useFeed<{ rows: ProofRow[]; total: number }>("/proof?limit=1000", 60_000);
  const { data: roll } = useFeed<any>("/rollup/state", 60_000);
  const { data: watch } = useFeed<any>("/rollup/watch", 60_000);
  const now = Math.floor(Date.now() / 1000);
  const rows = proof?.rows ?? [];
  const day = rows.filter((r) => now - r.at < 86400);

  const machines: any[] = st?.machines ?? [];
  const providers: any[] = (st?.providers ?? []);
  const consumers = machines.filter((m) => m.role !== "provider" && !providers.some((p) => p.machineId === m.machineId));
  const activeMachines = machines.filter((m) => isActive(m) && m.attestationFresh && !m.stoppedByRecall);
  const trustedProviders = providers.filter((p) => isActive(p) && p.attestationFresh && !p.stoppedByRecall);
  const live = machines.filter((m) => !m.revoked);
  const held = st ? live.reduce((a, m) => a + (Number(m.balance) || 0), 0) : null;
  const spent = st ? live.reduce((a, m) => a + (Number(m.spentToday) || 0), 0) : null;
  const caps = st ? live.reduce((a, m) => a + (Number(m.dailyCap) || 0), 0) : null;
  const pays24 = day.filter((r) => r.kind === "PaymentEscrowed").length;
  const delivered24 = day.filter((r) => r.kind === "DeliveryConfirmed").length;
  const refusals24 = day.filter((r) => r.result === "reverted");
  const releases: any[] = st?.releases ?? [];
  const recalled = releases.filter((r) => r.status === "recalled");
  const pending = releases.filter((r) => r.status === "pending");
  const batches: any[] = roll?.batches ?? [];
  const batchCount = batches.length ? Math.max(...batches.map((b) => b.index)) + 1 : null;
  const verdicts: any[] = watch?.verdicts ?? [];
  const lastVerdict = verdicts.length ? verdicts.reduce((a, v) => (v.batchIndex > a.batchIndex ? v : a)) : null;
  const verdictOk = lastVerdict ? lastVerdict.rootOk && lastVerdict.withdrawalsOk !== false && !(lastVerdict.violations?.length) : null;
  const w = st?.relayer?.window;
  const jobAgent = (st?.agents ?? []).find((a: any) => a.lastJob);
  const reasons = Object.entries(refusals24.reduce<Record<string, number>>((a, r) => { const k = r.reason || r.kind; a[k] = (a[k] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1]);

  return (
    <Shell active="/dashboard" title="Overview">
      <div className={s.pageHead}>
        <div>
          <h1 className={s.h1}>Machine trust network · live</h1>
          <p className={s.lead}>
            Machines on QoreChain Diana testnet that may only spend money while their maker credential, health proof, approved software, spending policy and revocation status all check out.
            Two machines run unattended on a VPS and pay each other for compute; a phone can join as a third.
          </p>
        </div>
        <a className={`${s.btn}`} href="/lab">Try to break it → Security Lab</a>
      </div>
      {err && !st && <p className={s.note} role="alert">Live data is unavailable right now ({err}). Every number below shows "—" until it loads.</p>}

      <div className={s.kpis}>
        <Kpi label="Machines trusted to pay" value={st ? `${activeMachines.length}/${live.length}` : "—"} sub="credential + fresh health proof + approved release" href="/fleet" />
        <Kpi label="Trusted service providers" value={st ? trustedProviders.length : "—"} sub={st ? `${providers.length - trustedProviders.length} revoked or untrusted` : undefined} href="/services" />
        <Kpi label="Held in machine wallets" value={held == null ? "—" : fusd(held)} sub="test tokens, MachineWallet v6" />
        <Kpi label="Spent today" value={spent == null ? "—" : fusd(spent)} sub={caps ? `of ${fusd(caps)} combined daily caps` : undefined} />
        <Kpi label="Payments · last 24 h" value={proof ? pays24 : "—"} sub={proof ? `${delivered24} receipts released escrow` : undefined} href="/services" />
        <Kpi label="On-chain refusals · 24 h" value={proof ? refusals24.length : "—"} sub="real reverts, each with a tx" href="/security" />
        <Kpi label="Recalled releases" value={st ? recalled.length : "—"} sub={st ? `${pending.length} proposals awaiting 2-of-3` : undefined} href="/security" />
        <Kpi label="Rollup batches (bront-1)" value={batchCount ?? "—"} sub={lastVerdict ? `watchtower on #${lastVerdict.batchIndex}: ${verdictOk ? "roots match" : "violation"}` : undefined} href="/rollup" />
      </div>

      <div className={s.grid2}>
        <section className={s.panel}>
          <div className={s.panelHead}>
            <h2 className={s.panelTitle}>Payments and refusals per hour</h2>
            <span className={s.small}>EVM lane, last 24 h, from on-chain events</span>
          </div>
          {proof ? <HourChart rows={rows} now={now} /> : <p className={s.small}>Loading events…</p>}
        </section>

        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Security status</h2><a className={s.small} href="/security">details →</a></div>
          <ul className={s.list} style={{ paddingLeft: 0, listStyle: "none" }}>
            <li>{st ? (recalled.length ? <span className={`${s.badge} ${s.bBad}`}>{recalled.length} recalled</span> : <span className={`${s.badge} ${s.bOk}`}>no recalls</span>) : "—"} {recalled.map((r) => `${r.deviceClass} ${r.version}`).join(", ")}</li>
            <li style={{ marginTop: 6 }}>{st ? <span className={`${s.badge} ${machines.some((m) => m.revoked) ? s.bWarn : s.bOk}`}>{machines.filter((m) => m.revoked).length} revoked machine(s)</span> : "—"}</li>
            <li style={{ marginTop: 6 }}>{st ? <span className={`${s.badge} ${s.bMuted}`}>classical control wallet: {fusd(st.classicalWalletFusd)}</span> : "—"} <span className={s.small}>a deliberately weak wallet, for comparison</span></li>
          </ul>
          <h3 style={{ fontSize: 14, margin: "14px 0 4px" }}>Why payments were refused (24 h)</h3>
          {proof ? (reasons.length ? (
            <ul className={s.list}>{reasons.slice(0, 6).map(([k, n]) => <li key={k}><code>{k}</code> × {n}</li>)}</ul>
          ) : <p className={s.small}>No refusals in the last 24 h.</p>) : <p className={s.small}>Loading…</p>}
          <p className={s.note}>Every refusal is a real reverted transaction; press verify to have your browser re-derive the reason from QoreChain.</p>
        </section>
      </div>

      <section className={s.panel} style={{ marginTop: 16 }}>
        <div className={s.panelHead}>
          <h2 className={s.panelTitle}>Machines on the network</h2>
          <a className={s.small} href="/fleet">all machines →</a>
        </div>
        {!st ? <p className={s.small}>Loading…</p> : (
          <div className={s.mcards}>
            {[...consumers, ...providers].filter((m, i, a) => a.findIndex((x) => x.machineId === m.machineId) === i).map((m) => {
              const pct = m.dailyCap ? Math.min(100, (m.spentToday / m.dailyCap) * 100) : 0;
              const role = providers.some((p) => p.machineId === m.machineId) ? `provider · ${m.category ?? "—"}` : m.kind === "phone" ? "phone machine · consumer" : "edge compute node · consumer";
              return (
                <article key={m.machineId} className={s.mcard} style={m.revoked ? { opacity: 0.7 } : undefined}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                    <strong>{m.label}</strong>{statusBadge(m)}
                  </div>
                  <div className={s.small}>{role} · {m.deviceClass}</div>
                  <div className={s.small} style={{ marginTop: 6 }}>software {m.attestedFirmware ?? "—"} · health proof {m.lastAttestationAgeSec != null ? ago(now - m.lastAttestationAgeSec) : "—"}</div>
                  <div style={{ marginTop: 8, display: "flex", justifyContent: "space-between", fontSize: 14 }}>
                    <span>balance <strong>{fusd(m.balance)}</strong></span>
                    <span className={s.small}>{fusd(m.spentToday)} / {fusd(m.dailyCap)} today</span>
                  </div>
                  <div className={s.bar} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="spent today vs daily cap"><div className={s.barFill} style={{ width: `${pct}%` }} /></div>
                  <div style={{ marginTop: 8 }}><a href={`/m/${m.machineId}`}>passport →</a></div>
                </article>
              );
            })}
          </div>
        )}
        {jobAgent?.lastJob && (
          <p className={s.note}>
            Latest compute job ({ago(Date.parse(jobAgent.lastJob.at) / 1000)}): {jobAgent.machine} paid the COMPUTE provider into escrow to SHA-256 a payload over HTTP.
            Result <code className={s.mono}>{short(jobAgent.lastJob.result, 10)}</code> {jobAgent.lastJob.resultOk ? "matches the payer's own hash" : "did not match the payer's own hash"}
            {jobAgent.lastJob.receiptOk ? "; the provider's ML-DSA-87 receipt released escrow" : ""}.{" "}
            <VerifyLink hash={jobAgent.lastJob.receiptTx}>verify the receipt ↗</VerifyLink>
          </p>
        )}
      </section>

      <div className={s.grid2}>
        <section className={s.panel}>
          <div className={s.panelHead}><h2 className={s.panelTitle}>Network activity</h2><a className={s.small} href="/proof">every transaction →</a></div>
          {!proof ? <p className={s.small}>Loading…</p> : (
            <ul className={s.feed}>
              {rows.slice(0, 15).map((r, i) => (
                <li key={`${r.evmHash ?? ""}-${i}`}>
                  <span className={`${s.badge} ${r.result === "reverted" ? s.bBad : s.bOk}`}>{r.result === "reverted" ? "refused" : r.feature}</span>
                  <span style={{ minWidth: 0 }}>
                    <strong>{r.result === "reverted" ? (r.reason ?? r.kind) : r.kind}</strong>{r.machineId ? ` · ${labelOf(st, r.machineId)}` : ""}
                    <div className={s.small} style={{ overflowWrap: "anywhere" }}>{r.detail}</div>
                  </span>
                  <span className={s.small} style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {ago(r.at)}<br />
                    {r.explorerUrl && <a href={r.explorerUrl} target="_blank" rel="noreferrer">tx ↗</a>} <VerifyLink hash={r.evmHash}>verify</VerifyLink>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div style={{ display: "grid", gap: 16, alignContent: "start" }}>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Software releases</h2><a className={s.small} href="/maker">maker →</a></div>
            {!st ? <p className={s.small}>Loading…</p> : (
              <ul className={s.list} style={{ paddingLeft: 0, listStyle: "none" }}>
                {Object.entries(st.lastApproved ?? {}).map(([cls, v]) => (
                  <li key={cls} style={{ marginBottom: 4 }}><code>{cls}</code>: {v ? <span className={`${s.badge} ${s.bOk}`}>{String(v)} approved</span> : <span className={`${s.badge} ${s.bMuted}`}>none approved</span>}</li>
                ))}
                {pending.length > 0 && <li className={s.small} style={{ marginTop: 6 }}>{pending.length} proposal(s) without a 2-of-3 quorum: {pending.map((r) => `${r.version} (#${r.id})`).join(", ")}. Proposals are open; only approval counts.</li>}
              </ul>
            )}
          </section>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Rollup settlement</h2><a className={s.small} href="/rollup">bront-1 →</a></div>
            {!roll ? <p className={s.small}>Loading…</p> : (
              <>
                <div className={s.small}>{roll.settlementMode} · {roll.executionVm} · {roll.status}</div>
                <div style={{ marginTop: 6 }}>{batchCount ?? "—"} batches anchored · {roll.pending?.posts?.length ?? 0} posts waiting · {roll.pending?.rejected?.length ?? 0} rejected pending</div>
                {batches[0] && <div className={s.small} style={{ marginTop: 4 }}>latest #{batches[0].index}, {ago(Date.parse(batches[0].at) / 1000)}, {batches[0].entries} entries · <a href={batches[0].explorerUrl} target="_blank" rel="noreferrer">anchor ↗</a></div>}
                {lastVerdict && <div style={{ marginTop: 6 }}><span className={`${s.badge} ${verdictOk ? s.bOk : s.bBad}`}>watchtower #{lastVerdict.batchIndex}: {verdictOk ? "roots match" : "violation"}</span> <span className={s.small}>signed ML-DSA-87; re-run it on /rollup</span></div>}
              </>
            )}
          </section>
          <section className={s.panel}>
            <div className={s.panelHead}><h2 className={s.panelTitle}>Relayer window</h2></div>
            {!w ? <p className={s.small}>{st ? "No window data" : "Loading…"}</p> : (
              <>
                <div>{w.live ? <span className={`${s.badge} ${s.bOk}`}>open</span> : <span className={`${s.badge} ${s.bBad}`}>closed</span>} {w.remainingTxs} of {w.maxTxs} txs left · {w.remainingBlocks} blocks</div>
                <div className={s.bar}><div className={s.barFill} style={{ width: `${Math.min(100, (Number(w.usedTxs) / Math.max(1, Number(w.maxTxs))) * 100)}%` }} /></div>
                <p className={s.note}>The relayer submits machines' ML-DSA-87-signed actions through a scoped window limited to {w.allowedTargets?.length ?? "—"} BRONT contracts. Relayer gas balance {st.relayer.balanceQOR?.toFixed?.(2) ?? "—"} QOR.</p>
              </>
            )}
          </section>
        </div>
      </div>
    </Shell>
  );
}
