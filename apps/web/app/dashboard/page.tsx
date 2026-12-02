"use client";
// BRONT dashboard (public): live machines in plain language, "try it yourself" attacks that run on-chain, and every
// technical panel kept under "For technical judges". Thin client: all signing happens server-side (control service)
// or on the machine itself.
import { useCallback, useEffect, useRef, useState } from "react";
import b from "../ui/bront.module.css";
import o from "../page.module.css";
import { figtree } from "../ui/font";
import { Nav, Footer } from "../ui/chrome";
import { C } from "../ui/shapes";
import { api, age, CONTROL, short, type Run, type Step } from "@/lib/api";
import WalletPanel from "../wallet";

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

const DEMOS: { id: string; title: string; story: string; expect: string; ok: boolean; color: string }[] = [
  { id: "agent-pay-now", title: "A healthy machine buys a service", story: "Node 1 pays Node 2 for a small computing job. The money waits in escrow until Node 2 proves it did the job.", expect: "Goes through", ok: true, color: C.teal },
  { id: "attacker-push", title: "A hacker pushes fake software", story: "Someone with only an old-style key tries to approve new software for the machines.", expect: "Blocked", ok: false, color: C.orange },
  { id: "rollback", title: "Someone installs an old version", story: "Going back to older software can bring old security holes back.", expect: "Blocked", ok: false, color: C.orange },
  { id: "replay", title: "Someone replays an old health check", story: "We copy a real machine's earlier proof of health from the chain and send it again.", expect: "Blocked", ok: false, color: C.orange },
  { id: "agent-overspend", title: "A machine overspends", story: "Node 1 tries to pay more than it is allowed in one payment.", expect: "Blocked", ok: false, color: C.orange },
  { id: "agent-override", title: "The operator allows one big payment", story: "For an emergency, the operator signs a one-time permission for one payment over the limit.", expect: "Goes through, once", ok: true, color: C.teal },
  { id: "classical", title: "A stolen key: normal wallet vs BRONT", story: "The same stolen old-style key attacks a normal wallet (weak on purpose) and BRONT's wallet.", expect: "Normal wallet emptied, BRONT blocks it", ok: false, color: C.orange },
];

