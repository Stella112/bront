"use client";
// /maker — Bront Devices, a demo manufacturer run by the BRONT team (not a third-party company) (change order 10.2).
// Public keys and their registration txs, products, every release with approvals, recalls, sealed fixes and security
// advisories — all read from chain by the control service. Machines can request onboarding from /machine.
import { useEffect, useState } from "react";
import s from "../page.module.css";
import { api, CONTROL, short } from "@/lib/api";
import { VerifyLink } from "../ui/verify";
import { Shell } from "../ui/shell";

type Tx = { detail: string; evmHash: string; explorerUrl?: string; at: number };
const Txs = ({ txs }: { txs: Tx[] }) => (
  <ul className={s.small} style={{ margin: "4px 0", paddingLeft: 18 }}>
    {txs.map((t) => <li key={t.evmHash + t.detail}>{t.detail} · {t.explorerUrl ? <a href={t.explorerUrl} target="_blank" rel="noreferrer">{short(t.evmHash, 8)}</a> : short(t.evmHash, 8)} <VerifyLink hash={t.evmHash} /></li>)}
  </ul>
);
const when = (t?: number) => (t ? new Date(t * 1000).toISOString().replace("T", " ").slice(0, 19) + " UTC" : "—");
const dur = (sec: number) => (sec < 120 ? `${sec}s` : sec < 7200 ? `${Math.round(sec / 60)} min` : `${(sec / 3600).toFixed(1)} h`);

export default function Maker() {
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api(`${CONTROL}/maker`).then(setD).catch((e) => setErr((e as Error).message)); }, []);

  return (
    <Shell active="/maker" title="Maker & releases">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Bront Devices</h1>
          <p className={s.meta}><b>A demo manufacturer run by the BRONT team, not a third-party company.</b> Its three role keys (maker, auditor, operator) are ML-DSA-87 keys registered on QoreChain Diana testnet with proof of possession. {d?.maker?.custody}</p>
        </div>
        <nav className={s.btns}><a href="/">dashboard</a> · <a href="/proof">proof</a> · <a href="/machine">onboard a phone machine</a></nav>
      </header>
      {err && <p className={s.err}>{err}</p>}
      {!d && !err && <p className={s.meta}>Reading the chain…</p>}
      {d && (
        <>
          <section className={s.card}>
            <h2>Role keys</h2>
            <table className={s.table}><tbody>
              {Object.entries(d.maker?.roles ?? {}).map(([role, k]: [string, any]) => (
                <tr key={role}><td>{role}</td><td className={s.hash}>{short(k.keyHash, 12)}</td><td className={s.hash}>registration tx {short(k.registerTx, 10)}</td></tr>
              ))}
            </tbody></table>
            <Txs txs={d.keys} />
          </section>

          <section className={s.card}>
            <h2>Security advisories</h2>
            {d.advisories.length === 0 && <p className={s.meta}>None.</p>}
            {d.advisories.map((a: any) => (
              <div key={a.id} className={s.banner} style={{ marginBottom: 10 }}>
                <b>{a.id}</b> · {a.product} {a.affected} · <span className={`${s.badge} ${a.severity === "stop payments" ? s.bad : s.warn}`}>{a.severity}</span> · recalled {when(a.recalledAt)}
                <p>{a.reason} <span className={s.hash}>(keccak256 = on-chain reasonHash {short(a.reasonHash, 8)})</span></p>
                {a.correction && <p className={s.small}><b>Correction published by Bront Devices:</b> {a.correction}</p>}
                <Txs txs={a.recallTxs} />
                {a.fix ? (
                  <p className={s.small}>Fix: sealed {a.fix.fixedRelease} (fix {short(a.fix.fixId, 8)}) published {when(a.fix.publishedAt)} — {a.fix.stats.acks}/{a.fix.stats.recipients} machines installed and acknowledged · recall→publish {dur(a.fix.stats.recallToPublishSec)} · median publish→install {dur(a.fix.stats.medianPublishToAckSec)}</p>
                ) : <p className={s.small}>Remedy: {a.remedy}</p>}
              </div>
            ))}
            <p className={s.note}>BRONT produces timestamped on-chain evidence of recall, fix publication and per-machine install. It does not make anyone compliant with any regulation.</p>
          </section>

          <section className={s.card}>
            <h2>Products</h2>
            <ul>{d.products.map((p: any) => <li key={p.name}><b>{p.name}</b> (<code>{p.deviceClass}</code>): {p.what}</li>)}</ul>
          </section>

          <section className={s.card}>
            <h2>Releases</h2>
            <table className={s.table}>
              <thead><tr><th>#</th><th>product</th><th>version</th><th>manifest</th><th>status</th><th>approvals</th><th>transactions</th></tr></thead>
              <tbody>
                {d.releases.map((r: any) => (
                  <tr key={r.id}>
                    <td>{r.id}</td><td>{r.product}</td><td>{r.version}</td><td className={s.hash}>{short(r.manifestHash, 8)}</td>
                    <td><span className={`${s.badge} ${r.status === "approved" ? s.ok : r.status.startsWith("recalled") ? s.bad : s.dim}`}>{r.status}</span></td>
                    <td>{r.approvals.join(" + ") || "—"}</td>
                    <td><Txs txs={r.txs} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className={s.card}>
            <h2>Sealed fixes (ML-KEM-1024 via QoreSeal)</h2>
            {d.fixes.length === 0 && <p className={s.meta}>None yet.</p>}
            {d.fixes.map((f: any) => (
              <div key={f.fixId}>
                <p>Fix <code>{short(f.fixId, 10)}</code>: release #{f.recalledReleaseId} → #{f.fixedReleaseId}, envelope <code>{short(f.envelopeHash, 8)}</code> (<a href={f.vaultUri}>ciphertext</a>), published {when(f.publishedAt)}</p>
                <p className={s.small}>{f.stats.recipients} recipients · {f.stats.acks} acknowledged · recall→publish {dur(f.stats.recallToPublishSec)} · median publish→install {dur(f.stats.medianPublishToAckSec)}</p>
                <Txs txs={[...f.txs, ...f.acks]} />
              </div>
            ))}
          </section>
        </>
      )}
    </main>
    </Shell>
  );
}
