"use client";
// BRONT landing page (public). Live numbers come from the control service (/state, /proof), which reads the chain.
import { useEffect, useState } from "react";
import s from "./ui/bront.module.css";
import { figtree } from "./ui/font";
import { Nav, Footer } from "./ui/chrome";
import { Arch, C, Circle, Gate, Half, Pair, Plus, ShapeRow, Square } from "./ui/shapes";
import { api, CONTROL } from "@/lib/api";

interface Row { at: number; feature: string; kind: string; result: string; reason?: string; detail: string; explorerUrl?: string; evmHash: string }

const TX_COLORS = [C.teal, C.brick, C.blue, C.olive, C.orange, C.mustard];
const plainKind = (r: Row) =>
  r.result === "reverted" ? `Blocked: ${r.reason ?? "refused"}` :
  ({ attestation: "Health check passed", payment: "Machine paid a machine", release: "Software approved", recall: "Software recalled", fix: "Sealed fix shipped", fleet: "Machine registered", insurer: "Insurer report filed", policy: "Spending rule set", rollup: "Cheap payment batched", maker: "Maker key registered", "cross-vm": "Written to both lanes" } as Record<string, string>)[r.feature] ?? r.kind;

function HeroScene({ machines, paying }: { machines: number; paying: number }) {
  return (
    <div className={s.heroCard} role="img" aria-label="Three machines checking in with the chain and paying each other">
      {/* ground + sky shapes */}
      <div style={{ position: "absolute", inset: 0, background: `linear-gradient(180deg, ${C.sand} 0%, #e7dccb 100%)` }} />
      <Circle size={220} color={C.mustard} style={{ position: "absolute", right: "7%", top: "-60px", opacity: 0.9 }} />
      <Half size={260} color={C.orange} style={{ position: "absolute", left: "-40px", bottom: "-20px", opacity: 0.85, transform: "rotate(180deg)" }} />
      {/* the chain: a line of blocks */}
      <div style={{ position: "absolute", left: "8%", right: "8%", top: "22%", display: "flex", justifyContent: "space-between", gap: 8 }}>
        {Array.from({ length: 9 }).map((_, i) => <Square key={i} size={22} color={i % 3 === 0 ? C.ink : C.olive} style={{ opacity: i % 3 === 0 ? 1 : 0.45 }} />)}
      </div>
      {/* three machines made of shapes */}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: "14%", display: "flex", justifyContent: "center", alignItems: "flex-end", gap: "clamp(24px, 8vw, 120px)" }}>
        <div className={s.float} style={{ display: "grid", justifyItems: "center", gap: 6 }}>
          <Circle size={54} color={C.teal} />
          <Arch size={96} color={C.teal} />
        </div>
        <div className={s.float2} style={{ display: "grid", justifyItems: "center", gap: 6 }}>
          <Square size={64} color={C.blue} style={{ borderRadius: 16 }} />
          <Gate size={120} color={C.ink} />
        </div>
        <div className={s.float3} style={{ display: "grid", justifyItems: "center", gap: 6 }}>
          <Plus size={44} color={C.pink} />
          <Arch size={84} color={C.brick} />
        </div>
      </div>
      <span className={s.chip} style={{ left: "6%", top: "38%" }}><span className={`${s.dot} ${s.live}`} />Live on QoreChain testnet</span>
      <span className={`${s.chip} ${s.chipRight}`}>Quantum-safe signatures</span>
      <span className={s.chip} style={{ left: "50%", bottom: "5%", transform: "translateX(-50%)" }}>{machines ? `${paying} of ${machines} machines allowed to pay right now` : "Checking the machines…"}</span>
    </div>
  );
}

