"use client";
// /rollup — bront-1, BRONT's machine payments rollup on QoreChain (change order 11). Public, read-only: the gateway's
// batch records (anchored with ML-DSA-87 on QoreChain, included and REJECTED payments with reason codes, withdrawals)
// and the independent watchtower's signed verdict per batch. Every row links to its QoreChain transaction.
import { useEffect, useState } from "react";
import s from "../page.module.css";
import { api, CONTROL, short } from "@/lib/api";
import { RollupVerify } from "../ui/verify";
import { Shell } from "../ui/shell";

const qor = (u: string | number) => `${(Number(u) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR`;
const Tx = ({ h, u }: { h?: string; u?: string }) => (h ? <a href={u ?? `https://explore.qore.network/tx/${h}`} target="_blank" rel="noreferrer" className="mono">{short(h, 8)}</a> : <>—</>);

export default function Rollup() {
  const [g, setG] = useState<any>(null);
  const [w, setW] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const load = () => {
      api(`${CONTROL}/rollup/state`).then(setG).catch((e) => setErr((e as Error).message));
      api(`${CONTROL}/rollup/watch`).then(setW).catch(() => undefined);
    };
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  const verdict = (i: number) => w?.verdicts?.find((v: any) => v.batchIndex === i);
  const name = (id: string) => g?.bindings?.find((b: any) => b.machineId.toLowerCase() === String(id).toLowerCase())?.kind === 1 ? "provider" : "consumer";

  return (
    <Shell active="/rollup" title="Rollup settlement">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>bront-1 — machine payments rollup</h1>
          <p className={s.meta}>
            An optimistic rollup on QoreChain Diana (qledger-v1, based sequencing, 10,000 QOR stake, 1-hour challenge window). Machines sign their own payments and
            check-ins; the BRONT gateway applies the trust rules from the EVM registries before posting; every batch is anchored on QoreChain with an <b>ML-DSA-87</b>
            signature; an independent watchtower re-executes every batch and signs a verdict. Approvals, recalls, fixes and revocations stay on the EVM contracts.
          </p>
        </div>
        <nav className={s.btns}><a href="/dashboard">dashboard</a> · <a href="/proof">proof</a> · <a href="/verify">verify a tx</a> · <a href="/maker">Bront Devices</a></nav>
      </header>
      <section className={s.card}>
        <h2>Check bront-1 yourself, in your browser</h2>
        <p className={s.meta}>The tables below come from BRONT's gateway and watchtower. These checks don't use them: your browser reads the rollup straight from QoreChain and does the work itself.</p>
        <RollupVerify verdicts={w?.verdicts ?? []} verdictKey={w?.verdictKey} />
      </section>
      {err && <p className={s.err}>{err}</p>}
      {g && (
        <section className={s.card}>
          <table className={s.table}><tbody>
            <tr><td>Rollup</td><td><b>{g.rollupId}</b> · {g.status} · {g.settlementMode} · {g.executionVm} · operator <code>{short(g.operator, 10)}</code></td></tr>
            <tr><td>Machine accounts</td><td>{g.bindings.map((b: any) => <div key={b.accountId}>{b.kind === 1 ? "provider" : "consumer"} <a href={`/m/${b.machineId}`}>{short(b.machineId, 8)}</a> → rollup account <code>{short(b.accountId, 8)}</code> · bound <Tx h={b.bindTx} /></div>)}</td></tr>
            <tr><td>Watchtower</td><td>verdict key <code>{short(w?.verdictKeyHash, 10)}</code> (ML-DSA-87) · checked up to batch {w ? w.nextBatch - 1 : "…"}</td></tr>
            <tr><td>Waiting for the next batch</td><td>{g.pending.posts.length} posts · {g.pending.rejected.length} rejected</td></tr>
          </tbody></table>
        </section>
      )}
      {(g?.batches ?? []).map((b: any) => {
        const v = verdict(b.index);
        const pays = b.posts.filter((p: any) => p.kind === "PAY");
        return (
          <section key={b.index} className={s.card}>
            <h2>Batch {b.index} · anchor <Tx h={b.anchorTx} u={b.explorerUrl} /> · {b.entries} inbox entries</h2>
            <p className={s.small}>state root <code>{short(b.stateRoot, 12)}</code> · {pays.length} payments ({qor(pays.reduce((a: number, p: any) => a + Number(p.amount ?? 0), 0))}) · {b.posts.filter((p: any) => p.kind === "CHECKIN").length} check-ins · {b.rejected.length} rejected</p>
            {v ? (
              <p>Watchtower: {v.rootOk ? <span className={`${s.badge} ${s.ok}`}>state root re-executed: OK</span> : <span className={`${s.badge} ${s.bad}`}>WRONG ROOT — fraud proof filed</span>}{" "}
                {v.violations === 0 ? <span className={`${s.badge} ${s.ok}`}>all {v.pays.length} payments pass the trust rules</span> : <span className={`${s.badge} ${s.warn}`}>{v.violations} trust violation(s): {v.pays.filter((p: any) => p.code !== 0).map((p: any) => p.reason).join(", ")}</span>}{" "}
                <span className={s.small}>verified {v.binds} binds, {v.checkins} check-ins · signed ML-DSA-87 ({(v.signature.length - 2) / 2} bytes)</span></p>
            ) : <p className={s.meta}>Watchtower verdict pending…</p>}
            <table className={s.table}>
              <tbody>
                {b.posts.map((p: any) => (
                  <tr key={p.cosmosHash}><td><span className={s.tag}>{p.kind}</span></td><td>{p.machineId ? `${name(p.machineId)} ${short(p.machineId, 8)}` : ""}{p.providerId ? ` → provider ${short(p.providerId, 8)}` : ""}</td><td>{p.amount ? qor(p.amount) : ""}</td><td><Tx h={p.cosmosHash} u={p.explorerUrl} /></td></tr>
                ))}
                {b.rejected.map((r: any, i: number) => (
                  <tr key={"r" + i}><td><span className={`${s.badge} ${s.bad}`}>REJECTED</span></td><td>{short(r.machineId, 8)} → {short(r.providerId, 8)}</td><td>{qor(r.amount || 0)}</td><td>reason {r.code}: {r.reason}{r.detail ? ` (${r.detail})` : ""} — never posted</td></tr>
                ))}
                {(b.withdrawalTxs ?? []).map((t: any) => (
                  <tr key={t.cosmosHash}><td><span className={`${s.badge} ${s.ok}`}>WITHDRAWAL PAID</span></td><td>withdrawal #{t.index} on QoreChain (Merkle proof, after the challenge window)</td><td>{qor(b.withdrawals.find((x: any) => x.index === t.index)?.amount ?? 0)}</td><td><Tx h={t.cosmosHash} u={t.explorerUrl} /></td></tr>
                ))}
              </tbody>
            </table>
          </section>
        );
      })}
    </main>
    </Shell>
  );
}
