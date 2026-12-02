"use client";
// BRONT dashboard (public), as a guided test: three numbered steps with one button each, the answer shown right
// under the button, then the live machines, more attacks, a glossary and every technical panel under
// "For technical judges". Thin client: all signing happens server-side (control service) or on the machine itself.
import { useCallback, useEffect, useRef, useState } from "react";
import b from "../ui/bront.module.css";
import o from "../page.module.css";
import { figtree } from "../ui/font";
import { Shell } from "../ui/shell";
import { C } from "../ui/shapes";
import { api, age, CONTROL, short, type Run, type Step } from "@/lib/api";
import WalletPanel from "../wallet";
import { ConnectModal, WalletCard, type QorexAccount } from "../ui/qorex";
import { RecallReplay } from "../ui/replay";
import { VerifyLink } from "../ui/verify";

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
const nice = (label: string) => (/^agent-(\d+)$/.test(label) ? `Node ${label.slice(6)}` : label === "phone" ? "Phone" : label);

type Demo = { id: string; title: string; story: string; expect: string; ok: boolean; good: string };
// The three guided steps, in order.
const STEPS: Demo[] = [
  { id: "agent-pay-now", title: "Let a healthy machine pay", story: "Node 1 is a real computer. It pays Node 2 (another real computer) for a small computing job. Both are healthy, so this should be allowed.", expect: "The payment goes through", ok: true, good: "It worked: the healthy machine was allowed to pay." },
  { id: "attacker-push", title: "Try to install hacked software", story: "Pretend you are a hacker who stole one ordinary password-style key. You try to push new software to all the machines.", expect: "BRONT blocks it", ok: false, good: "BRONT blocked the hacker, as it should." },
  { id: "classical", title: "Steal a key and try to take the money", story: "The same stolen key attacks two wallets: a normal wallet (built weak on purpose, for comparison) and BRONT's wallet.", expect: "Normal wallet is emptied, BRONT's is not", ok: false, good: "The normal wallet lost its money; BRONT refused the same attack." },
];
const MORE: Demo[] = [
  { id: "rollback", title: "Install an old version", story: "Going back to older software can bring old security holes back.", expect: "Blocked", ok: false, good: "Blocked, as it should be." },
  { id: "replay", title: "Replay an old health check", story: "We copy a real machine's earlier proof of health and send it again.", expect: "Blocked", ok: false, good: "Blocked, as it should be." },
  { id: "agent-overspend", title: "A machine overspends", story: "Node 1 tries to pay more than it is allowed in one payment.", expect: "Blocked", ok: false, good: "Blocked, as it should be." },
  { id: "agent-override", title: "Operator allows one big payment", story: "For an emergency, the operator signs a one-time permission for one payment over the limit.", expect: "Goes through, once", ok: true, good: "It went through once, as it should." },
];
const ALL = [...STEPS, ...MORE];

function Outcome({ d, run }: { d: Demo; run: Run }) {
  return (
    <div className={b.outcome}>
      <div className={run.allMatched ? b.verdictOk : b.verdictBad}>{run.allMatched ? `✓ ${d.good}` : "Something unexpected happened. Details below."}</div>
      <ol>
        {run.steps.map((x: Step, i) => (
          <li key={i}>
            {x.title}: {x.note ? x.note : x.status === "success" ? <b style={{ color: "var(--ink)" }}>went through</b> : <><b style={{ color: "var(--bad)" }}>blocked by the blockchain</b>, because {plain(x.error)}</>}
            {x.explorerUrl && <> · <a href={x.explorerUrl} target="_blank" rel="noreferrer">see the proof ↗</a></>}
            {x.evmHash && <> · <VerifyLink hash={x.evmHash}>check it yourself ↗</VerifyLink></>}
          </li>
        ))}
      </ol>
    </div>
  );
}