export default function Landing() {
  const [st, setSt] = useState<any>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    const load = async () => {
      try { setSt(await api(`${CONTROL}/state`)); } catch { /* offline: page still renders */ }
      try {
        const p = await api(`${CONTROL}/proof?limit=40`);
        setTotal(p.total ?? null);
        const seen = new Set<string>();
        setRows((p.rows as Row[]).filter((r) => r.explorerUrl && !seen.has(r.feature + r.result) && seen.add(r.feature + r.result)).slice(0, 8));
      } catch { /* ignore */ }
    };
    load();
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, []);

  const live: any[] = (st?.machines ?? []).filter((m: any) => m.status === "registered" && !m.revoked);
  const paying = live.filter((m) => m.attestationFresh && !m.stoppedByRecall && Number(m.spentToday) < Number(m.dailyCap)).length;

  return (
    <div className={`${s.root} ${figtree.className}`}>
      <Nav active="/" />
      <main>
        <section className={s.container}>
          <div className={s.heroHead}>
            <span className={s.eyebrow}><span className={s.dot} />Machine Trust Network</span>
            <h1 className={s.h1}>Trust is built into<br />every machine.</h1>
          </div>
          <HeroScene machines={live.length} paying={paying} />
          <div className={s.trusted}>
            <span>Built on</span>
            <b>QoreChain</b><b>ML-DSA-87</b><b>ML-KEM-1024</b><b>QoreSeal</b><b>Rollup Kit</b><b>Cross-VM</b>
          </div>
        </section>

        <section className={`${s.section} ${s.container}`}>
          <h2 className={`${s.h2} ${s.center}`}>Let machines pay.<br />Only while they&apos;re trusted.</h2>
          <div className={s.three} style={{ marginTop: 72 }}>
            <div>
              <Pair a={<Square size={26} color={C.blue} />} b={<Square size={26} color={C.pink} />} />
              <h3 className={s.h3}>For makers</h3>
              <p className={s.body}>Ship software only after 2 of 3 people approve it. Recall a bad version across the whole fleet in one move.</p>
            </div>
            <div>
              <Pair a={<Arch size={26} color={C.orange} />} b={<Square size={22} color={C.olive} />} />
              <h3 className={s.h3}>For operators</h3>
              <p className={s.body}>Give every machine a wallet with daily limits. Switch off a hijacked machine instantly, from anywhere.</p>
            </div>
            <div>
              <Pair a={<Circle size={26} color={C.teal} />} b={<Half size={28} color={C.mustard} />} />
              <h3 className={s.h3}>For service providers</h3>
              <p className={s.body}>Sell charging, compute or maps to machines, and get paid only by machines that are provably healthy.</p>
            </div>
          </div>
        </section>

        <section className={`${s.container}`}>
          <h2 className={`${s.h2} ${s.center}`}>A modern platform<br />for machine trust</h2>
          <div className={s.bento}>
            <div className={`${s.tile} ${s.tileTall}`}>
              <div className={s.tileTitle}><Gate size={22} /><h3 className={s.h3}>2-of-3 software approval</h3></div>
              <div className={s.tileArt}>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 44px)", gap: 18, alignItems: "end" }}>
                  <div style={{ display: "grid", justifyItems: "center", gap: 6 }}><Circle size={36} color={C.teal} /><span className={s.muted} style={{ fontSize: 12 }}>maker</span></div>
                  <div style={{ display: "grid", justifyItems: "center", gap: 6 }}><Circle size={36} color={C.teal} /><span className={s.muted} style={{ fontSize: 12 }}>auditor</span></div>
                  <div style={{ display: "grid", justifyItems: "center", gap: 6 }}><Circle size={36} color={C.sand} style={{ border: `2px dashed ${C.olive}` }} /><span className={s.muted} style={{ fontSize: 12 }}>operator</span></div>
                </div>
              </div>
              <p className={`${s.body} ${s.center}`} style={{ margin: 0 }}>One stolen key is not enough to push software to your machines, and an older version cannot be approved again.</p>
            </div>
            <div className={s.tile}>
              <div className={s.tileTitle}><Gate size={22} /><h3 className={s.h3}>Live health checks</h3></div>
              <div className={s.tileArt}>
                <div style={{ display: "flex", gap: 10, alignItems: "end" }}>
                  {[C.olive, C.olive, C.olive, C.teal].map((c, i) => <Square key={i} size={i === 3 ? 48 : 30} color={c} style={{ opacity: i === 3 ? 1 : 0.4 }} />)}
                </div>
              </div>
              <p className={`${s.body} ${s.center}`} style={{ margin: 0 }}>Every 15 minutes each machine proves the exact software it runs.</p>
            </div>
            <div className={s.tile}>
              <div className={s.tileTitle}><Gate size={22} /><h3 className={s.h3}>Pay only when trusted</h3></div>
              <div className={s.tileArt}><div style={{ display: "flex", alignItems: "center", gap: 12 }}><Arch size={46} color={C.teal} /><span style={{ fontSize: 28 }}>→</span><Arch size={46} color={C.brick} /></div></div>
              <p className={`${s.body} ${s.center}`} style={{ margin: 0 }}>Six checks before money moves. Money waits in escrow until the job is done.</p>
            </div>
            <div className={s.tile}>
              <div className={s.tileTitle}><Gate size={22} /><h3 className={s.h3}>Recall in one move</h3></div>
              <div className={s.tileArt}><div style={{ display: "flex", gap: 10 }}>{[0, 1, 2].map((i) => <Arch key={i} size={40} color={C.orange} />)}</div></div>
              <p className={`${s.body} ${s.center}`} style={{ margin: 0 }}>Mark a version unsafe and every machine running it stops paying at once.</p>
            </div>
            <div className={`${s.tile} ${s.tileDark}`}>
              <div className={s.tileTitle}><Gate size={22} color={C.cream} /><h3 className={s.h3}>Sealed fixes</h3></div>
              <div className={s.tileArt}><div style={{ position: "relative" }}><Square size={64} color={C.mustard} style={{ borderRadius: 14 }} /><Circle size={22} color={C.ink} style={{ position: "absolute", left: 21, top: 21 }} /></div></div>
              <p className={`${s.body} ${s.center}`} style={{ margin: 0 }}>The fix is encrypted so only trusted machines can open it. They install it and resume by themselves.</p>
            </div>
            <div className={`${s.tile} ${s.tileWide}`} style={{ minHeight: 260, justifyContent: "center" }}>
              <h3 className={s.h3}>Quantum-safe by design</h3>
              <p className={s.body} style={{ maxWidth: 640 }}>
                Robots, cars and chargers run for 10 to 20 years. The keys protecting them today could be broken by quantum computers in that time.
                Every approval, health check and payment in BRONT carries an ML-DSA-87 signature that the blockchain checks itself, so a stolen or
                broken classical key alone cannot fake any of it. ML-DSA-87 is a NIST post-quantum standard; no signature scheme is proven unbreakable forever.
              </p>
            </div>
          </div>
        </section>

        <section className={`${s.section} ${s.container}`}>
          <h2 className={`${s.h2} ${s.center}`}>Where BRONT fits</h2>
          <div className={s.uses}>
            <div className={`${s.use} ${s.slab}`} style={{ background: C.blue }}>
              <h3 className={s.h3}>Robots<br />&amp; delivery</h3>
              <p>A delivery robot buys a map update or a door unlock, but only while it runs software its maker approved.</p>
            </div>
            <div className={`${s.use} ${s.quarter}`} style={{ background: C.orange, minHeight: 470 }}>
              <h3 className={s.h3}>Charging<br />&amp; energy</h3>
              <p>A charger sells power to vehicles and gets paid from escrow when it proves the charge was delivered.</p>
            </div>
            <div className={`${s.use} ${s.arch}`} style={{ background: C.brick, minHeight: 520 }}>
              <h3 className={s.h3}>Edge<br />&amp; compute</h3>
              <p>Servers pay other servers for jobs. Our two live machines do this every 15 minutes on testnet.</p>
            </div>
            <div className={`${s.use} ${s.slab}`} style={{ background: C.teal, minHeight: 470 }}>
              <h3 className={s.h3}>Insurance<br />&amp; compliance</h3>
              <p>Insurers get sealed incident reports; makers get timestamped evidence of when fixes reached each machine.</p>
            </div>
          </div>
        </section>

        <section className={s.container}>
          <h2 className={`${s.h2} ${s.center}`}>Building a world where<br />every machine can be trusted</h2>
          <div className={s.world}>
            <div className={s.pillCard}>
              <Pair a={<Half size={40} color={C.mustard} />} b={<Circle size={20} color={C.orange} />} />
              <h3 className={s.h3}>Live on QoreChain<br />Diana testnet</h3>
              <a href="/proof" className={s.eyebrow} style={{ textDecoration: "none" }}>See every transaction →</a>
            </div>
            <div className={s.statsCard}>
              <div className={s.stat}><b>{live.length || "–"}</b><span>machines online now</span></div>
              <div className={s.stat}><b>{total ?? "–"}</b><span>transactions you can open</span></div>
              <div className={s.stat}><b>2 of 3</b><span>signatures to approve software</span></div>
              <div className={s.stat}><b>0</b><span>real dollars at risk: test tokens only</span></div>
            </div>
          </div>
        </section>

        <section className={s.section}>
          <h2 className={`${s.h2} ${s.center} ${s.container}`}>Real machines,<br />real transactions</h2>
          <div className={s.strip}>
            {rows.length === 0 && <div className={s.txCard} style={{ background: C.sand }}><span className={s.txTitle}>Loading the latest transactions…</span></div>}
            {rows.map((r, i) => (
              <a key={r.evmHash + i} href={r.explorerUrl} target="_blank" rel="noreferrer" className={s.txCard} style={{ background: r.result === "reverted" ? C.ink : TX_COLORS[i % TX_COLORS.length], color: C.cream }}>
                <span className={s.txTag}>{r.result === "reverted" ? "Refused on-chain" : "Confirmed on-chain"}</span>
                <span className={s.txTitle}>{plainKind(r)}</span>
                <span className={s.txMeta}>{new Date(r.at * 1000).toLocaleString()} · {r.evmHash.slice(0, 10)}… ↗</span>
              </a>
            ))}
          </div>
        </section>

        <section className={`${s.container} ${s.center}`}>
          <h2 className={s.h2}>Try it yourself</h2>
          <div className={s.ctaRow}>
            <span className={s.ctaNote}>Attack the machines, watch BRONT refuse</span>
            <a href="/lab" className={s.cta}>Open the Security Lab</a>
            <a href="/dashboard" className={s.cta}>Open the control centre</a>
          </div>
          <div style={{ marginTop: 96 }}><ShapeRow /></div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
