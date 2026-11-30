"use client";
// BRONT dashboard — fleet state, releases and one button per demo scenario, live on QoreChain Diana.
// Thin client: all signing happens in the local demo control service (apps/sim/src/control.ts).
import { useCallback, useEffect, useRef, useState } from "react";
import s from "./page.module.css";
import { getLatestRun, getState, runScenario, type Run, type State, type Step } from "@/lib/api";

const short = (h?: string, n = 10) => (h ? `${h.slice(0, n)}…${h.slice(-6)}` : "—");
const age = (sec: number | null) =>
  sec === null ? "never" : sec < 60 ? `${sec}s ago` : sec < 3600 ? `${Math.floor(sec / 60)}m ago` : `${Math.floor(sec / 3600)}h ago`;

/** Older run files (P4 CLI) lack source/scenarios. */
const normalise = (r: Run): Run => ({
  ...r,
  source: r.source ?? "cli",
  scenarios: r.scenarios ?? [...new Set((r.steps ?? []).map((x) => x.scenario))],
  steps: r.steps ?? [],
});

function Outcome({ st }: { st: Step }) {
  if (st.note) return <span className={`${s.badge} ${st.ok ? s.ok : s.bad}`}>{st.note}</span>;
  if (st.status === "success") return <span className={`${s.badge} ${s.ok}`}>success</span>;
  const args = st.errorArgs?.length ? `(${st.errorArgs.join(", ")})` : "";
  return <span className={`${s.badge} ${s.bad}`}>reverted: {st.error}{args}</span>;
}

