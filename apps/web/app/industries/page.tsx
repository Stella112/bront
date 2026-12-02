"use client";
// Industry workspaces: how BRONT's real, deployed pieces map onto six industries, what is live on Diana testnet for
// each one today, and what is NOT built. No physical robots, chargers, PLCs or OEM systems are connected to BRONT.
import { useState } from "react";
import { Shell } from "../ui/shell";
import s from "../ui/shell.module.css";
import { C, Square, Circle, Arch, Gate, Half, Plus } from "../ui/shapes";
import { useFeed, isActive } from "@/lib/live";

type Live = { text: string; href: string };
type W = { id: string; name: string; shape: React.ReactNode; problem: string; pieces: string[]; live: Live[]; notBuilt: string[]; category?: string };

const WS: W[] = [
  {
    id: "robotics", name: "Robotics & autonomous fleets", shape: <Gate size={28} color={C.ink} />,
    problem: "Robots run for 10–20 years on firmware signed with classical keys. If one update is forged or one robot is compromised, the fleet needs a shared, revocable record of what may run and who may pay.",
    pieces: ["registerMachine: maker credential (ML-DSA-87) per robot", "approveRelease: 2-of-3 firmware approval (maker, auditor, operator)", "submitAttestation: a fresh on-chain challenge about the exact software running", "revokeMachine: quarantine one unit", "recallRelease + publishFix: stop every unit on bad firmware, ship a sealed fix"],
    live: [{ text: "Recall → sealed fix → machines recover by themselves (recorded 1 Dec)", href: "/security" }, { text: "Fleet trust state, live", href: "/fleet" }, { text: "Try an unapproved update in the Security Lab", href: "/lab" }],
    notBuilt: ["No physical robots are connected. The live machines are software edge nodes on a VPS and a phone page.", "No ROS or robot-controller integration.", "No hardware root of trust (TPM or secure element) on the VPS machines."],
  },
  {
    id: "compute", name: "AI & compute", shape: <Square size={28} color={C.teal} />, category: "COMPUTE",
    problem: "AI agents and compute nodes will buy work from each other automatically. A buyer needs to know that the seller runs approved software, and it should only pay for a correct result.",
    pieces: ["COMPUTE category with provider trust checks (ProviderNotTrusted)", "payService into escrow; confirmDelivery with an ML-DSA-87 receipt", "dispute when the result is wrong; reclaim when no receipt arrives", "bront-1 rollup for cheap, high-volume PAY and CHECKIN"],
    live: [{ text: "agent-1 pays agent-2 to SHA-256 a payload every 15 min, escrow released by receipt", href: "/services" }, { text: "Rollup batches re-executable in your browser", href: "/rollup" }],
    notBuilt: ["The job is a small SHA-256 hash, not GPU inference or a model-serving workload.", "No integration with an AI agent framework or a compute marketplace."],
  },
  {
    id: "manufacturing", name: "Manufacturing", shape: <Half size={28} color={C.mustard} />,
    problem: "A plant runs equipment from many vendors. Each software release needs sign-off from more than one party, and an auditor needs evidence of who approved what, and when.",
    pieces: ["Bront Devices maker ceremony: separate maker, auditor and operator keys registered on-chain", "Release pipeline: build → hash → propose → 2-of-3 approvals; versions only go up", "Sealed fix channel with on-chain publish and per-machine acknowledgement times (fixStats)"],
    live: [{ text: "Maker page: keys, releases, approvals, recalls, advisories", href: "/maker" }, { text: "Refused rollback and refused single-signature approvals", href: "/security" }],
    notBuilt: ["No PLC, SCADA or MES integration.", "No real equipment vendor. Bront Devices is a demo manufacturer run by the BRONT team.", "BRONT records timestamped evidence; it does not make anyone compliant with any regulation."],
  },
  {
    id: "ev", name: "EV & charging", shape: <Circle size={28} color={C.orange} />, category: "CHARGING",
    problem: "Vehicles and chargers will pay each other automatically. A charger should only take payment from a healthy vehicle, and a vehicle should only pay a trusted charger, within a daily limit.",
    pieces: ["CHARGING category registered on-chain", "Two-sided trust: the provider must itself be a trusted machine", "Daily caps, per-payment maximums and a velocity freeze in the spending policy", "Passkey (WebAuthn P-256) second key for phone-class devices"],
    live: [{ text: "Over-cap and per-payment refusals on-chain", href: "/security" }, { text: "Connect a phone as a machine", href: "/machine" }],
    notBuilt: ["No charging station is connected: CHARGING has no registered provider, so a charging payment has no trusted counterparty and reverts.", "No OCPP or vehicle (ISO 15118) integration."],
  },
  {
    id: "agri", name: "Agriculture & energy", shape: <Arch size={28} color={C.olive} />,
    problem: "Field sensors, pumps and grid devices sit unattended for years. Operators need to cut off a compromised unit remotely and cap what any one device can spend.",
    pieces: ["revokeMachine for remote cut-off", "setPolicy: operator-signed daily caps and per-payment maximums", "Operator override for a single emergency payment (single use, expiring)", "Machines keep working unattended: attest, pay, recover"],
    live: [{ text: "Two machines running unattended on a VPS", href: "/fleet" }, { text: "Policy and override transactions in the evidence", href: "/proof" }],
    notBuilt: ["No field sensors, pumps, meters or grid devices are connected.", "No energy-market or metering integration. This workspace only maps the existing BRONT pieces onto the use case."],
  },
  {
    id: "insurance", name: "Cybersecurity & insurance", shape: <Plus size={28} color={C.pink} />,
    problem: "Insurers and security teams need tamper-evident records of incidents: what was recalled, which machines were refused, and how long a fix took. They need this without trusting the operator's word.",
    pieces: ["IncidentFeed: operator-signed incident reports, sealed with ML-KEM-1024 to the insurer and auditor", "Every refusal is a named on-chain revert", "Q-Day drill: an attacker with a stolen classical key moves no value", "In-browser verification of signatures, keys and refusal reasons"],
    live: [{ text: "Insurer view: open sealed incident reports", href: "/insurer" }, { text: "Q-Day drill and refusals by reason", href: "/security" }, { text: "Verify any transaction yourself", href: "/verify" }],
    notBuilt: ["The insurer is a demo role run by the BRONT team, not an insurance company.", "No underwriting, pricing or claims integration."],
  },
];

