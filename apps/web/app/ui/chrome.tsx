"use client";
// Shared nav + footer for the public BRONT pages (landing and dashboard).
import { useState } from "react";
import s from "./bront.module.css";
import { Logo } from "./shapes";

const LINKS = [
  { href: "/", label: "Home" },
  { href: "/dashboard", label: "Control centre" },
  { href: "/industries", label: "Industries" },
  { href: "/lab", label: "Security Lab" },
  { href: "/proof", label: "Proof" },
  { href: "/machine", label: "Use your phone" },
];

export function Nav({ active, cta }: { active: string; cta?: { label: string; short: string; onClick: () => void } }) {
  const [open, setOpen] = useState(false);
  return (
    <header className={s.nav}>
      <div className={s.container}>
        <div className={s.navRow}>
          <a href="/" className={s.logo} aria-label="BRONT home"><Logo /></a>
          <div className={s.navRight}>
            <nav className={s.pill} aria-label="Main">
              {LINKS.map((l) => <a key={l.href} href={l.href} className={active === l.href ? s.active : undefined}>{l.label}</a>)}
            </nav>
            <button className={s.menuBtn} aria-label="Menu" aria-expanded={open} onClick={() => setOpen(!open)}>
              <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden><path d="M2 6h16M2 14h16" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
            </button>
            {cta ? (
              <button type="button" className={s.cta} onClick={cta.onClick}><span className={s.ctaLong}>{cta.label}</span><span className={s.ctaShort}>{cta.short}</span></button>
            ) : (
              <a href={active === "/dashboard" ? "/machine" : "/dashboard"} className={s.cta}><span className={s.ctaLong}>{active === "/dashboard" ? "Join with your phone" : "Open dashboard"}</span><span className={s.ctaShort}>{active === "/dashboard" ? "Join" : "Dashboard"}</span></a>
            )}
          </div>
        </div>
        {open && (
          <nav className={s.mobileMenu} aria-label="Mobile">
            {LINKS.map((l) => <a key={l.href} href={l.href}>{l.label}</a>)}
          </nav>
        )}
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer className={s.footer}>
      <div className={s.container}>
        <div className={s.footTop}>
          <p className={s.footStatement}>BRONT, building a world where every machine that pays can be trusted.</p>
          <p className={s.body} style={{ margin: 0, alignSelf: "end" }}>
            Live on QoreChain Diana testnet. Test tokens only, no real money.<br />
            Bront Devices is a demo manufacturer run by the BRONT team.
          </p>
        </div>
        <div className={s.footCols}>
          <div>
            <h4>Explore</h4>
            <a href="/dashboard">Control centre</a>
            <a href="/lab">Security Lab (try to break it)</a>
            <a href="/industries">Industry workspaces</a>
            <a href="/proof">Proof (every transaction)</a>
            <a href="/maker">Bront Devices</a>
            <a href="/machine">Turn your phone into a machine</a>
          </div>
          <div>
            <h4>Go deeper</h4>
            <a href="/rollup">bront-1 payments rollup</a>
            <a href="/insurer">Insurer view</a>
            <a href="https://github.com/Stella112/bront" target="_blank" rel="noreferrer">Source code ↗</a>
            <a href="https://github.com/Stella112/bront/blob/main/LIMITS.md" target="_blank" rel="noreferrer">Honest limits ↗</a>
          </div>
          <div>
            <h4>Network</h4>
            <a href="https://explore.qore.network" target="_blank" rel="noreferrer">QoreChain explorer ↗</a>
            <a href="https://docs.qorechain.io" target="_blank" rel="noreferrer">QoreChain docs ↗</a>
          </div>
        </div>
        <div className={s.footBottom}>
          <span>BRONT · Machine Trust Network · MIT licence</span>
          <span>Built for the QoreChain Developer Fest, Build Before Q-Day</span>
        </div>
      </div>
    </footer>
  );
}
