"use client";
// BRONT dashboard: plain-language front page for non-technical visitors, with every technical panel kept under
// "For technical judges". Thin client: all signing happens server-side (control service) or on the machine itself.
import { useCallback, useEffect, useRef, useState } from "react";
import s from "./page.module.css";
import { api, age, CONTROL, short, type Run, type Step } from "@/lib/api";
import WalletPanel from "./wallet";

// Plain-language meaning of each on-chain refusal (error names from contracts/src/*.sol).
const PLAIN: Record<string, string> = {
  NoQuorum: "the update was not approved by 2 of the 3 required people (maker, auditor, operator)",
  InvalidPQSignature: "the quantum-safe signature is fake or does not match",
  WrongKeyHash: "the signature came from the wrong key",
  VersionRollback: "you cannot go back to an older software version",
  ChallengeUsed: "this health check answer was already used once (a replay)",
  ChallengeExpired: "the health check answer came too late",
  OverPerTxMax: "this single payment is bigger than the machine is allowed",
  OverDailyCap: "the machine has hit its spending limit for today",
  MachineFrozen: "the machine was frozen for paying too fast",
  ReleaseRecalled: "the software the machine runs was recalled",
  ProviderNotTrusted: "the machine selling the service is not trusted",
  MachineRevoked: "the machine was switched off by its operator",
  ProviderNotApproved: "the seller is not on this machine's approved list",
  CategoryNotAllowed: "the machine is not allowed to buy this kind of service",
  InsufficientBalance: "the machine does not have enough money",
  FirmwareNotApproved: "the machine runs software nobody approved",
  AttestationStale: "the machine has not proved its health recently",
  HardwareKeyRequired: "the phone's hardware key (passkey) did not sign",
  NonceUsed: "this signed request was already used once",
  Expired: "the signed request expired",
};
const plain = (e?: string) => (e && PLAIN[e]) || (e ? `refused (${e})` : "refused");

function Result({ st }: { st: Step }) {
  if (st.note) return <span className={`${s.badge} ${st.ok === false ? s.bad : s.dim}`}>{st.note}</span>;
  if (st.status === "success") return <span className={`${s.badge} ${s.ok}`}>Went through</span>;
  return (
    <span>
      <span className={`${s.badge} ${s.bad}`}>Blocked by the chain</span> <span className={s.because}>because {plain(st.error)}</span>
    </span>
  );
}

const DEMOS: { id: string; title: string; story: string; expect: string }[] = [
  { id: "agent-pay-now", title: "A healthy machine buys a service", story: "Node 1 pays Node 2 to do a small computing job. The money waits in escrow until Node 2 proves it did the job.", expect: "Goes through" },
  { id: "attacker-push", title: "A hacker pushes fake software", story: "Someone with only an old-style (non quantum-safe) key tries to approve new software for the machines.", expect: "Blocked: not approved by 2 of 3 people" },
  { id: "rollback", title: "Someone installs an old version", story: "Going back to older software can bring old security holes back.", expect: "Blocked: no going back" },
  { id: "replay", title: "Someone replays an old health check", story: "We copy a real machine's earlier proof of health from the chain and send it again.", expect: "Blocked: already used" },
  { id: "agent-overspend", title: "A machine overspends", story: "Node 1 tries to pay more than it is allowed.", expect: "Blocked: over its limit" },
  { id: "agent-override", title: "The operator allows one big payment", story: "For an emergency, the operator signs a one-time permission for one payment over the limit.", expect: "Goes through, once" },
  { id: "classical", title: "A stolen key: normal wallet vs BRONT", story: "The same stolen old-style key attacks a normal wallet (built weak on purpose) and BRONT's wallet.", expect: "Normal wallet emptied, BRONT blocks it" },
];

const nice = (label: string) => (/^agent-(\d+)$/.test(label) ? `Node ${label.slice(6)}` : label === "phone" ? "Phone" : label);

