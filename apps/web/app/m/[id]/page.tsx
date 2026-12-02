"use client";
// /m/<machineId> — machine trust passport (change order 9.5). Public, no login. Read only from chain (via the control
// service) plus the machine's own public /status: maker credential, device class, current release + approvals, last
// attestation, recall and revocation status, provider category, KEM key and hardware key bound, the native account's
// pqcKeyStatus (precompile 0x0A02), today's spend per category, and the last 20 transactions with explorer links.
import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import s from "../../page.module.css";
import { api, age, CONTROL, short } from "@/lib/api";
import { VerifyLink } from "../../ui/verify";
import { Shell } from "../../ui/shell";

const Yes = ({ ok, yes = "yes", no = "no" }: { ok: boolean; yes?: string; no?: string }) => <span className={`${s.badge} ${ok ? s.ok : s.bad}`}>{ok ? yes : no}</span>;

export default function Passport() {
  const { id } = useParams<{ id: string }>();
  const [p, setP] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qr, setQr] = useState("");

  useEffect(() => {
    api(`${CONTROL}/passport/${id}`).then(setP).catch((e) => setErr((e as Error).message));
    QRCode.toDataURL(`${window.location.origin}/m/${id}`, { margin: 1, width: 160 }).then(setQr);
  }, [id]);

  return (
    <Shell active="/fleet" title="Machine passport">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Machine passport</h1>
          <p className={s.meta}><code>{id}</code></p>
        </div>
        {qr && <img src={qr} alt="passport QR" width={120} height={120} />}
      </header>
      <nav className={s.btns}><a href="/">dashboard</a> · <a href="/proof">proof</a> · <a href="/maker">Bront Devices</a></nav>
      {err && <p className={s.err}>{err}</p>}
      {!p && !err && <p className={s.meta}>Reading the chain…</p>}
      {p && (
        <>
          <section className={s.card}>
            <table className={s.table}><tbody>
              <tr><td>Machine</td><td>{p.label ?? "—"} · {p.kind ?? "—"} · {p.role}{p.serviceCategory ? ` (${p.serviceCategory})` : ""}</td></tr>
              <tr><td>Maker credential</td><td><Yes ok={p.makerCredential.active} yes="active" no="inactive" /> {p.makerCredential.maker} · maker key <code>{short(p.makerCredential.makerKeyHash, 8)}</code></td></tr>
              <tr><td>Device class</td><td>{p.deviceClass}</td></tr>
              <tr><td>Revocation</td><td><Yes ok={!p.revoked} yes="not revoked" no="REVOKED" /></td></tr>
              <tr><td>Current release</td><td>{p.release ? <>{p.release.version} (#{p.release.id}) · approvals {p.release.approvals.join(" + ")} · manifest <code>{short(p.release.manifestHash, 8)}</code> · {p.release.blockedByRecall ? <Yes ok={false} no="RECALLED — payments stopped" /> : p.release.recalled ? <span className={`${s.badge} ${s.warn}`}>recalled (advisory)</span> : <Yes ok yes="not recalled" />}</> : "never attested"}</td></tr>
              <tr><td>Last attestation</td><td>{p.attestation.lastAt ? <><Yes ok={p.attestation.fresh} yes="fresh" no="stale" /> {age(p.attestation.ageSec)} · firmware {p.attestation.firmware}</> : "never"}</td></tr>
              <tr><td>ML-KEM-1024 key (sealed fixes)</td><td><Yes ok={p.kemKeyBound} yes="bound" no="not bound" /> {p.kemKeyBound && <code>{short(p.kemKeyHash, 8)}</code>}</td></tr>
              <tr><td>Hardware key (passkey)</td><td><Yes ok={p.hardwareKeyBound} yes="bound — payments need both signatures" no="none" /></td></tr>
              <tr><td>Native account pqcKeyStatus (0x0A02)</td><td>{p.nativeAccountPqcKeyStatus ? <><code>{short(p.nativeAccountPqcKeyStatus.account, 10)}</code> · <Yes ok={p.nativeAccountPqcKeyStatus.registered} yes={`${p.nativeAccountPqcKeyStatus.algorithm} registered`} no="not registered" /> · possession proven: {String(p.nativeAccountPqcKeyStatus.possessionProven)}</> : "—"}</td></tr>
              <tr><td>Balance</td><td>{p.balance} fUSD</td></tr>
            </tbody></table>
          </section>
          <section className={s.card}>
            <h2>Today&apos;s spend per category</h2>
            {p.spendToday.length === 0 ? <p className={s.meta}>No spending policy (providers earn; they do not buy).</p> : (
              <table className={s.table}><thead><tr><th>category</th><th>spent today</th><th>daily cap</th><th>per-payment max</th></tr></thead>
                <tbody>{p.spendToday.map((c: any) => <tr key={c.category}><td>{c.category}</td><td>{c.spentToday} fUSD</td><td>{c.dailyCap} fUSD</td><td>{c.perTxMax} fUSD</td></tr>)}</tbody></table>
            )}
          </section>
          <section className={s.card} style={{ overflowX: "auto" }}>
            <h2>Last {p.txs.length} transactions</h2>
            <table className={s.table}><tbody>
              {p.txs.map((t: any) => (
                <tr key={t.evmHash + t.detail}>
                  <td className={s.small}>{t.at ? new Date(t.at * 1000).toISOString().replace("T", " ").slice(0, 19) : ""}</td>
                  <td><span className={s.tag}>{t.feature}</span></td>
                  <td>{t.detail}</td>
                  <td>{t.result === "success" ? <span className={`${s.badge} ${s.ok}`}>success</span> : <span className={`${s.badge} ${s.bad}`}>reverted: {t.reason}</span>}</td>
                  <td className={s.hash}>{t.explorerUrl ? <a href={t.explorerUrl} target="_blank" rel="noreferrer">{short(t.evmHash, 8)}</a> : short(t.evmHash, 8)} <VerifyLink hash={t.evmHash} /></td>
                </tr>
              ))}
            </tbody></table>
            {p.agentStatus && <p className={s.note}>Live status of this machine: <a href={p.agentStatus}>{p.agentStatus}</a></p>}
          </section>
        </>
      )}
    </main>
    </Shell>
  );
}
