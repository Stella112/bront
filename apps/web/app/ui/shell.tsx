"use client";
// BRONT app shell: sidebar navigation (operate / ecosystem / trust), a top bar with live network status, and the brand
// theme. Pages render inside it; the Security Lab is one section of the product, not the product.
import { useEffect, useState } from "react";
import s from "./shell.module.css";
import { figtree } from "./font";
import { Logo, C } from "./shapes";
import { useFeed } from "@/lib/live";

export const NAV: { label: string; items: { href: string; label: string; color: string }[] }[] = [
  { label: "Operate", items: [
    { href: "/dashboard", label: "Overview", color: C.orange },
    { href: "/fleet", label: "Fleet", color: C.teal },
    { href: "/services", label: "Services & payments", color: C.mustard },
    { href: "/security", label: "Security & recalls", color: C.brick },
    { href: "/rollup", label: "Rollup settlement", color: C.blue },
  ] },
  { label: "Ecosystem", items: [
    { href: "/industries", label: "Industries", color: C.olive },
    { href: "/maker", label: "Maker & releases", color: C.pink },
    { href: "/insurer", label: "Insurer", color: C.teal },
  ] },
  { label: "Trust", items: [
    { href: "/proof", label: "Proof (all txs)", color: C.ink },
    { href: "/verify", label: "Verify a transaction", color: C.ink },
    { href: "/lab", label: "Security Lab", color: C.orange },
    { href: "/machine", label: "Connect a device", color: C.mustard },
  ] },
];

function Side({ active, onNav }: { active: string; onNav?: () => void }) {
  return (
    <aside className={s.side} aria-label="BRONT navigation" onClick={(e) => e.stopPropagation()}>
      <a href="/" className={s.brand} aria-label="BRONT home"><Logo /></a>
      {NAV.map((g) => (
        <nav key={g.label} className={s.group} aria-label={g.label}>
          <div className={s.groupLabel}>{g.label}</div>
          {g.items.map((i) => (
            <a key={i.href} href={i.href} onClick={onNav} className={`${s.link} ${active === i.href ? s.linkOn : ""}`} aria-current={active === i.href ? "page" : undefined}>
              <span className={s.ico} style={{ background: i.color }} aria-hidden />{i.label}
            </a>
          ))}
        </nav>
      ))}
      <div className={s.sideFoot}>
        QoreChain Diana testnet · test tokens only.<br />Bront Devices is a demo manufacturer run by the BRONT team.
      </div>
    </aside>
  );
}

export function Shell({ active, title, children }: { active: string; title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const { data: st, err } = useFeed<any>("/state", 30_000);
  useEffect(() => { document.title = `${title} · BRONT`; }, [title]);
  const w = st?.relayer?.window;
  const relayerOk = w?.live && Number(w.remainingTxs) >= 20;
  return (
    <div className={`${s.app} ${figtree.className}`}>
      <Side active={active} />
      {open && <div className={s.overlay} onClick={() => setOpen(false)}><Side active={active} onNav={() => setOpen(false)} /></div>}
      <div className={s.main}>
        <header className={s.top}>
          <button type="button" className={s.menuBtn} onClick={() => setOpen(true)} aria-label="Open navigation" aria-expanded={open}>☰</button>
          <span className={s.topTitle}>{title}</span>
          <span className={s.chip}><span className={`${s.dot} ${err ? s.dotBad : ""}`} />Diana testnet</span>
          <span className={`${s.chip} ${s.hideSm}`}>{st?.blockTime ? `chain time ${new Date(st.blockTime * 1000).toISOString().slice(11, 16)} UTC` : err ? "network data unavailable" : "loading…"}</span>
          <span className={`${s.chip} ${s.hideSm}`} title="The relayer submits machines' ML-DSA-87-signed actions through a scoped EVM window">
            <span className={`${s.dot} ${w ? (relayerOk ? "" : s.dotWarn) : s.dotWarn}`} />{w ? (w.live ? `relayer window · ${w.remainingTxs} txs left` : "relayer window closed") : "relayer …"}
          </span>
          <a className={s.cta} href="/lab?connect=1">Connect QoreX</a>
        </header>
        <div className={s.content}>{children}</div>
      </div>
    </div>
  );
}