function Check({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return <li className={ok ? s.yes : s.no}>{ok ? "✓" : "✗"} {ok ? yes : no}</li>;
}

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
      setErr(`Cannot reach the BRONT service right now: ${(e as Error).message}`);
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
      document.getElementById("result")?.scrollIntoView({ behavior: "smooth", block: "start" });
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
  const registered: any[] = (st?.machines ?? []).filter((m: any) => m.status === "registered");
  const live = registered.filter((m) => !m.revoked);
  const retired = registered.filter((m) => m.revoked);
  const pending = (st?.machines ?? []).filter((m: any) => m.status === "pending");
  const recalls = (st?.releases ?? []).filter((r: any) => r.recall?.done);
  const stopped = live.filter((m: any) => m.stoppedByRecall);
  const demoTitle = (name: string) => DEMOS.find((d) => d.id === name)?.title ?? name;

  return (
    <main className={s.wrap}>
      <nav className={s.nav}>
        <b className={s.brand}>BRONT</b>
        <a href="/proof">Proof</a>
        <a href="/maker">Maker</a>
        <a href="/machine">Use your phone</a>
        <a href="/rollup">Cheap payments</a>
        <a href="/insurer">Insurer</a>
      </nav>

      <section className={s.hero}>
        <h1 className={s.title}>Machines that can pay, only while they can be trusted.</h1>
        <p className={s.lead}>
          Robots, chargers and computers will soon pay each other for services. BRONT makes sure a machine can only spend money
          while it is <b>running approved software</b>, has <b>proved its health recently</b>, and has <b>not been switched off</b> by its operator.
          Every check is done by the blockchain with <b>quantum-safe signatures</b> (ML-DSA-87), so future quantum computers cannot fake them.
        </p>
        <ol className={s.steps}>
          <li><span className={s.num}>1</span><div><b>People approve the software</b><br />2 of 3 (maker, auditor, operator) must sign each new version.</div></li>
          <li><span className={s.num}>2</span><div><b>The machine proves what it runs</b><br />Every few minutes it answers a fresh question from the chain.</div></li>
          <li><span className={s.num}>3</span><div><b>Only then can it pay</b><br />Within its limits, and only to other trusted machines.</div></li>
        </ol>
        <p className={s.small2}>Live on QoreChain Diana testnet. Every result below is a real blockchain transaction you can open.</p>
      </section>

      {err && <p className={s.err}>{err}</p>}

      {recalls.length > 0 && stopped.length > 0 && (
        <div className={`${s.banner} ${s.bannerBad}`}>
          <b>Software recall in effect.</b> {stopped.map((m: any) => nice(m.label)).join(", ")} {stopped.length === 1 ? "is" : "are"} stopped from paying until
          {stopped.length === 1 ? " it installs" : " they install"} a newer approved version. <a href="/maker">Read the advisory →</a>
        </div>
      )}

      <h2 className={s.h2}>The machines, live</h2>
      <p className={s.sub}>Two real computers on a server, plus any phone that joins. The list updates every 10 seconds.</p>
      <div className={s.machines}>
        {!st && !err && <p className={s.sub}>Loading…</p>}
        {live.map((m: any) => {
          const a = agents.find((x) => x.machineId?.toLowerCase() === m.machineId.toLowerCase());
          const approved = a ? !!a.running.approvedOnChain : !!m.attestedFirmware;
          const withinCap = Number(m.spentToday) < Number(m.dailyCap);
          const canPay = approved && m.attestationFresh && !m.revoked && !m.stoppedByRecall && withinCap;
          return (
            <article key={m.machineId} className={s.machine}>
              <header className={s.mHead}>
                <div>
                  <b>{nice(m.label)}</b> <span className={s.hash}>({m.label})</span>
                  <div className={s.sub}>{m.kind === "agent" ? "Server computer" : "Phone"} · {m.role === "provider" ? `sells ${String(m.category ?? "compute").toLowerCase()}` : "buys services"}</div>
                </div>
                <span className={`${s.badge} ${canPay ? s.ok : s.bad}`}>{canPay ? "Allowed to pay" : "Not allowed to pay"}</span>
              </header>
              <ul className={s.checks}>
                <Check ok={approved} yes={`Runs approved software${a ? ` (v${a.running.version})` : ""}`} no={a ? "Runs software nobody approved" : "Has not reported its software yet"} />
                <Check ok={!!m.attestationFresh} yes={`Proved its health ${age(m.lastAttestationAgeSec)}`} no={m.lastAttestationAgeSec == null ? "Has not proved its health yet" : `Health proof is old (${age(m.lastAttestationAgeSec)})`} />
                <Check ok={!m.stoppedByRecall} yes="Its software is not recalled" no="Its software was recalled" />
                <Check ok={withinCap} yes={`Spent ${m.spentToday} of ${m.dailyCap} allowed today`} no={`Used its whole limit today (${m.dailyCap})`} />
              </ul>
              <div className={s.mFoot}>
                <span>Wallet: <b>{m.balance}</b> test dollars</span>
                <a href={`/m/${m.machineId}`}>Full history →</a>
              </div>
            </article>
          );
        })}
      </div>
      {retired.length > 0 && (
        <p className={s.sub}>{retired.length} older machine record{retired.length > 1 ? "s were" : " was"} switched off (revoked) earlier and can no longer pay: {retired.map((m) => `an older ${nice(m.label)}`).join(", ")}.</p>
      )}

      <h2 className={s.h2}>Try it yourself</h2>
      <p className={s.sub}>Press a button. It runs for real on the blockchain and takes 10 to 60 seconds. Most of these are attacks, and BRONT should block them.</p>
      <div className={s.tries}>
        {DEMOS.map((d) => (
          <button key={d.id} className={s.try} disabled={busy} onClick={() => act(d.id, `/demo/${d.id}`)}>
            <b>{running === d.id && <span className={s.spinner} />}{d.title}</b>
            <span>{d.story}</span>
            <small>What should happen: {d.expect}</small>
          </button>
        ))}
      </div>
      {busy && <p className={s.status}><span className={s.spinner} />Running on the blockchain. Each step waits for a new block…</p>}

      {run && (
        <section id="result" className={`${s.card} ${s.results}`}>
          <h2>
            Last result: {demoTitle(run.name)}{" "}
            <span className={`${s.badge} ${run.allMatched ? s.ok : s.bad}`}>{run.allMatched ? "BRONT behaved as expected" : "Unexpected result"}</span>
          </h2>
          <ol className={s.runSteps}>
            {run.steps.map((x, i) => (
              <li key={i}>
                <div>{x.title}</div>
                <div><Result st={x} /></div>
                {x.explorerUrl && <a href={x.explorerUrl} target="_blank" rel="noreferrer">See the transaction ↗</a>}
              </li>
            ))}
          </ol>
          <p className={s.note}>
            {new Date(run.finishedAt).toLocaleString()}. On the explorer, switch the network to <b>Testnet</b>. A blocked action still shows as a
            recorded transaction; the block shows up in it as <code>execution reverted</code>.
          </p>
        </section>
      )}

      <section className={s.card} style={{ marginTop: 24 }}>
        <h2>Words used here</h2>
        <dl className={s.gloss}>
          <dt>Quantum-safe signature</dt><dd>A digital signature (ML-DSA-87) that future quantum computers cannot forge. Normal crypto wallets use keys that they could.</dd>
          <dt>Health check (attestation)</dt><dd>The machine measures the software it runs and signs the answer to a fresh question from the chain.</dd>
          <dt>Recall</dt><dd>2 of 3 people mark a software version as unsafe. Every machine running it stops paying right away.</dd>
          <dt>Revoke</dt><dd>The operator switches one machine off for good.</dd>
          <dt>Escrow</dt><dd>The payment is held until the seller proves it delivered.</dd>
          <dt>Test dollars (fUSD)</dt><dd>A test token on the testnet. No real money is used anywhere.</dd>
        </dl>
      </section>

      <details className={s.adv}>
        <summary>For technical judges: contracts, releases, relayer, wallets, admin</summary>

        <div className={s.meta2}>
          {st?.relayer ? (
            <>
              Relayer <span className="mono">{short(st.relayer.relayer.evm, 8)}</span> · {st.relayer.balanceQOR.toFixed(2)} QOR · EVM window{" "}
              <span className={`${s.badge} ${w?.live && Number(w.remainingTxs) >= 40 ? s.ok : s.warn}`}>{w?.live ? `${w.remainingTxs} txs · ${w.remainingBlocks} blocks left` : "closed"}</span>
            </>
          ) : "relayer offline"}
          {" "}· Diana EVM chain id 9800 · ML-DSA-87 checked by the <code>pqcVerify</code> precompile (0x0A01) · Live agent JSON:{" "}
          <a href="/agents/1/status" target="_blank" rel="noreferrer">/agents/1/status</a>, <a href="/agents/2/status" target="_blank" rel="noreferrer">/agents/2/status</a>
        </div>

        <WalletPanel wallet={st?.contracts?.MachineWallet} agentMachineId={agents.find((x) => x.machine === "agent-1")?.machineId} providerNative={agents.find((x) => x.machine === "agent-2")?.kem?.account} />

        <section className={s.card} style={{ marginTop: 16 }}>
          <h2>Machines (raw)</h2>
          <table className={s.table}>
            <thead><tr><th>Machine</th><th>Running / attested</th><th>Attestation</th><th>Status</th><th>Spent today</th><th>Balance</th><th></th></tr></thead>
            <tbody>
              {registered.map((m: any) => {
                const a = agents.find((x) => x.machineId?.toLowerCase() === m.machineId.toLowerCase());
                return (
                  <tr key={m.machineId}>
                    <td>{m.label} <span className={s.chip}>{m.kind === "agent" ? "VPS edge node" : "phone"}</span> <span className={`${s.chip} ${m.role === "provider" ? s.chipOn : ""}`}>{m.role === "provider" ? `${m.category ?? "COMPUTE"} provider` : "consumer"}</span>{m.kemKeyBound && <span className={s.chip} title="ML-KEM-1024 key bound (sealed fixes)">KEM</span>}<div className={`${s.hash} mono`}><a href={`/m/${m.machineId}`}>{short(m.machineId)}</a></div></td>
                    <td>{a ? <>v{a.running.version} <span className={`${s.badge} ${a.running.approvedOnChain ? s.ok : s.bad}`}>{a.running.approvedOnChain ? "approved" : "UNAPPROVED"}</span><div className={`${s.hash} mono`}>{short(a.running.manifestHash)}</div></> : m.attestedFirmware ?? "—"}</td>
                    <td><span className={`${s.badge} ${m.attestationFresh ? s.ok : s.warn}`}>{m.attestationFresh ? "fresh" : "stale"}</span><div className={s.hash}>{age(m.lastAttestationAgeSec)}</div></td>
                    <td>{m.revoked ? <span className={`${s.badge} ${s.bad}`}>revoked</span> : m.stoppedByRecall ? <span className={`${s.badge} ${s.bad}`}>stopped by recall</span> : <span className={`${s.badge} ${s.ok}`}>active</span>}</td>
                    <td>{m.spentToday} / {m.dailyCap} fUSD</td>
                    <td>{m.balance} fUSD</td>
                    <td>{!m.revoked && <button className={s.small} disabled={busy} onClick={() => act("revoke", "/machines/revoke", { machineId: m.machineId }, true)}>revoke (admin)</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {pending.length > 0 && (
            <>
              <h2 style={{ marginTop: 14 }}>Waiting for the maker</h2>
              {pending.map((m: any) => (
                <div key={m.machineId} className={s.pending}>
                  <span><b className="mono">{m.shortCode}</b> · {m.kind} · {short(m.machineId)}</span>
                  <button className={s.small} disabled={busy} onClick={() => act("approve", "/approve-registration", { machineId: m.machineId }, true)}>maker approves (ML-DSA-87, admin)</button>
                </div>
              ))}
            </>
          )}
        </section>

        <div className={s.grid} style={{ marginTop: 16 }}>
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
                <tr><td><b>BRONT MachineWallet</b><div className={s.hash}>ML-DSA-87 + category policy + trust checks + escrow + dispute window + velocity freeze</div></td><td>{registered.reduce((acc: number, m: any) => acc + (m.balance ?? 0), 0).toFixed(2)} fUSD held for machines</td></tr>
              </tbody>
            </table>
            <p className={s.note}>The same classical key (the relayer&apos;s EVM key, imagine it stolen) owns the weak wallet. &quot;A stolen key&quot; above drains the weak wallet and is refused by BRONT.</p>
            {recalls.length > 0 && <p className={s.note}>Recalls: {recalls.slice(0, 3).map((r: any) => `${r.deviceClass} ${r.version} (#${r.id}, severity ${r.recall.severity}, by ${r.recall.votes.join(" + ")})`).join(" · ")}</p>}
          </section>
        </div>

        {run && (
          <section className={s.card} style={{ marginTop: 16 }}>
            <h2>Last run (raw EVM receipts): {run.name}</h2>
            <table className={s.table}>
              <thead><tr><th>Step</th><th>Result</th><th>Expected</th><th>Tx</th></tr></thead>
              <tbody>
                {run.steps.map((x, i) => (
                  <tr key={i}>
                    <td>{x.title}</td>
                    <td>{x.note ?? (x.status === "success" ? "success" : `reverted: ${x.error}${x.errorArgs?.length ? `(${x.errorArgs.join(", ")})` : ""}`)}</td>
                    <td>{x.expected ? `${x.ok ? "✓" : "✗"} ${x.expected.status}${x.expected.error ? ` ${x.expected.error}` : ""}` : ""}</td>
                    <td>{x.explorerUrl ? <a href={x.explorerUrl} target="_blank" rel="noreferrer" className="mono">{short(x.cosmosHash, 8)}</a> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        <section className={s.card} style={{ marginTop: 16 }}>
          <h2>Maker / operator (admin)</h2>
          <p className={s.note}>Approving and revoking machines needs the admin token (on the VPS: /opt/bront/apps/control/control.env). Stored only in this browser.</p>
          <input className={s.input} type="password" placeholder="admin token" value={token} onChange={(e) => saveToken(e.target.value)} />
        </section>
      </details>
    </main>
  );
}
