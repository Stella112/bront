"use client";
// /verify?tx=0x… — check any BRONT EVM transaction yourself. Your browser reads the tx from QoreChain's public RPC, rebuilds
// the exact message each ML-DSA-87 signature covers, reads the registered key hash from the contract at that block, and
// verifies the signature locally (@bront/verify). No BRONT server is asked whether it is valid.
import { useEffect, useState } from "react";
import s from "../page.module.css";
import { CantCheck, VerifyPanel } from "../ui/verify";
import { Shell } from "../ui/shell";

const EXAMPLES: [string, string][] = [
  ["a machine pays for a service", "0xaa4c3c4a213e8cdb98bd8768e338aa81102faf1073f920016b47d9340f0c7db7"],
  ["a provider's signed delivery receipt", "0xa3be628a3f1b5c7bffb1a96024ddeaa4da10cc73ca50fb799fcfa29948036b50"],
  ["the maker registers a machine (2 signatures)", "0x4a9a2431c82072bf1cbf46a7cae7973617e6d1f412a82cd60d91c8db5605a11d"],
  ["the maker publishes a sealed fix", "0x96f5eff9f0d6475d3b13befbf42714e3d9951db279415bd0d74221a278782ee8"],
  ["refused: payment over the per-payment limit", "0x29ecd58ed75782f1fa4325941243ad8ca28568fb63cb57229bfb66b97bc61ad4"],
  ["refused: Q-Day attacker with a stolen classical key", "0x05ca4bc1834bd44fb083b29f47fd2d19b85116671a5e34651f5d6f027f469bcd"],
  ["native lane: a bront-1 batch anchored with a hybrid ML-DSA-87 signature", "4D80E7DD2B90AAACA735C72DD3DD7C2ED43737927FEDDD2478A5211FA85DAE59"],
  ["older contract: a MachineWallet v2 refusal", "0x2b623cdc4d1849f83b3110a2fe8dff1aa63b836f459b31005e102c3c58ad0344"],
];
const isHash = (h: string) => /^(0x)?[0-9a-fA-F]{64}$/.test(h);

export default function Verify() {
  const [input, setInput] = useState("");
  const [hash, setHash] = useState("");
  useEffect(() => {
    try {
      const t = new URLSearchParams(window.location.search).get("tx") ?? "";
      if (isHash(t)) { setInput(t); setHash(t); }
    } catch { /* no query */ }
  }, []);
  const go = (h: string) => {
    if (!isHash(h)) return;
    setInput(h); setHash(h);
    try { window.history.replaceState(null, "", `/verify?tx=${h}`); } catch { /* ignore */ }
  };
  return (
    <Shell active="/verify" title="Verify a transaction">
    <main className={s.wrap} style={{ maxWidth: "none", margin: 0, padding: 0 }}>
      <header className={s.header}>
        <div>
          <h1 className={s.title}>Verify it yourself</h1>
          <p className={s.meta}>
            Paste any BRONT transaction from QoreChain Diana testnet. Your browser fetches it from QoreChain's public RPC, rebuilds the exact bytes each
            ML-DSA-87 signature covers, reads the registered key from the contract at that block, and verifies the signature on this device.
            For a refused transaction it replays the call and decodes the chain's own error. A native (Cosmos) hash works too: your browser rebuilds the hybrid sign bytes and verifies the ML-DSA-87 signature against the signer's key registered in x/pqc. Nothing is taken on trust from BRONT's servers.
          </p>
        </div>
        <nav className={s.btns}><a href="/dashboard">dashboard</a> · <a href="/proof">proof</a> · <a href="/rollup">rollup</a></nav>
      </header>
      <section className={s.card}>
        <form onSubmit={(e) => { e.preventDefault(); go(input.trim()); }} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input className={s.input} value={input} onChange={(e) => setInput(e.target.value)} placeholder="0x… EVM hash, or a native (Cosmos) hash" aria-label="Transaction hash"
            style={{ flex: "1 1 260px", minWidth: 0, fontFamily: "ui-monospace, monospace" }} />
          <button className={s.chip} type="submit" disabled={!isHash(input.trim())}>Verify</button>
        </form>
        <p className={s.meta} style={{ marginTop: 10, textAlign: "left" }}>Or try one:</p>
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {EXAMPLES.map(([t, h]) => <li key={h}><button type="button" onClick={() => go(h)} style={{ font: "inherit", background: "none", border: 0, padding: 0, color: "inherit", textDecoration: "underline", cursor: "pointer", textAlign: "left" }}>{t}</button></li>)}
        </ul>
      </section>
      {hash && <section className={s.card}><VerifyPanel hash={hash} /></section>}
      <section className={s.card}>
        <CantCheck />
        <p className={s.meta} style={{ textAlign: "left" }}>Code: <code>packages/verify</code> (tests: <code>pnpm -C packages/verify test</code>, real transactions pass and tampered ones fail).</p>
      </section>
    </main>
    </Shell>
  );
}
