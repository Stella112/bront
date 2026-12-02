"use client";
// /insurer — the DEMO insurer's view (change order 10.4). The insurer is a demo role run by the BRONT team, not a real
// insurance company. Reports are sealed with QoreSeal (ML-KEM-1024) to the insurer and the auditor; their hashes are
// posted on-chain (IncidentFeed) by the operator with ML-DSA-87. This page opens them IN THE BROWSER with the
// insurer's key (seed pasted here, kept only in this tab), checks each envelope against its on-chain hash first,
// and builds a per-machine risk summary. "Try an outsider key" shows that anyone else gets NOT_A_RECIPIENT.
import { useEffect, useMemo, useState } from "react";
import { keccak256, toBytes, type Hex } from "viem";
import { open as openSealed, sealKeysFromSeed, isQoreSealError, type SealKeyPair } from "@qorechain/qoreseal";
import { INCIDENT_SEAL } from "@bront/pq";
import s from "../page.module.css";
import { api, CONTROL, short } from "@/lib/api";
import { Shell } from "../ui/shell";

interface Inc { refTxHash: Hex; kind: string; machineId: string; envelopeHash: Hex; uri: string; postedAt: number; postExplorerUrl: string | null }
interface Opened { inc: Inc; ok: boolean; report?: any; error?: string }

/** Same derivation as scripts/maker/insurer.ts: KEM seed = keccak256(insurerSeed + "|bront-insurer-kem-v1"). */
const kemFromSeed = (seed: string): SealKeyPair => sealKeysFromSeed(toBytes(keccak256(toBytes(seed.trim() + "|bront-insurer-kem-v1"))));

export default function Insurer() {
  const [list, setList] = useState<{ feed: string; insurerKeyHash: string; incidents: Inc[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [seed, setSeed] = useState("");
  const [opened, setOpened] = useState<Opened[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => { api(`${CONTROL}/incidents`).then(setList).catch((e) => setErr((e as Error).message)); }, []);

  async function openAll(keys: SealKeyPair) {
    if (!list) return;
    setBusy(true);
    const out: Opened[] = [];
    for (const inc of list.incidents) {
      try {
        const env = new Uint8Array(await (await fetch(inc.uri)).arrayBuffer());
        if (keccak256(env).toLowerCase() !== inc.envelopeHash.toLowerCase()) { out.push({ inc, ok: false, error: "envelope does not match the on-chain hash — refused" }); continue; }
        const plain = openSealed({ ...INCIDENT_SEAL, envelope: env, keys });
        out.push({ inc, ok: true, report: JSON.parse(new TextDecoder().decode(plain)) });
      } catch (e) {
        out.push({ inc, ok: false, error: isQoreSealError(e) ? e.code : String(e) });
      }
    }
    setOpened(out);
    setBusy(false);
  }

  const outsider = () => { const b = new Uint8Array(32); crypto.getRandomValues(b); return sealKeysFromSeed(b); };

  const risk = useMemo(() => {
    const m: Record<string, Record<string, number>> = {};
    for (const o of opened.filter((x) => x.ok)) {
      const id = o.report.machineId ?? "fleet-wide";
      m[id] ??= {};
      m[id][o.report.event] = (m[id][o.report.event] ?? 0) + 1;
    }
    return m;
  }, [opened]);

  return (
    <Shell active="/insurer" title="Insurer">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Insurer view (demo)</h1>
          <p className={s.meta}><b>A demo insurer role run by the BRONT team, not a real insurance company.</b> Incident reports are sealed with ML-KEM-1024 to the insurer and the auditor; only their hashes and timing are public (IncidentFeed <code>{short(list?.feed, 8)}</code>, insurer key hash <code>{short(list?.insurerKeyHash, 8)}</code>).</p>
        </div>
        <nav className={s.btns}><a href="/">dashboard</a> · <a href="/proof">proof</a> · <a href="/maker">Bront Devices</a></nav>
      </header>
      {err && <p className={s.err}>{err}</p>}

      <section className={s.card}>
        <h2>Open the reports</h2>
        <p className={s.note}>Paste the insurer seed (testnet demo key). It stays in this browser tab; nothing is sent anywhere.</p>
        <input className={s.input} type="password" placeholder="insurer seed (0x…)" value={seed} onChange={(e) => setSeed(e.target.value)} />
        <div className={s.btns} style={{ marginTop: 8 }}>
          <button className={s.btn} disabled={busy || !seed || !list} onClick={() => openAll(kemFromSeed(seed))}>{busy ? "Opening…" : "Open with the insurer key"}</button>
          <button className={s.btn} disabled={busy || !list} onClick={() => openAll(outsider())}>Try an outsider key</button>
        </div>
      </section>

      {Object.keys(risk).length > 0 && (
        <section className={s.card}>
          <h2>Risk summary per machine</h2>
          <table className={s.table}>
            <thead><tr><th>machine</th><th>recalls</th><th>revocations</th><th>refused payments</th><th>fixes</th><th>late fix acks</th></tr></thead>
            <tbody>{Object.entries(risk).map(([id, k]) => (
              <tr key={id}><td className={s.hash}>{id === "fleet-wide" ? id : short(id, 8)}</td><td>{k.RECALL ?? 0}</td><td>{k.REVOCATION ?? 0}</td><td>{k.REFUSED_PAYMENT ?? 0}</td><td>{k.FIX_PUBLISHED ?? 0}</td><td>{k.LATE_FIX_ACK ?? 0}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}

      <section className={s.card} style={{ overflowX: "auto" }}>
        <h2>Reports on-chain ({list?.incidents.length ?? "…"})</h2>
        <table className={s.table}>
          <thead><tr><th>posted</th><th>kind</th><th>machine</th><th>about tx</th><th>post tx</th><th>opened</th></tr></thead>
          <tbody>
            {(list?.incidents ?? []).map((inc) => {
              const o = opened.find((x) => x.inc.refTxHash === inc.refTxHash);
              return (
                <tr key={inc.refTxHash}>
                  <td className={s.small}>{new Date(inc.postedAt * 1000).toISOString().replace("T", " ").slice(0, 19)}</td>
                  <td><span className={s.tag}>{inc.kind}</span></td>
                  <td className={s.hash}>{/^0x0+$/.test(inc.machineId) ? "fleet-wide" : short(inc.machineId, 8)}</td>
                  <td className={s.hash}>{short(inc.refTxHash, 8)}</td>
                  <td className={s.hash}>{inc.postExplorerUrl ? <a href={inc.postExplorerUrl} target="_blank" rel="noreferrer">explorer</a> : "—"}</td>
                  <td>{!o ? "—" : o.ok ? <span className={`${s.badge} ${s.ok}`}>{o.report.detail}</span> : <span className={`${s.badge} ${s.bad}`}>{o.error}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </main>
    </Shell>
  );
}