export default function Page() {
  const [state, setState] = useState<State | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const polling = useRef(false);
  const refresh = useCallback(async () => {
    if (polling.current) return; // never stack polls
    polling.current = true;
    try {
      setState(await getState());
      setErr(null);
    } catch (e) {
      setErr(`Cannot reach the demo control service: ${(e as Error).message}. Start it with: pnpm -C apps/sim control`);
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    refresh();
    getLatestRun().then((r) => setRun(r ? normalise(r) : null)).catch(() => undefined);
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function start(n: number | "all") {
    setRunning(String(n));
    setErr(null);
    try {
      setRun(normalise(await runScenario(n)));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setRunning(null);
      refresh();
    }
  }

  const w = state?.relayer?.window;
  const busy = running !== null || !!state?.busy;

  return (
    <main className={s.wrap}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>BRONT — Machine Trust Network</h1>
          <p className={s.tag}>Trust is built into every machine · QoreChain Diana testnet (EVM chain id 9800)</p>
        </div>
        <div className={s.meta}>
          {state?.relayer ? (
            <>
              relayer <span className="mono">{short(state.relayer.relayer.evm, 8)}</span> · {state.relayer.balanceQOR.toFixed(2)} QOR
              <br />
              EVM window{" "}
              <span className={`${s.badge} ${w?.live && Number(w.remainingTxs) >= 40 ? s.ok : s.warn}`}>
                {w?.live ? `${w.remainingTxs} txs · ${w.remainingBlocks} blocks left` : "closed"}
              </span>
              {w && Number(w.remainingTxs) < 40 && <div>renew: <code>node scripts/dist/window.js renew</code></div>}
            </>
          ) : state ? (
            "relayer offline"
          ) : (
            "loading chain state…"
          )}
        </div>
      </header>

      <div className={s.banner}>
        <b>Robots, the bundle server and installs are SIMULATED.</b> ML-DSA-87 signatures, the on-chain checks (pqcVerify precompile)
        and every transaction are <b>real</b> on QoreChain Diana. Every refusal below is a mined, reverted transaction — not a UI message.
      </div>

      {err && <p className={s.err}>{err}</p>}

      <div className={s.grid}>
        <section className={s.card}>
          <h2>Fleet</h2>
          <table className={s.table}>
            <thead>
              <tr><th>Robot (simulated)</th><th>Firmware</th><th>Attestation</th><th>Status</th><th>Spent today</th><th>Balance</th></tr>
            </thead>
            <tbody>
              {state?.fleet.map((r) => (
                <tr key={r.name}>
                  <td>{r.name}<div className={`${s.hash} mono`}>{short(r.machineId, 8)}</div></td>
                  <td>{r.attestedFirmware ?? "—"}</td>
                  <td>
                    <span className={`${s.badge} ${r.attestationFresh ? s.ok : s.warn}`}>{r.attestationFresh ? "fresh" : "stale"}</span>
                    <div className={s.hash}>{age(r.lastAttestationAgeSec)}</div>
                  </td>
                  <td>{r.revoked ? <span className={`${s.badge} ${s.bad}`}>revoked</span> : <span className={`${s.badge} ${s.ok}`}>active</span>}</td>
                  <td>{r.spentToday} / {r.dailyCap} fUSD</td>
                  <td>{r.balance} fUSD</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className={s.card}>
          <h2>Releases (robot-class/charging-v1 · last approved {state?.lastApproved ?? "none"})</h2>
          <table className={s.table}>
            <thead>
              <tr><th>#</th><th>Version</th><th>ML-DSA approvals (2-of-3)</th><th>Status</th></tr>
            </thead>
            <tbody>
              {state?.releases.map((r) => (
                <tr key={r.id}>
                  <td>{r.id}</td>
                  <td>{r.version}{r.deviceClass !== "robot-class/charging-v1" && <div className={s.hash}>{r.deviceClass}</div>}</td>
                  <td>
                    {["maker", "auditor", "operator"].map((role) => (
                      <span key={role} className={`${s.chip} ${r.approvals.includes(role) ? s.chipOn : ""}`}>{role}</span>
                    ))}
                  </td>
                  <td>
                    <span className={`${s.badge} ${r.status === "approved" ? s.ok : r.status === "revoked" ? s.bad : s.dim}`}>{r.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className={`${s.card} ${s.scenarios}`}>
        <h2>Demo scenarios — each runs live against Diana</h2>
        <div className={s.btns}>
          {state &&
            Object.entries(state.scenarios).map(([n, sc]) => (
              <button key={n} className={s.btn} disabled={busy} onClick={() => start(Number(n))}>
                <span className={s.num}>{n}</span>
                {running === n && <span className={s.spinner} />}
                {sc.title}
                <small>Expected: {sc.expected}</small>
              </button>
            ))}
        </div>
        <button className={`${s.btn} ${s.runAll}`} disabled={busy} onClick={() => start("all")} style={{ width: "100%" }}>
          {running === "all" && <span className={s.spinner} />}Run all 7 scenarios
        </button>
        {busy && <p className={s.status}><span className={s.spinner} />Running on Diana — each step waits for its block (scenario 1 takes 1–2 minutes)…</p>}
      </section>

      {run && (
        <section className={`${s.card} ${s.results}`}>
          <h2>
            Last run ({run.source}, scenario{run.scenarios.length > 1 ? "s" : ""} {run.scenarios.join(", ")}) —{" "}
            <span className={`${s.badge} ${run.allMatched ? s.ok : s.bad}`}>{run.allMatched ? "all outcomes as expected" : "unexpected outcome"}</span>{" "}
            <span className={s.hash}>{new Date(run.finishedAt).toLocaleString()}</span>
          </h2>
          <table className={s.table}>
            <thead>
              <tr><th>#</th><th>Step</th><th>On-chain result (EVM receipt)</th><th>Expected</th><th>Explorer (Testnet, Cosmos hash)</th><th>EVM tx</th></tr>
            </thead>
            <tbody>
              {run.steps.map((st, i) => (
                <tr key={i}>
                  <td>{st.scenario}</td>
                  <td>{st.title}</td>
                  <td><Outcome st={st} /></td>
                  <td>{st.ok ? "✓" : "✗"} {st.note ? "" : st.expected.status === "success" ? "success" : `reverted ${st.expected.error ?? ""}`}</td>
                  <td>{st.explorerUrl ? <a href={st.explorerUrl} target="_blank" rel="noreferrer" className="mono">{short(st.cosmosHash, 8)}</a> : "—"}</td>
                  <td className={`${s.hash} mono`} title={st.evmHash}>{short(st.evmHash, 8)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className={s.note}>
            On explore.qore.network set the network switch to <b>Testnet</b>. A refused EVM call is still a successful Cosmos transaction, so the
            explorer header says “success”; the refusal is the event <code>ethereumTxFailed: execution reverted</code>. This table shows the EVM receipt
            status and the decoded contract error.
          </p>
        </section>
      )}
    </main>
  );
}