function Tick({ ok }: { ok: boolean }) {
  return <span className={b.tick} style={{ background: ok ? C.teal : C.orange }}>{ok ? "✓" : "✕"}</span>;
}
function Check({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return <li><Tick ok={ok} /><span style={{ color: ok ? undefined : "var(--bad)" }}>{ok ? yes : no}</span></li>;
}
function Result({ st }: { st: Step }) {
  if (st.note) return <span className={b.because}>{st.note}</span>;
  if (st.status === "success") return <span className={`${b.badge} ${b.badgeOk}`} style={{ background: "rgba(58,166,138,.25)", color: "#9fe0c9" }}>Went through</span>;
  return (
    <span>
      <span className={b.badge} style={{ background: "rgba(241,107,70,.25)", color: "#ffb39d" }}>Blocked by the chain</span>{" "}
      <span className={b.because}>because {plain(st.error)}</span>
    </span>
  );
}

export default function Dashboard() {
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
      setTimeout(() => document.getElementById("result")?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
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
    <div className={`${b.root} ${figtree.className}`}>
      <Nav active="/dashboard" />
      <main className={b.container}>
        <div className={b.dashHead}>
          <span className={b.eyebrow} style={{ justifySelf: "start" }}><span className={`${b.dot} ${b.live}`} />Live on QoreChain Diana testnet · updates every 10 seconds</span>
          <h1 className={b.h1} style={{ fontSize: "clamp(36px, 5vw, 60px)" }}>Your machines, live.</h1>
          <p className={b.body} style={{ margin: 0, maxWidth: 680, fontSize: 18 }}>
            A machine may pay only while it runs approved software, has proved its health recently, and has not been switched off.
            Green means it passes; orange means the chain will refuse its payments.
          </p>
        </div>

        {err && <p className={b.err}>{err}</p>}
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
            const approved = a ? !!a.running.approvedOnChain : !!m.attestedFirmware;
            const withinCap = Number(m.spentToday) < Number(m.dailyCap);
            const canPay = approved && m.attestationFresh && !m.revoked && !m.stoppedByRecall && withinCap;
            return (
              <article key={m.machineId} className={b.mCard}>
                <div className={b.mTop}>
                  <div>
                    <div className={b.mName}>{nice(m.label)}</div>
                    <div className={b.muted} style={{ fontSize: 14 }}>{m.kind === "agent" ? "Server computer" : "Phone"} · {m.role === "provider" ? `sells ${String(m.category ?? "compute").toLowerCase()}` : "buys services"}</div>
                  </div>
                  <span className={`${b.badge} ${canPay ? b.badgeOk : b.badgeBad}`}>{canPay ? "Allowed to pay" : "Not allowed to pay"}</span>
                </div>
                <ul className={b.checks}>
                  <Check ok={approved} yes={`Runs approved software${a ? ` (v${a.running.version})` : ""}`} no={a ? "Runs software nobody approved" : "Has not reported its software yet"} />
                  <Check ok={!!m.attestationFresh} yes={`Proved its health ${age(m.lastAttestationAgeSec)}`} no={m.lastAttestationAgeSec == null ? "Has not proved its health yet" : `Health proof is old (${age(m.lastAttestationAgeSec)})`} />
                  <Check ok={!m.stoppedByRecall} yes="Its software is not recalled" no="Its software was recalled" />
                  <Check ok={withinCap} yes={`Spent ${m.spentToday} of ${m.dailyCap} allowed today`} no={`Used its whole limit today (${m.dailyCap})`} />
                </ul>
                <div className={b.mFoot}>
                  <span>Wallet <b style={{ color: "var(--ink)", fontWeight: 500 }}>{m.balance}</b> test dollars</span>
                  <a href={`/m/${m.machineId}`}>Full history →</a>
                </div>
              </article>
            );
          })}
        </div>
        {retired.length > 0 && (
          <p className={b.muted} style={{ fontSize: 14, marginTop: 14 }}>
            {retired.length} older machine record{retired.length > 1 ? "s were" : " was"} switched off (revoked) earlier and can no longer pay: {retired.map((m) => `an older ${nice(m.label)}`).join(", ")}.
          </p>
        )}

        <div className={b.sectionHead}>
          <div>
            <h2 className={b.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>Try it yourself</h2>
            <p className={b.body} style={{ margin: "8px 0 0" }}>Press a card. It runs for real on the blockchain and takes 10 to 60 seconds. Most are attacks that BRONT should block.</p>
          </div>
        </div>
        <div className={b.tries}>
          {DEMOS.map((d) => (
            <button key={d.id} className={b.try} disabled={busy} onClick={() => act(d.id, `/demo/${d.id}`)}>
              <span className={b.tryTitle}>{running === d.id && <><span className={b.spinner} />{" "}</>}{d.title}</span>
              <p>{d.story}</p>
              <span className={b.expect} style={{ background: d.ok ? "rgba(58,166,138,.16)" : "rgba(241,107,70,.16)", color: d.ok ? C.teal : C.orange }}>Should: {d.expect}</span>
            </button>
          ))}
        </div>
        {busy && <p className={b.status}><span className={b.spinner} />Running on the blockchain. Each step waits for a new block…</p>}

        {run && (
          <section id="result" className={b.result}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between" }}>
              <h3 className={b.h3}>Last result: {demoTitle(run.name)}</h3>
              <span className={b.badge} style={{ background: run.allMatched ? "rgba(58,166,138,.25)" : "rgba(241,107,70,.25)", color: run.allMatched ? "#9fe0c9" : "#ffb39d" }}>{run.allMatched ? "BRONT behaved as expected" : "Unexpected result"}</span>
            </div>
            <ol>
              {run.steps.map((x, i) => (
                <li key={i}>
                  <div style={{ marginBottom: 6 }}>{x.title}</div>
                  <Result st={x} />
                  {x.explorerUrl && <div style={{ marginTop: 6, fontSize: 14 }}><a href={x.explorerUrl} target="_blank" rel="noreferrer">See the transaction ↗</a></div>}
                </li>
              ))}
            </ol>
            <p className={b.because} style={{ fontSize: 13, marginBottom: 0 }}>
              {new Date(run.finishedAt).toLocaleString()}. On the explorer, switch the network to Testnet. A blocked action is still a recorded
              transaction; the block shows inside it as &quot;execution reverted&quot;.
            </p>
          </section>
        )}

        <div className={b.sectionHead}><h2 className={b.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>Words used here</h2></div>
        <div className={b.gloss}>
          <div><b>Quantum-safe signature</b><span>A digital signature (ML-DSA-87) that future quantum computers cannot forge. Normal crypto wallets use keys that they could.</span></div>
          <div><b>Health check</b><span>The machine measures the software it runs and signs the answer to a fresh question from the chain.</span></div>
          <div><b>Recall</b><span>2 of 3 people mark a software version as unsafe. Every machine running it stops paying right away.</span></div>
          <div><b>Revoke</b><span>The operator switches one machine off for good.</span></div>
          <div><b>Escrow</b><span>The payment is held until the seller proves it delivered.</span></div>
          <div><b>Test dollars (fUSD)</b><span>A test token on the testnet. No real money is used anywhere.</span></div>
        </div>

        <details className={b.tech}>
          <summary>For technical judges: contracts, releases, relayer, wallets, admin</summary>
          <div className={o.meta} style={{ textAlign: "left", margin: "4px 0 12px" }}>
            {st?.relayer ? (
              <>
                Relayer <span className="mono">{short(st.relayer.relayer.evm, 8)}</span> · {st.relayer.balanceQOR.toFixed(2)} QOR · EVM window{" "}
                <span className={`${o.badge} ${w?.live && Number(w.remainingTxs) >= 40 ? o.ok : o.warn}`}>{w?.live ? `${w.remainingTxs} txs · ${w.remainingBlocks} blocks left` : "closed"}</span>
              </>
            ) : "relayer offline"}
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
                  <tr><td><b>BRONT MachineWallet v6</b><div className={o.hash}>ML-DSA-87 + category policy + trust checks + escrow + dispute window + velocity freeze + operator co-signed withdrawals</div></td><td>{registered.reduce((acc: number, m: any) => acc + (m.balance ?? 0), 0).toFixed(2)} fUSD held for machines</td></tr>
                </tbody>
              </table>
              <p className={o.note}>The same classical key (the relayer&apos;s EVM key, imagine it stolen) owns the weak wallet. &quot;A stolen key&quot; above drains the weak wallet and is refused by BRONT.</p>
              {recalls.length > 0 && <p className={o.note}>Recalls: {recalls.slice(0, 3).map((r: any) => `${r.deviceClass} ${r.version} (#${r.id}, severity ${r.recall.severity}, by ${r.recall.votes.join(" + ")})`).join(" · ")}</p>}
            </section>
          </div>

          {run && (
            <section className={o.card} style={{ marginTop: 16 }}>
              <h2>Last run (raw EVM receipts): {run.name}</h2>
              <table className={o.table}>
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

          <section className={o.card} style={{ marginTop: 16 }}>
            <h2>Maker / operator (admin)</h2>
            <p className={o.note}>Approving and revoking machines needs the admin token (on the VPS: /opt/bront/apps/control/control.env). Stored only in this browser.</p>
            <input className={o.input} type="password" placeholder="admin token" value={token} onChange={(e) => saveToken(e.target.value)} />
          </section>
        </details>
      </main>
      <Footer />
    </div>
  );
}