export default function Industries() {
  const { data: st } = useFeed<any>("/state", 30_000);
  const [tab, setTab] = useState(WS[0].id);
  const w = WS.find((x) => x.id === tab) ?? WS[0];
  const provs = (cat?: string) => (cat && st ? (st.providers ?? []).filter((p: any) => p.category === cat && isActive(p) && p.attestationFresh).length : null);
  return (
    <Shell active="/industries" title="Industries">
      <div className={s.pageHead}>
        <div>
          <h1 className={s.h1}>Industry workspaces</h1>
          <p className={s.lead}>One trust layer, many fleets. Each workspace maps BRONT&apos;s deployed contracts onto an industry, links to what runs on Diana testnet today, and lists plainly what is not built. No physical robots, charging stations or industrial systems are connected to BRONT.</p>
        </div>
      </div>
      <div className={s.tabs} role="tablist" aria-label="Industries">
        {WS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={`${s.tab} ${tab === x.id ? s.tabOn : ""}`} onClick={() => setTab(x.id)}>{x.name}</button>
        ))}
      </div>

      <section className={s.panel} role="tabpanel" aria-label={w.name}>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>{w.shape}<h2 className={s.h1} style={{ fontSize: 26 }}>{w.name}</h2></div>
        <p style={{ maxWidth: 860 }}>{w.problem}</p>
        <div className={s.grid3} style={{ marginTop: 8 }}>
          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>BRONT pieces that apply</h3>
            <ul className={s.list}>{w.pieces.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}><span className={`${s.badge} ${s.bOk}`}>live on testnet now</span></h3>
            <ul className={s.list}>
              {w.live.map((l) => <li key={l.href + l.text}><a href={l.href}>{l.text} →</a></li>)}
              {w.category && <li>{w.category} providers trusted right now: <strong>{provs(w.category) ?? "—"}</strong></li>}
            </ul>
          </div>
          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}><span className={`${s.badge} ${s.bWarn}`}>not built yet</span></h3>
            <ul className={s.list}>{w.notBuilt.map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        </div>
      </section>

      <div className={s.grid3}>
        {WS.map((x) => (
          <button key={x.id} type="button" onClick={() => { setTab(x.id); window.scrollTo({ top: 0, behavior: "smooth" }); }} className={s.panel} style={{ textAlign: "left", cursor: "pointer", font: "inherit", color: "inherit" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "center" }}>{x.shape}<strong>{x.name}</strong></div>
            <p className={s.small} style={{ margin: "8px 0 0" }}>{x.live.length} live links · {x.notBuilt.length} items not built</p>
          </button>
        ))}
      </div>
    </Shell>
  );
}