function Check({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return <li><span className={b.tick} style={{ background: ok ? C.teal : C.orange }}>{ok ? "✓" : "✕"}</span><span style={{ color: ok ? undefined : "var(--bad)" }}>{ok ? yes : no}</span></li>;
}

export default function Lab() {
  const [st, setSt] = useState<any>(null);
  const [results, setResults] = useState<Record<string, Run>>({});
  const [run, setRun] = useState<Run | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [connectOpen, setConnectOpen] = useState(false);
  const [account, setAccount] = useState<QorexAccount | null>(null);
  const polling = useRef(false);

  const refresh = useCallback(async () => {
    if (polling.current) return;
    polling.current = true;
    try {
      setSt(await api(`${CONTROL}/state`));
      setErr(null);
    } catch (e) {
      setErr(`Cannot reach the BRONT service right now: ${(e as Error).message}`);
    } finally {
      polling.current = false;
    }
  }, []);

  useEffect(() => {
    try { setToken(localStorage.getItem("bront-admin-token") ?? ""); } catch { /* private mode */ }
    // like other QoreChain dApps: offer QoreX once on the first visit; "Browse without a wallet" closes it
    try { if (!localStorage.getItem("bront-connect-seen")) { setConnectOpen(true); localStorage.setItem("bront-connect-seen", "1"); } } catch { /* ignore */ }
    try { if (new URLSearchParams(window.location.search).get("connect")) setConnectOpen(true); } catch { /* ignore */ }
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  async function act(name: string, path: string, body?: unknown, admin = false) {
    setRunning(name);
    setErr(null);
    try {
      const r = await api(`${CONTROL}${path}`, { method: "POST", body: JSON.stringify(body ?? {}), admin });
      if (r?.steps) { setRun(r); setResults((m) => ({ ...m, [name]: r })); }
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
  const pending = (st?.machines ?? []).filter((m: any) => m.status === "pending");
  const recalls = (st?.releases ?? []).filter((r: any) => r.recall?.done);
  const stopped = live.filter((m: any) => m.stoppedByRecall);
  const lastRun: Run | null = run ?? st?.runs?.[0] ?? null;

  const runButton = (d: Demo, small = false) => (
    <button className={`${b.runBtn} ${small ? b.runSmall : ""}`} disabled={busy} onClick={() => act(d.id, `/demo/${d.id}`)}>
      {running === d.id ? <><span className={b.spinner} /> Running on the blockchain…</> : results[d.id] ? "Run again" : small ? "Try it" : "Run this step"}
    </button>
  );
  const waitNote = (d: Demo) =>
    running === d.id ? <span className={b.muted} style={{ fontSize: 14 }}>This takes 10 to 60 seconds. Keep this page open.</span>
      : busy ? <span className={b.muted} style={{ fontSize: 14 }}>Wait for the running step to finish.</span> : null;

  return (
    <Shell active="/lab" title="Security Lab">
    <div className={`${b.root} ${figtree.className}`} style={{ minHeight: 0, background: "transparent" }}>
      <ConnectModal open={connectOpen} onClose={() => setConnectOpen(false)} onConnected={setAccount} />
      <main style={{ padding: 0 }}>
        <div className={b.dashHead} style={{ paddingTop: 4 }}>
          <span className={b.eyebrow} style={{ justifySelf: "start" }}><span className={`${b.dot} ${b.live}`} />Security Lab · live on QoreChain testnet · test money only</span>
          <h1 className={b.h1} style={{ fontSize: "clamp(34px, 4.5vw, 56px)" }}>Try to break BRONT.</h1>
          <p className={b.body} style={{ margin: 0, maxWidth: 720, fontSize: 18 }}>
            The Lab proves the product works: every test here runs a real transaction against the same contracts the live fleet uses
            (see the <a href="/dashboard">overview</a>). BRONT lets a machine pay only while it can prove it is authorized: approved software, a fresh health proof, not recalled or switched off, and within its budget. Start with the three buttons below,
            in order. Each one does something real on the blockchain and tells you, right under the button, what happened.
            Nothing to install and nothing to sign in to.
          </p>
        </div>

        {account ? (
          <div id="your-wallet">
            <WalletCard account={account} onDisconnect={() => setAccount(null)} providerNative={agents.find((x) => x.machine === "agent-2")?.kem?.account}
              wallet={st?.contracts?.MachineWallet} agentMachineId={agents.find((x) => x.machine === "agent-1")?.machineId} />
          </div>
        ) : (
          <div className={b.step} style={{ marginTop: 28, gridTemplateColumns: "1fr auto", alignItems: "center" }}>
            <div>
              <h2 className={b.stepTitle} style={{ margin: 0 }}>Test with your own wallet</h2>
              <p className={b.body} style={{ margin: "6px 0 0" }}>Connect QoreX to pay a BRONT machine and try to hack BRONT from your own wallet. No wallet? The 3 steps below need none.</p>
            </div>
            <button className={b.runBtn} onClick={() => setConnectOpen(true)}>Connect QoreX</button>
          </div>
        )}

        {err && <p className={b.err}>{err}</p>}

        <div className={b.steps}>
          {STEPS.map((d, i) => (
            <article key={d.id} className={b.step}>
              <span className={`${b.stepNum} ${results[d.id]?.allMatched ? b.stepDone : ""}`}>{results[d.id]?.allMatched ? "✓" : i + 1}</span>
              <div>
                <h2 className={b.stepTitle}>{d.title}</h2>
                <p className={b.body} style={{ margin: 0 }}>{d.story}</p>
                <p style={{ margin: "10px 0 0", fontSize: 15 }}><b style={{ fontWeight: 600 }}>What should happen:</b> {d.expect}.</p>
                <div className={b.stepActions}>{runButton(d)}{waitNote(d)}</div>
                {results[d.id] && <Outcome d={d} run={results[d.id]} />}
              </div>
            </article>
          ))}
        </div>
        {STEPS.every((d) => results[d.id]?.allMatched) && (
          <p className={b.body} style={{ marginTop: 20, fontSize: 18 }}>
            <b style={{ fontWeight: 600, color: "var(--ink)" }}>That&apos;s the whole idea:</b> authorized machines can pay, and a stolen classical key alone cannot move a machine&apos;s money or approve software.
            Every &quot;see the proof&quot; link opens the real transaction on the QoreChain explorer. &quot;Check it yourself&quot; makes your own browser verify its post-quantum signatures and the chain&apos;s answer, without trusting BRONT&apos;s servers.
          </p>
        )}

        <RecallReplay />

        <div className={b.sectionHead}>
          <div>
            <h2 className={b.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>The machines, right now</h2>
            <p className={b.body} style={{ margin: "8px 0 0" }}>Two real computers run BRONT on a server and pay each other every 15 minutes, with nobody touching them. Green ticks mean the machine is trusted and may pay.</p>
          </div>
        </div>
        {recalls.length > 0 && stopped.length > 0 && (
          <div className={b.banner}>
            <b>Software recall in effect.</b> {stopped.map((m: any) => nice(m.label)).join(", ")} {stopped.length === 1 ? "is" : "are"} stopped from paying until
            {stopped.length === 1 ? " it installs" : " they install"} a newer approved version. <a href="/maker">Read the advisory →</a>
          </div>
        )}
        <div className={b.dashGrid}>
          {!st && !err && <div className={b.mCard}><span className={b.muted}>Loading the machines…</span></div>}
          {live.map((m: any) => {
            const a = agents.find((x) => x.machineId?.toLowerCase() === m.machineId.toLowerCase());
            const isPhone = m.kind !== "agent";
            const neverCheckedIn = m.lastAttestationAgeSec == null && !a;
            if (isPhone && neverCheckedIn) {
              return (
                <article key={m.machineId} className={b.mCard}>
                  <div className={b.mTop}>
                    <div>
                      <div className={b.mName}>Phone</div>
                      <div className={b.muted} style={{ fontSize: 14 }}>A phone that joined as a machine</div>
                    </div>
                    <span className={b.badge} style={{ background: "rgba(24,1,2,.06)" }}>Waiting</span>
                  </div>
                  <p className={b.body} style={{ fontSize: 15 }}>This phone was registered but has not checked in yet, so it cannot pay. That is normal. You can turn your own phone into a machine too.</p>
                  <div className={b.mFoot}><span /><a href="/machine">Use your phone →</a></div>
                </article>
              );
            }
            const approved = a ? !!a.running.approvedOnChain : !!m.attestedFirmware;
            const withinCap = Number(m.spentToday) < Number(m.dailyCap);
            const canPay = approved && m.attestationFresh && !m.revoked && !m.stoppedByRecall && withinCap;
            return (
              <article key={m.machineId} className={b.mCard}>
                <div className={b.mTop}>
                  <div>
                    <div className={b.mName}>{nice(m.label)}</div>
                    <div className={b.muted} style={{ fontSize: 14 }}>{isPhone ? "Phone" : "Server computer"} · {m.role === "provider" ? `sells ${String(m.category ?? "compute").toLowerCase()} jobs` : "buys services"}</div>
                  </div>
                  <span className={`${b.badge} ${canPay ? b.badgeOk : b.badgeBad}`}>{canPay ? "Allowed to pay now" : "Not allowed to pay now"}</span>
                </div>
                <ul className={b.checks}>
                  <Check ok={approved} yes="Runs approved software" no="Runs software nobody approved" />
                  <Check ok={!!m.attestationFresh} yes={`Proved it is healthy ${age(m.lastAttestationAgeSec)}`} no={m.lastAttestationAgeSec == null ? "Has not proved it is healthy yet" : `Last health proof is too old (${age(m.lastAttestationAgeSec)})`} />
                  <Check ok={!m.stoppedByRecall} yes="Its software is not recalled" no="Its software was recalled" />
                  <Check ok={withinCap} yes={`Spent ${m.spentToday} of its ${m.dailyCap} daily limit`} no={`Used its whole daily limit (${m.dailyCap})`} />
                </ul>
                <div className={b.mFoot}>
                  <span>Balance <b style={{ color: "var(--ink)", fontWeight: 500 }}>{m.balance}</b> test dollars · evidence: software measurement, no hardware root of trust</span>
                  <a href={`/m/${m.machineId}`}>History →</a>
                </div>
              </article>
            );
          })}
        </div>

        <div className={b.sectionHead}>
          <div>
            <h2 className={b.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>More attacks to try</h2>
            <p className={b.body} style={{ margin: "8px 0 0" }}>Optional. Same idea: press &quot;Try it&quot; and the answer appears in the card.</p>
          </div>
        </div>
        <div className={b.tries}>
          {MORE.map((d) => (
            <div key={d.id} className={`${b.try} ${b.tryCard}`}>
              <span className={b.tryTitle}>{d.title}</span>
              <p>{d.story}</p>
              <span className={b.expect} style={{ background: d.ok ? "rgba(58,166,138,.16)" : "rgba(241,107,70,.16)", color: d.ok ? C.teal : C.orange }}>Should: {d.expect}</span>
              <div>{runButton(d, true)}</div>
              {running === d.id && <span className={b.muted} style={{ fontSize: 14 }}>Takes 10 to 60 seconds…</span>}
              {results[d.id] && <Outcome d={d} run={results[d.id]} />}
            </div>
          ))}
        </div>

        <div className={b.sectionHead}><h2 className={b.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>Words used here</h2></div>
        <div className={b.gloss}>
          <div><b>Blocked by the blockchain</b><span>The blockchain itself refused the action. It is still recorded, so anyone can check it with the &quot;see the proof&quot; link.</span></div>
          <div><b>Quantum-safe signature</b><span>A digital signature (ML-DSA-87, a NIST post-quantum standard) designed to resist forgery even by quantum computers. Ordinary crypto keys (ECDSA) could be broken by a large enough quantum computer.</span></div>
          <div><b>Health proof</b><span>The machine measures the software it runs and signs the answer to a fresh question from the blockchain.</span></div>
          <div><b>Approved software</b><span>2 of 3 people (maker, auditor, operator) must sign a software version before machines may run it and pay.</span></div>
          <div><b>Recall</b><span>2 of 3 people mark a version unsafe. Every machine running it stops paying at once.</span></div>
          <div><b>Test dollars</b><span>A test token on the testnet. No real money is used anywhere.</span></div>
        </div>

        <details className={b.tech}>
          <summary>For technical judges: contracts, releases, relayer, wallets, admin</summary>
          <div className={o.meta} style={{ textAlign: "left", margin: "4px 0 12px" }}>
            {st?.relayer ? (
              <>
                Relayer <span className="mono">{short(st.relayer.relayer.evm, 8)}</span> · {st.relayer.balanceQOR.toFixed(2)} QOR · EVM window{" "}
                <span className={`${o.badge} ${w?.live && Number(w.remainingTxs) >= 40 ? o.ok : o.warn}`}>{w?.live ? `${w.remainingTxs} txs · ${w.remainingBlocks} blocks left` : "closed"}</span>
              </>
            ) : st ? "relayer offline" : "loading live data…"}
            {" "}· MachineWallet <span className="mono">{short(st?.contracts?.MachineWallet, 8)}</span> (v6) · Diana EVM chain id 9800 · ML-DSA-87 checked by the <code>pqcVerify</code> precompile (0x0A01) · Live agent JSON:{" "}
            <a href="/agents/1/status" target="_blank" rel="noreferrer">/agents/1/status</a>, <a href="/agents/2/status" target="_blank" rel="noreferrer">/agents/2/status</a>
          </div>

          <WalletPanel wallet={st?.contracts?.MachineWallet} agentMachineId={agents.find((x) => x.machine === "agent-1")?.machineId} providerNative={agents.find((x) => x.machine === "agent-2")?.kem?.account} />

          <section className={o.card} style={{ marginTop: 16 }}>
            <h2>Machines (raw)</h2>
            <table className={o.table}>
              <thead><tr><th>Machine</th><th>Running / attested</th><th>Attestation</th><th>Status</th><th>Spent today</th><th>Balance</th><th></th></tr></thead>
              <tbody>
                {registered.map((m: any) => {
                  const a = agents.find((x) => x.machineId?.toLowerCase() === m.machineId.toLowerCase());
                  return (
                    <tr key={m.machineId}>
                      <td>{m.label} <span className={o.chip}>{m.kind === "agent" ? "VPS edge node" : "phone"}</span> <span className={`${o.chip} ${m.role === "provider" ? o.chipOn : ""}`}>{m.role === "provider" ? `${m.category ?? "COMPUTE"} provider` : "consumer"}</span>{m.kemKeyBound && <span className={o.chip} title="ML-KEM-1024 key bound (sealed fixes)">KEM</span>}<div className={`${o.hash} mono`}><a href={`/m/${m.machineId}`}>{short(m.machineId)}</a></div></td>
                      <td>{a ? <>v{a.running.version} <span className={`${o.badge} ${a.running.approvedOnChain ? o.ok : o.bad}`}>{a.running.approvedOnChain ? "approved" : "UNAPPROVED"}</span><div className={`${o.hash} mono`}>{short(a.running.manifestHash)}</div></> : m.attestedFirmware ?? "—"}</td>
                      <td><span className={`${o.badge} ${m.attestationFresh ? o.ok : o.warn}`}>{m.attestationFresh ? "fresh" : "stale"}</span><div className={o.hash}>{age(m.lastAttestationAgeSec)}</div></td>
                      <td>{m.revoked ? <span className={`${o.badge} ${o.bad}`}>revoked</span> : m.stoppedByRecall ? <span className={`${o.badge} ${o.bad}`}>stopped by recall</span> : <span className={`${o.badge} ${o.ok}`}>active</span>}</td>
                      <td>{m.spentToday} / {m.dailyCap} fUSD</td>
                      <td>{m.balance} fUSD</td>
                      <td>{!m.revoked && <button className={o.small} disabled={busy} onClick={() => act("revoke", "/machines/revoke", { machineId: m.machineId }, true)}>revoke (admin)</button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {pending.length > 0 && (
              <>
                <h2 style={{ marginTop: 14 }}>Waiting for the maker</h2>
                {pending.map((m: any) => (
                  <div key={m.machineId} className={o.pending}>
                    <span><b className="mono">{m.shortCode}</b> · {m.kind} · {short(m.machineId)}</span>
                    <button className={o.small} disabled={busy} onClick={() => act("approve", "/approve-registration", { machineId: m.machineId }, true)}>maker approves (ML-DSA-87, admin)</button>
                  </div>
                ))}
              </>
            )}
          </section>

          <div className={o.grid} style={{ marginTop: 16 }}>
            <section className={o.card}>
              <h2>Releases (2-of-3 ML-DSA-87)</h2>
              <table className={o.table}>
                <thead><tr><th>#</th><th>Class</th><th>Version</th><th>Approvals</th><th>Status</th></tr></thead>
                <tbody>
                  {(st?.releases ?? []).slice(0, 10).map((r: any) => (
                    <tr key={r.id}>
                      <td>{r.id}</td>
                      <td className={o.hash}>{r.deviceClass}</td>
                      <td>{r.version}<div className={`${o.hash} mono`}>{short(r.manifestHash)}</div></td>
                      <td>{["maker", "auditor", "operator"].map((role) => <span key={role} className={`${o.chip} ${r.approvals.includes(role) ? o.chipOn : ""}`}>{role}</span>)}</td>
                      <td><span className={`${o.badge} ${r.status === "approved" ? o.ok : r.status === "revoked" || r.status.startsWith("recalled") ? o.bad : o.dim}`}>{r.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className={o.card}>
              <h2>Stolen classical key: control vs BRONT</h2>
              <table className={o.table}>
                <tbody>
                  <tr><td><b>ClassicalMachineWallet</b><div className={o.hash}>DELIBERATELY WEAK control · trusts msg.sender</div></td><td>{st?.classicalWalletFusd ?? "…"} fUSD left</td></tr>
                  <tr><td><b>BRONT MachineWallet v6</b><div className={o.hash}>ML-DSA-87 + category policy + trust checks + escrow + dispute window + velocity freeze + operator co-signed withdrawals</div></td><td>{st ? `${registered.reduce((acc: number, m: any) => acc + (m.balance ?? 0), 0).toFixed(2)} fUSD held for machines` : "…"}</td></tr>
                </tbody>
              </table>
              <p className={o.note}>The same classical key (the relayer&apos;s EVM key, imagine it stolen) owns the weak wallet. Step 3 drains the weak wallet and is refused by BRONT.</p>
              {recalls.length > 0 && <p className={o.note}>Recalls: {recalls.slice(0, 3).map((r: any) => `${r.deviceClass} ${r.version} (#${r.id}, severity ${r.recall.severity}, by ${r.recall.votes.join(" + ")})`).join(" · ")}</p>}
            </section>
          </div>

          {lastRun && (
            <section className={o.card} style={{ marginTop: 16 }}>
              <h2>Last run (raw EVM receipts): {ALL.find((d) => d.id === lastRun.name)?.title ?? lastRun.name}</h2>
              <table className={o.table}>
                <thead><tr><th>Step</th><th>Result</th><th>Expected</th><th>Tx</th></tr></thead>
                <tbody>
                  {lastRun.steps.map((x, i) => (
                    <tr key={i}>
                      <td>{x.title}</td>
                      <td>{x.note ?? (x.status === "success" ? "success" : `reverted: ${x.error}${x.errorArgs?.length ? `(${x.errorArgs.join(", ")})` : ""}`)}</td>
                      <td>{x.expected ? `${x.ok ? "✓" : "✗"} ${x.expected.status}${x.expected.error ? ` ${x.expected.error}` : ""}` : ""}</td>
                      <td>{x.explorerUrl ? <a href={x.explorerUrl} target="_blank" rel="noreferrer" className="mono">{short(x.cosmosHash, 8)}</a> : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className={o.note}>{new Date(lastRun.finishedAt).toLocaleString()}. On the explorer, switch the network to Testnet; a refusal shows as &quot;execution reverted&quot;.</p>
            </section>
          )}

          <section className={o.card} style={{ marginTop: 16 }}>
            <h2>Maker / operator (admin)</h2>
            <p className={o.note}>Approving and revoking machines needs the admin token (on the VPS: /opt/bront/apps/control/control.env). Stored only in this browser.</p>
            <input className={o.input} type="password" placeholder="admin token" value={token} onChange={(e) => saveToken(e.target.value)} />
          </section>
        </details>
      </main>
    </div>
    </Shell>
  );
}
