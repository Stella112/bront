"use client";
// /proof — every BRONT claim as a row with a testnet transaction (change order 10.1). Built by the control service
// from chain events of the v3 contracts plus the relayer's on-chain refusals (decoded revert reason). Public, no login.
import { Fragment, useEffect, useMemo, useState } from "react";
import s from "../page.module.css";
import { api, CONTROL, short } from "@/lib/api";
import { CantCheck, VerifyPanel, isEvmHash, isNativeHash } from "../ui/verify";
// the hash to verify: the EVM hash, or for native-lane rows (rollup) the Cosmos hash
const vh = (r: any): string => isEvmHash(r.evmHash) ? r.evmHash : isNativeHash(r.cosmosHash) ? r.cosmosHash : "";
import { Shell } from "../ui/shell";

interface Row {
  block: number; at: number; evmHash: string; explorerUrl?: string; feature: string; kind: string;
  result: "success" | "reverted"; reason?: string; machineId?: string; detail: string;
}
const FEATURES = ["all", "maker", "release", "recall", "fleet", "attestation", "policy", "payment", "fix", "refusal", "hardware-key", "insurer", "cross-vm", "rollup"];

export default function Proof() {
  const [data, setData] = useState<{ rows: Row[]; total: number; generatedAt: string; contracts: Record<string, string> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [feature, setFeature] = useState("all");
  const [result, setResult] = useState("all");
  const [machine, setMachine] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    const load = () => api(`${CONTROL}/proof?limit=1000`).then((d) => { setData(d); setErr(null); }).catch((e) => setErr((e as Error).message));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  const rows = useMemo(() => (data?.rows ?? []).filter((r) =>
    (feature === "all" || r.feature === feature) && (result === "all" || r.result === result) &&
    (!machine || (r.machineId ?? "").toLowerCase().includes(machine.toLowerCase()))), [data, feature, result, machine]);
  const machines = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.machineId).filter(Boolean))] as string[], [data]);
  const refusals = (data?.rows ?? []).filter((r) => r.result === "reverted").length;

  return (
    <Shell active="/proof" title="Proof">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>BRONT proof</h1>
          <p className={s.meta}>
            Every claim BRONT makes, as a transaction on QoreChain Diana testnet, newest first. {data ? `${data.total} rows · ${refusals} on-chain refusals · ` : ""}
            Refusals are real reverted transactions; on the explorer switch the network to Testnet (a refusal shows <code>ethereumTxFailed</code>).
            Press <b>Verify</b> on any row: your browser checks its ML-DSA-87 signatures and the chain's answer itself, without trusting this list.
            Or re-check everything: <code>pnpm judge</code>.
          </p>
        </div>
        <nav className={s.btns}><a href="/verify">verify a tx</a> · <a href="/dashboard">dashboard</a> · <a href="/maker">Bront Devices</a> · <a href="/machine">phone machine</a></nav>
      </header>

      <section className={s.card}>
        <div className={s.btns}>
          {FEATURES.map((f) => (
            <button key={f} className={`${s.chip} ${feature === f ? s.chipOn : ""}`} onClick={() => setFeature(f)}>{f}</button>
          ))}
        </div>
        <div className={s.btns} style={{ marginTop: 8 }}>
          {["all", "success", "reverted"].map((r) => (
            <button key={r} className={`${s.chip} ${result === r ? s.chipOn : ""}`} onClick={() => setResult(r)}>{r === "reverted" ? "refused (reverted)" : r}</button>
          ))}
          <select className={s.input} value={machine} onChange={(e) => setMachine(e.target.value)}>
            <option value="">all machines</option>
            {machines.map((m) => <option key={m} value={m}>{short(m, 10)}</option>)}
          </select>
        </div>
      </section>

      <section className={s.card}><CantCheck /></section>
      {err && <p className={s.err}>{err}</p>}
      {!data && !err && <p className={s.meta}>Reading the chain… (the first load scans every block since the v3 deployment)</p>}

      <section className={s.card} style={{ overflowX: "auto" }}>
        <table className={s.table}>
          <thead><tr><th>time (UTC)</th><th>feature</th><th>what it proves</th><th>result</th><th>machine</th><th>tx</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <Fragment key={(r.evmHash || (r as any).cosmosHash || "") + r.kind + r.detail + r.at}>
              <tr>
                <td className={s.small}>{r.at ? new Date(r.at * 1000).toISOString().replace("T", " ").slice(0, 19) : `block ${r.block}`}</td>
                <td><span className={s.tag}>{r.feature}</span></td>
                <td>{r.detail}</td>
                <td>{r.result === "success" ? <span className={`${s.badge} ${s.ok}`}>success</span> : <span className={`${s.badge} ${s.bad}`}>reverted: {r.reason}</span>}</td>
                <td className={s.hash}>{r.machineId ? short(r.machineId, 8) : "—"}</td>
                <td className={s.hash}>{r.explorerUrl ? <a href={r.explorerUrl} target="_blank" rel="noreferrer">{short(r.evmHash || (r as any).cosmosHash, 8)}</a> : short(r.evmHash, 8) || "—"}
                  {vh(r) && (
                    <button type="button" className={s.chip} style={{ marginLeft: 6 }} aria-expanded={open === vh(r) + r.kind}
                      onClick={() => setOpen(open === vh(r) + r.kind ? null : vh(r) + r.kind)}>{open === vh(r) + r.kind ? "Hide" : "Verify"}</button>
                  )}</td>
              </tr>
              {open === vh(r) + r.kind && (
                <tr><td colSpan={6}>
                  <VerifyPanel hash={vh(r)} reported={[{ label: "BRONT's label for this row", value: `${r.feature}: ${r.detail}` }, { label: "BRONT's stated result", value: r.result === "success" ? "success" : `reverted ${r.reason ?? ""}` }]} />
                </td></tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </section>
    </main>
    </Shell>
  );
}
