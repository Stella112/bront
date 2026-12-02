// "Watch a real recall, fix and recovery": BRONT's flagship lifecycle, replayed from transactions already recorded on
// Diana on 1 Dec 2026 (nothing is re-run when the page opens). Every link is a real tx; sources:
//   evidence/recall-demo.jsonl (1-pay-before-recall), evidence/sealed-fix-demo.jsonl (2-recall, 2-pay-after-recall,
//   4-status-after-self-install-agent-1: fixes.history ackFix, txs at 11:41 UTC), evidence/fix-2.1.0-to-2.1.2.json
//   (publishFix txs, publishedAt 09:28:18 UTC), evidence/insurer-incidents.json (kind 1 recall vote, kind 3 refused payment).
import s from "./bront.module.css";
import { VerifyLink } from "./verify";

const X = "https://explore.qore.network/tx/";
type Stage = { title: string; text: string; when: string; links: [string, string][]; tone?: "bad" | "ok" };

const STAGES: Stage[] = [
  { title: "Normal operation", when: "08:52 UTC",
    text: "Node 1 runs approved software v2.1.0. It pays Node 2 for a compute job, checks the result, and Node 2's signed receipt releases the money.",
    links: [["payment", `${X}2A9A80836D1820E82791BEFB55146DC45AA784251D19992AE6555847BA2107F8`]] },
  { title: "A vulnerability is found: v2.1.0 is recalled", when: "09:12 UTC",
    text: "The maker and the auditor each sign the recall with their ML-DSA-87 keys. Two of three roles are needed; one alone cannot do it.",
    links: [["maker signs", `${X}0E956DE0768C47A727E731C88B27AA209920977F8BB366D4F6869A3F3FD4A5CF`], ["auditor signs", `${X}F6E787955B1864907B5AAB4A70C91EF6F7159117D898D1A6270414B68A0BA888`]] },
  { title: "Payments stop at once", when: "09:12 UTC", tone: "bad",
    text: "Node 1's next payment is refused on-chain with ReleaseRecalled, even though its health proof was fresh. No human had to switch anything off.",
    links: [["refused payment", `${X}4655D7D1E966D91C7B75BC65A7E50758BB9D98EFA8393351C849D5369D9C3657`]] },
  { title: "A sealed fix is published", when: "09:28 UTC",
    text: "The fix (v2.1.2) is encrypted with ML-KEM-1024 so only the active, unrevoked machines of that class (plus the auditor) can open it. Maker and auditor sign its publication.",
    links: [["maker signs", `${X}D2AD011C64A68D50F0935FE517B82BEC323F053938BDAECB1D9663CDAFCE8A31`], ["auditor signs", `${X}3E2BCAD672F143F2F412E1D397478326FBA04CD555E7C44ECECC4D2C094E524C`]] },
  { title: "The machine checks and installs the fix itself", when: "09:41 UTC",
    text: "Node 1 opens the envelope with its own key, checks the maker's signature and that the bundle hash equals the approved v2.1.2 manifest, installs it, restarts, and acknowledges on-chain.",
    links: [["install acknowledged", `${X}2B3776C8D58044A1175475153F3933053FBCDC457936B1E8AF714E28DD4AD3C4`]] },
  { title: "Recovered: health proof on v2.1.2, payments resume", when: "e.g. 11:41 UTC", tone: "ok",
    text: "Node 1 proves its health on the new approved version and pays again, every 15 minutes, with nobody touching the server.",
    links: [["health proof", `${X}4A483D059F63E3FD76F9AD34790ADC49AA428B152E46E088DD773C904892144D`], ["payment", `${X}917F8C8E0F7F978BBA9A2AB3DA46B42CB803470B6C0C71C5C7ED14CB7435EA94`]] },
  { title: "The insurer gets sealed incident reports", when: "posted 15:11 UTC",
    text: "The operator posts sealed reports of the recall and the refused payment. Only the insurer and auditor can open them; the time and the linked transaction are public.",
    links: [["recall report", `${X}C76D92E635313656F35F4E453DFA6318D832BD9543516A19C88D05701C75EE65`], ["refusal report", `${X}7F0D8CC628B7FF72B0EEC2906257FB1F6AC321AA2C52E31E4E06D5D2A158F230`]] },
];

export function RecallReplay() {
  return (
    <section style={{ marginTop: 72 }} aria-label="Recall and recovery replay">
      <h2 className={s.h2} style={{ fontSize: "clamp(30px, 4vw, 48px)" }}>Watch a real recall, fix and recovery</h2>
      <p className={s.body} style={{ margin: "8px 0 0", maxWidth: 760 }}>
        This is what BRONT is for. Replayed from transactions recorded on QoreChain testnet on 1 December 2026: <b style={{ fontWeight: 600, color: "var(--ink)" }}>historical evidence, nothing is re-run</b> when you open this page.
        Every link opens the real transaction.
      </p>
      <ol style={{ listStyle: "none", padding: 0, margin: "28px 0 0", display: "grid", gap: 12 }}>
        {STAGES.map((st, i) => (
          <li key={i} className={s.step} style={{ padding: 24 }}>
            <span className={s.stepNum} style={{ width: 44, height: 44, fontSize: 18, background: st.tone === "bad" ? "#c8412b" : st.tone === "ok" ? "#3aa68a" : undefined }}>{i + 1}</span>
            <div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px", alignItems: "baseline" }}>
                <h3 className={s.stepTitle} style={{ fontSize: 21, margin: 0 }}>{st.title}</h3>
                <span className={s.muted} style={{ fontSize: 13 }}>{st.when}</span>
              </div>
              <p className={s.body} style={{ margin: "6px 0 8px", fontSize: 15 }}>{st.text}</p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 14, fontSize: 14 }}>
                {st.links.map(([label, href]) => (
                  <span key={href} style={{ whiteSpace: "nowrap" }}>
                    <a href={href} target="_blank" rel="noreferrer" style={{ color: "var(--orange)" }}>{label} ↗</a>{" "}
                    <VerifyLink hash={"0x" + href.split("/tx/")[1].toLowerCase()}>(check)</VerifyLink>
                  </span>
                ))}
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
