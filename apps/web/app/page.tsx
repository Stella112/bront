"use client";
// BRONT dashboard — real machines (2 VPS agents + phones), releases, refusals, classical-vs-BRONT, live on Diana.
// Thin client: all signing happens server-side (control service) or on the machine itself (phone page).
import { useCallback, useEffect, useRef, useState } from "react";
import s from "./page.module.css";
import { api, age, CONTROL, short, type Run, type Step } from "@/lib/api";
import WalletPanel from "./wallet";

function Outcome({ st }: { st: Step }) {
  if (st.note) return <span className={`${s.badge} ${st.ok === false ? s.bad : s.dim}`}>{st.note}</span>;
  if (st.status === "success") return <span className={`${s.badge} ${s.ok}`}>success</span>;
  const args = st.errorArgs?.length ? `(${st.errorArgs.join(", ")})` : "";
  return <span className={`${s.badge} ${s.bad}`}>reverted: {st.error}{args}</span>;
}

const DEMOS: { id: string; title: string; expected: string }[] = [
  { id: "attacker-push", title: "Attacker with only a classical key pushes a release", expected: "Reverts: NoQuorum · forged approval: InvalidPQSignature" },
  { id: "rollback", title: "Push an older version", expected: "Reverts: VersionRollback" },
  { id: "replay", title: "Replay a real agent attestation (copied from the chain)", expected: "Reverts: ChallengeUsed" },
  { id: "agent-pay-now", title: "Healthy machine (agent-1) buys a compute job from agent-2", expected: "Escrowed, provider receipt releases it" },
  { id: "agent-overspend", title: "Machine (agent-1) exceeds its spending limit", expected: "Reverts: OverPerTxMax or OverDailyCap" },
  { id: "agent-override", title: "Operator override: ONE payment above the limit", expected: "Single-use operator ML-DSA-87 override, payment succeeds" },
  { id: "classical", title: "Stolen classical key: weak wallet vs BRONT", expected: "Weak wallet drained · BRONT: InvalidPQSignature" },
];

export default function Page() {
  const [st, setSt] = useState<any>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      const v = await api(`${CONTROL}/state`);
      setSt(v);
      setErr(null);
      if (!run && v.runs?.length) setRun(v.runs[0]);
    } catch (e) {
      setErr(`Cannot reach the BRONT control service: ${(e as Error).message}`);
    } finally {
      polling.current = false;
    }
  }, [run]);

  useEffect(() => {
    try { setToken(localStorage.getItem("bront-admin-token") ?? ""); } catch { /* private mode */ }
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function act(name: string, path: string, body?: unknown, admin = false) {
    setRunning(name);
    setErr(null);
    try {
      const r = await api(`${CONTROL}${path}`, { method: "POST", body: JSON.stringify(body ?? {}), admin });
      if (r?.steps) setRun(r);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(null);
      refresh();
    }
  }

  const saveToken = (v: string) => { setToken(v); try { localStorage.setItem("bront-admin-token", v); } catch { /* ignore */ } };
  const w = st?.relayer?.window;
  const busy = running !== null || !!st?.busy;
  const agents: any[] = st?.agents ?? [];
  const pending = (st?.machines ?? []).filter((m: any) => m.status === "pending");
  const recalls = (st?.releases ?? []).filter((r: any) => r.recall?.done);
  const stopped = (st?.machines ?? []).filter((m: any) => m.stoppedByRecall && !m.revoked);

  return (
    <main className={s.wrap}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>BRONT — Machine Trust Network</h1>
          <p className={s.tag}>Trust is built into every machine · QoreChain Diana testnet (EVM chain id 9800)</p>
          <p className={s.meta}><a href="/proof">proof (every claim, with tx)</a> · <a href="/maker">Bront Devices (demo maker)</a> · <a href="/insurer">insurer (demo)</a> · <a href="/rollup">bront-1 rollup</a> · <a href="/machine">phone machine</a></p>
        </div>
        <div className={s.meta}>
          {st?.relayer ? (
            <>
              relayer <span className="mono">{short(st.relayer.relayer.evm, 8)}</span> · {st.relayer.balanceQOR.toFixed(2)} QOR
              <br />
              EVM window <span className={`${s.badge} ${w?.live && Number(w.remainingTxs) >= 40 ? s.ok : s.warn}`}>{w?.live ? `${w.remainingTxs} txs · ${w.remainingBlocks} blocks left` : "closed"}</span>
            </>
          ) : st ? "relayer offline" : "loading chain state…"}
        </div>
      </header>

      <div className={s.banner}>
        <b>Real machines:</b> two edge compute nodes on a VPS that hash the software they run and attest to it every 15 minutes, plus any phone that opens{" "}
        <a href="/machine">/machine</a>. Every sensitive action carries an <b>ML-DSA-87</b> signature checked on-chain by the <code>pqcVerify</code> precompile.
        Every refusal below is a mined, reverted transaction — not a UI message.
      </div>

      <WalletPanel wallet={st?.contracts?.MachineWallet} agentMachineId={agents.find((x) => x.machine === "agent-1")?.machineId} providerNative={agents.find((x) => x.machine === "agent-2")?.kem?.account} />

      {err && <p className={s.err}>{err}</p>}

      {recalls.length > 0 && (
        <div className={s.banner} style={{ borderColor: "var(--bad)", background: "rgba(255,93,93,.08)" }}>
          <b style={{ color: "var(--bad)" }}>Recall</b>{" "}
          {recalls.slice(0, 3).map((r: any) => (
            <span key={r.id}>
              {r.deviceClass} {r.version} (release #{r.id}) recalled {r.recall.at ? new Date(r.recall.at * 1000).toISOString().replace("T", " ").slice(0, 16) + " UTC" : ""} by {r.recall.votes.join(" + ")}
              {" "}· severity {r.recall.severity === 2 ? "2 (payments stop)" : "1 (advisory)"} ·{" "}
            </span>
          ))}
          {stopped.length ? <>affected now: <b>{stopped.map((m: any) => m.label).join(", ")}</b> — stopped by recall until they attest a newer approved release.</> : <>no machine is running a recalled release any more.</>}
          {" "}<a href="/maker">advisories + reasons →</a>
        </div>
      )}

      <section className={s.card}>
        <h2>Machines</h2>
        <table className={s.table}>
          <thead><tr><th>Machine</th><th>Running / attested</th><th>Attestation</th><th>Status</th><th>Spent today</th><th>Balance</th><th></th></tr></thead>
          <tbody>
            {(st?.machines ?? []).filter((m: any) => m.status === "registered").map((m: any) => {
              const a = agents.find((x) => x.machineId?.toLowerCase() === m.machineId.toLowerCase());
              return (
                <tr key={m.machineId}>
                  <td>{m.label} <span className={s.chip}>{m.kind === "agent" ? "VPS edge node" : "phone"}</span> <span className={`${s.chip} ${m.role === "provider" ? s.chipOn : ""}`}>{m.role === "provider" ? `${m.category ?? "COMPUTE"} provider` : "consumer"}</span>{m.kemKeyBound && <span className={s.chip} title="ML-KEM-1024 key bound (sealed fixes)">KEM</span>}<div className={`${s.hash} mono`}><a href={`/m/${m.machineId}`}>{short(m.machineId)} · passport</a></div></td>
                  <td>
                    {a ? <>v{a.running.version} <span className={`${s.badge} ${a.running.approvedOnChain ? s.ok : s.bad}`}>{a.running.approvedOnChain ? "approved build" : "UNAPPROVED build"}</span><div className={`${s.hash} mono`}>{short(a.running.manifestHash)}</div></> : m.attestedFirmware ?? "—"}
                  </td>
                  <td><span className={`${s.badge} ${m.attestationFresh ? s.ok : s.warn}`}>{m.attestationFresh ? "fresh" : "stale"}</span><div className={s.hash}>{age(m.lastAttestationAgeSec)}</div></td>
                  <td>{m.revoked ? <span className={`${s.badge} ${s.bad}`}>revoked</span> : m.stoppedByRecall ? <span className={`${s.badge} ${s.bad}`}>stopped by recall</span> : <span className={`${s.badge} ${s.ok}`}>active</span>}</td>
                  <td>{m.spentToday} / {m.dailyCap} fUSD</td>
                  <td>{m.balance} fUSD</td>
                  <td>{!m.revoked && <button className={s.small} disabled={busy} onClick={() => act("revoke", "/machines/revoke", { machineId: m.machineId }, true)}>revoke</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className={s.note}>
          Live agent status (public JSON): <a href="/agents/1/status" target="_blank" rel="noreferrer">/agents/1/status</a> · <a href="/agents/2/status" target="_blank" rel="noreferrer">/agents/2/status</a> · a phone joins at <a href="/machine">/machine</a>
        </p>
        {pending.length > 0 && (
          <>
            <h2 style={{ marginTop: 14 }}>Waiting for the maker</h2>
            {pending.map((m: any) => (
              <div key={m.machineId} className={s.pending}>
                <span><b className="mono">{m.shortCode}</b> · {m.kind} · {short(m.machineId)}</span>
                <button className={s.small} disabled={busy} onClick={() => act("approve", "/approve-registration", { machineId: m.machineId }, true)}>maker approves (ML-DSA-87)</button>
              </div>
            ))}
          </>
        )}
      </section>

      <div className={s.grid}>
        <section className={s.card}>
          <h2>Releases (2-of-3 ML-DSA-87)</h2>
          <table className={s.table}>
            <thead><tr><th>#</th><th>Class</th><th>Version</th><th>Approvals</th><th>Status</th></tr></thead>
            <tbody>
              {(st?.releases ?? []).slice(0, 8).map((r: any) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td className={s.hash}>{r.deviceClass}</td>
                  <td>{r.version}<div className={`${s.hash} mono`}>{short(r.manifestHash)}</div></td>
                  <td>{["maker", "auditor", "operator"].map((role) => <span key={role} className={`${s.chip} ${r.approvals.includes(role) ? s.chipOn : ""}`}>{role}</span>)}</td>
                  <td><span className={`${s.badge} ${r.status === "approved" ? s.ok : r.status === "revoked" || r.status.startsWith("recalled") ? s.bad : s.dim}`}>{r.status}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className={s.card}>
          <h2>Stolen classical key: control vs BRONT</h2>
          <table className={s.table}>
            <tbody>
              <tr><td><b>ClassicalMachineWallet</b><div className={s.hash}>DELIBERATELY WEAK control · trusts msg.sender</div></td><td>{st?.classicalWalletFusd ?? "…"} fUSD left</td></tr>
              <tr><td><b>BRONT MachineWallet</b><div className={s.hash}>ML-DSA-87 + category policy + 6 checks + trusted provider + escrow</div></td><td>{(st?.machines ?? []).reduce((a: number, m: any) => a + (m.balance ?? 0), 0).toFixed(2)} fUSD held for machines</td></tr>
            </tbody>
          </table>
          <p className={s.note}>The same classical key (the relayer&apos;s EVM key, imagine it stolen) owns the weak wallet. Press the button below: it drains the weak wallet, and is refused by BRONT.</p>
        </section>
      </div>

      <section className={`${s.card} ${s.scenarios}`}>
        <h2>Try a refusal — each runs live against Diana</h2>
        <div className={s.btns}>
          {DEMOS.map((d) => (
            <button key={d.id} className={s.btn} disabled={busy} onClick={() => act(d.id, `/demo/${d.id}`)}>
              {running === d.id && <span className={s.spinner} />}
              {d.title}
              <small>Expected: {d.expected}</small>
            </button>
          ))}
        </div>
        {busy && <p className={s.status}><span className={s.spinner} />Running on Diana — each step waits for its block…</p>}
      </section>

      {run && (
        <section className={`${s.card} ${s.results}`}>
          <h2>
            {run.name} — <span className={`${s.badge} ${run.allMatched ? s.ok : s.bad}`}>{run.allMatched ? "outcome as expected" : "unexpected outcome"}</span>{" "}
            <span className={s.hash}>{new Date(run.finishedAt).toLocaleString()}</span>
          </h2>
          <table className={s.table}>
            <thead><tr><th>Step</th><th>On-chain result (EVM receipt)</th><th>Expected</th><th>Explorer (Testnet)</th></tr></thead>
            <tbody>
              {run.steps.map((x, i) => (
                <tr key={i}>
                  <td>{x.title}</td>
                  <td><Outcome st={x} /></td>
                  <td>{x.expected ? `${x.ok ? "✓" : "✗"} ${x.expected.status}${x.expected.error ? ` ${x.expected.error}` : ""}` : ""}</td>
                  <td>{x.explorerUrl ? <a href={x.explorerUrl} target="_blank" rel="noreferrer" className="mono">{short(x.cosmosHash, 8)}</a> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={s.note}>
            On explore.qore.network set the network switch to <b>Testnet</b>. A refused EVM call is still a successful Cosmos transaction, so the explorer
            header says “success”; the refusal is the event <code>ethereumTxFailed: execution reverted</code>. This table shows the EVM receipt and decoded error.
          </p>
        </section>
      )}

      <section className={s.card} style={{ marginTop: 16 }}>
        <h2>Maker / operator (admin)</h2>
        <p className={s.note}>Approving machines and revoking them needs the admin token (on the VPS: /opt/bront/apps/control/control.env). Stored only in this browser.</p>
        <input className={s.input} type="password" placeholder="admin token" value={token} onChange={(e) => saveToken(e.target.value)} />
      </section>
    </main>
  );
}
