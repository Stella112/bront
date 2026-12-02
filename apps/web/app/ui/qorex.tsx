"use client";
// "Connect QoreX" for the public dashboard: a modal (install links or connect), then a "Your wallet" card where a
// visitor does two real things on Diana with their OWN wallet:
//   1. pay a live BRONT machine (agent-2, the compute provider) 0.001 test QOR on the native lane; QoreX adds the
//      hybrid secp256k1 + ML-DSA-87 signature itself;
//   2. try to hack BRONT from their wallet: a forged "lift Node 1's limits" call to MachineWallet signed only by the
//      wallet's classical key. QoreChain refuses it before execution, or MachineWallet reverts it with
//      InvalidPQSignature; either way with the chain's own answer.
// QoreX API (docs.qorechain.io/qorex/dapp-integration): window.qorex.native.enable(chainId), getKey(chainId) ->
// { bech32Address, algo }, signAndBroadcast({ chainId, messages:[{ typeUrl, value: protobuf bytes }], memo, gasLimit })
// -> { txHash, code, shield }; window.qorex.evm is an EIP-1193 provider. User rejection: code 4001.
// Install links: docs.qorechain.io/qorex/browser-extension ("How to access") and docs.qorechain.io/qorex/getting-started.
// The page never sees a key or seed phrase: it only reads the public qor1 address.
import { useEffect, useState } from "react";
import { classifyEvmWindowRejection } from "@qorechain/evm/window";
import { createPublicClient, decodeErrorResult, encodeFunctionData, http, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import s from "./bront.module.css";

const DIANA = "qorechain-diana";
const CHAIN_ID = 9800;
const EVM_RPC = "https://evm-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const EXPLORER = "https://explore.qore.network";
const ML_DSA_87_SIG_BYTES = 4627;

export const INSTALL = {
  chrome: "https://chromewebstore.google.com/detail/qorex/cflpnggbnnifibblifgbeobogdpfjpcg",
  firefox: "https://addons.mozilla.org/firefox/addon/qorex/",
  safari: "https://apps.apple.com/us/app/qorex-wallet/id6794132220",
  ios: "https://apps.apple.com/us/app/qorex-wallet/id6791256626",
  android: "https://play.google.com/store/apps/details?id=network.qore.qorex",
};

const SET_POLICY_ABI = [
  {
    type: "function", name: "setPolicy", stateMutability: "nonpayable", outputs: [],
    inputs: [
      { name: "machineId", type: "bytes32" }, { name: "categories", type: "bytes32[]" }, { name: "dailyCaps", type: "uint256[]" },
      { name: "perTxMax", type: "uint256[]" }, { name: "providers", type: "bytes32[]" }, { name: "operatorPubkey", type: "bytes" },
      { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint256" }, { name: "sig", type: "bytes" },
    ],
  },
  { type: "error", name: "InvalidPQSignature", inputs: [] },
  { type: "error", name: "WrongKeyHash", inputs: [] },
  { type: "error", name: "UnknownMachine", inputs: [] },
  { type: "error", name: "Expired", inputs: [{ name: "deadline", type: "uint256" }] },
  { type: "error", name: "NonceUsed", inputs: [{ name: "keyHash", type: "bytes32" }, { name: "nonce", type: "uint256" }] },
] as const;
const pub = createPublicClient({ transport: http(EVM_RPC) });

const qx = (): any => (typeof window !== "undefined" ? (window as any).qorex : undefined);
const declined = (e: any) => e?.code === 4001 || /reject|denied|declin/i.test(String(e?.message));

async function cosmosHashOf(evmHash: string): Promise<string | undefined> {
  const q = encodeURIComponent(`ethereum_tx.ethereumTxHash='${evmHash}'`);
  for (let i = 0; i < 6; i++) {
    try {
      const j: any = await (await fetch(`${REST}/cosmos/tx/v1beta1/txs?query=${q}&limit=1`)).json();
      if (j.tx_responses?.[0]) return j.tx_responses[0].txhash;
    } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 2000));
  }
  return undefined;
}

export type QorexAccount = { address: string; algo: string; pqcRegistered?: boolean; uqor?: bigint };

/** The modal: install QoreX, or connect it. */
export function ConnectModal({ open, onClose, onConnected }: { open: boolean; onClose: () => void; onConnected: (a: QorexAccount) => void }) {
  const [has, setHas] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setErr(null);
    // QoreX may inject a moment after load
    const check = () => setHas(!!qx()?.native);
    check();
    const t = setTimeout(check, 600);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => { clearTimeout(t); window.removeEventListener("keydown", esc); };
  }, [open, onClose]);
  if (!open) return null;

  async function connect() {
    setBusy(true); setErr(null);
    try {
      const n = qx()?.native;
      if (!n) throw new Error("QoreX was not found in this browser.");
      await n.enable(DIANA);
      const k = await n.getKey(DIANA);
      const acc: QorexAccount = { address: k.bech32Address, algo: k.algo };
      try {
        const sdk = await import("@qorechain/sdk");
        acc.pqcRegistered = (await sdk.fetchPqcStatus({ rest: REST, address: k.bech32Address })).registered;
      } catch { /* status is optional */ }
      try {
        const j: any = await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${k.bech32Address}/by_denom?denom=uqor`)).json();
        acc.uqor = BigInt(j.balance?.amount ?? 0);
      } catch { /* optional */ }
      onConnected(acc);
      onClose();
    } catch (e: any) {
      setErr(declined(e) ? "You declined in QoreX." : `${String(e?.message ?? e).slice(0, 200)}${/chain/i.test(String(e?.message)) ? " Switch QoreX to Testnet (Diana) and try again." : ""}`);
    } finally { setBusy(false); }
  }

  return (
    <div className={s.modalBack} onClick={onClose} role="dialog" aria-modal="true" aria-label="Connect QoreX">
      <div className={s.modal} onClick={(e) => e.stopPropagation()}>
        <button className={s.modalClose} onClick={onClose} aria-label="Close">×</button>
        <svg width="44" height="44" viewBox="0 0 40 40" aria-hidden><rect width="40" height="40" rx="10" fill="#f16b46" /><path d="M10 32V19a10 10 0 0 1 20 0v13h-6V19a4 4 0 1 0-8 0v13Z" fill="#f8f0e3" /></svg>
        <h2>Connect to BRONT</h2>
        <p>QoreX adds the post-quantum ML-DSA-87 signature QoreChain requires. BRONT only reads your public qor1 address: no seed phrase, no sign-up. Testnet only.</p>
        <div style={{ marginTop: 24 }}>
          {has ? (
            <button className={s.btnBig} disabled={busy} onClick={connect}>{busy ? "Check QoreX…" : "Connect QoreX"}</button>
          ) : (
            <a className={s.btnBig} href={INSTALL.chrome} target="_blank" rel="noreferrer">Install QoreX</a>
          )}
          <p className={s.small}>
            {has ? "QoreX will ask you to approve. Use the Testnet (Diana) network." : <>
              Computer: <a href={INSTALL.chrome} target="_blank" rel="noreferrer">Chrome, Brave, Edge</a> · <a href={INSTALL.firefox} target="_blank" rel="noreferrer">Firefox</a> · <a href={INSTALL.safari} target="_blank" rel="noreferrer">Safari</a>. Reload this page after installing.<br />
              Phone: get the QoreX app (<a href={INSTALL.ios} target="_blank" rel="noreferrer">iPhone</a> · <a href={INSTALL.android} target="_blank" rel="noreferrer">Android</a>) and open this page in its dApp browser.
            </>}
          </p>
          {err && <p className={s.small} style={{ color: "var(--bad)" }}>{err}</p>}
        </div>
        <div className={s.orLine}>or</div>
        <button className={s.btnOutline} onClick={onClose}>Browse without a wallet</button>
        <p className={s.small}>The 3-step test, the live machines and every proof link need no wallet.</p>
        <details className={s.whyBox}>
          <summary>Why only QoreX?</summary>
          <p style={{ marginTop: 8, fontSize: 14 }}>
            Ordinary wallets (MetaMask and others) sign only with a classical key, the kind a quantum computer could forge. On QoreChain, QoreX signs with
            both a classical key and ML-DSA-87, so your payment to a BRONT machine is quantum-safe from your own wallet.
          </p>
        </details>
      </div>
    </div>
  );
}

// kind: "ok" = it worked / BRONT blocked on-chain (the outcome we want to show); "info" = nothing reached the contract.
type Out = { ok: boolean; text: string; link?: string; label?: string };

/** After connecting: the visitor's wallet and the two things they can do with it. */
export function WalletCard({ account, onDisconnect, providerNative, wallet, agentMachineId }: {
  account: QorexAccount; onDisconnect: () => void; providerNative?: string; wallet?: string; agentMachineId?: string;
}) {
  const [payBusy, setPayBusy] = useState(false);
  const [hackBusy, setHackBusy] = useState(false);
  const [pay, setPay] = useState<Out | null>(null);
  const [hack, setHack] = useState<Out | null>(null);
  const qor = account.uqor != null ? (Number(account.uqor) / 1e6).toFixed(3) : null;

  async function payMachine() {
    if (!providerNative) return;
    setPayBusy(true); setPay(null);
    try {
      const n = qx()?.native;
      if (!(n?.capabilities?.includes?.("signAndBroadcast") || typeof n?.signAndBroadcast === "function")) throw new Error("Please update QoreX (paying needs app 1.2.1 / extension 0.3.5 or newer).");
      const sdk = await import("@qorechain/sdk");
      const value = sdk.qorechainRegistry().encode({
        typeUrl: "/cosmos.bank.v1beta1.MsgSend",
        value: { fromAddress: account.address, toAddress: providerNative, amount: [{ denom: "uqor", amount: "1000" }] },
      });
      const r = await n.signAndBroadcast({
        chainId: DIANA, gasLimit: 200000, memo: "BRONT: a visitor pays machine Node 2 from QoreX (hybrid ML-DSA-87)",
        messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value }],
      });
      setPay(r.code === 0
        ? { ok: true, text: r.shield === "shielded" ? "Paid. Your payment carries QoreX's quantum-safe ML-DSA-87 signature." : `Paid (QoreX reports "${r.shield}").`, link: `${EXPLORER}/tx/${r.txHash}` }
        : { ok: false, text: `The chain refused the payment (code ${r.code}).`, link: `${EXPLORER}/tx/${r.txHash}` });
    } catch (e: any) {
      setPay({ ok: false, label: declined(e) ? "Cancelled by you" : undefined, text: declined(e) ? "Nothing was sent." : /insufficient|funds/i.test(String(e?.message)) ? "Your wallet needs a little test QOR first: get it free from the QoreChain testnet faucet (docs.qorechain.io/dashboard/faucet)." : String(e?.message ?? e).slice(0, 200) });
    } finally { setPayBusy(false); }
  }

  async function tryHack() {
    if (!wallet || !agentMachineId) return;
    setHackBusy(true); setHack(null);
    try {
      const provider = qx()?.evm;
      if (!provider) throw new Error("QoreX's EVM side was not found. Update QoreX.");
      const [from] = (await provider.request({ method: "eth_requestAccounts" })) as Address[];
      try { await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: toHex(CHAIN_ID) }] }); } catch { /* QoreX is already on QoreChain */ }
      const keys = await (await fetch("/public-keys.json")).json();
      const rnd = new Uint8Array(32); crypto.getRandomValues(rnd);
      const forged = new Uint8Array(ML_DSA_87_SIG_BYTES); crypto.getRandomValues(forged);
      const huge = 10n ** 12n;
      const data = encodeFunctionData({ abi: SET_POLICY_ABI, functionName: "setPolicy", args: [
        agentMachineId as Hex, [keccak256(toBytes("COMPUTE"))], [huge], [huge], [], keys.operator.pubkey as Hex,
        BigInt(toHex(rnd)), BigInt(Math.floor(Date.now() / 1000) + 600), toHex(forged),
      ] });
      let hash: Hex;
      try {
        hash = await provider.request({ method: "eth_sendTransaction", params: [{ from, to: wallet, data, gas: toHex(3_000_000) }] });
      } catch (e: any) {
        // 1. the visitor said no in QoreX
        if (declined(e)) { setHack({ ok: false, label: "Cancelled by you", text: "Nothing was sent." }); return; }
        // 2. QoreX cannot do it for this account (EIP-1193 4100 unauthorized / 4200 unsupported, e.g. not an EVM-eligible account)
        if (e?.code === 4100 || e?.code === 4200) { setHack({ ok: false, label: "Wallet authorization required", text: `QoreX did not send it: ${String(e?.message ?? e).split("\n")[0].slice(0, 160)}. Nothing reached the chain.` }); return; }
        // 3. QoreChain refused to admit the transaction before execution (EVM window / PQC key rules), so BRONT's contract never ran
        const why = classifyEvmWindowRejection(e);
        setHack({ ok: false, label: "Transaction not accepted by QoreChain", text: `QoreChain refused it before execution${why ? ` (${why})` : ""}: ${String(e?.message ?? e).split("\n")[0].slice(0, 160)}. This is the chain's admission rule, not BRONT's contract; the 3-step test above shows BRONT's own on-chain refusals.` });
        return;
      }
      const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      const c = await cosmosHashOf(hash);
      if (rc.status === "success") { setHack({ ok: false, text: "Unexpected: the call went through. Please tell the BRONT team.", link: c ? `${EXPLORER}/tx/${c}` : undefined }); return; }
      let reason = "reverted";
      try { await pub.call({ account: from, to: wallet as Address, data, blockNumber: rc.blockNumber - 1n }); }
      catch (e: any) {
        const raw: Hex | undefined = e?.data ?? e?.cause?.data;
        if (raw) { try { reason = decodeErrorResult({ abi: SET_POLICY_ABI, data: raw }).errorName; } catch { /* generic */ } }
      }
      // 4. the contract ran and reverted: BRONT itself refused the state change
      setHack({ ok: true, label: "BRONT blocked the action on-chain", text: `MachineWallet reverted with ${reason}: your wallet could not fake the operator's quantum-safe signature. The attempt is recorded on-chain.`, link: c ? `${EXPLORER}/tx/${c}` : undefined });
    } catch (e: any) {
      setHack({ ok: false, text: String(e?.message ?? e).slice(0, 200) });
    } finally { setHackBusy(false); }
  }

  const Res = ({ o }: { o: Out }) => (
    <div className={s.wOut}>
      {o.label && <b style={{ color: o.ok ? "#9fe0c9" : "#ffd9a8", display: "block", marginBottom: 4 }}>{o.ok ? "✓ " : ""}{o.label}</b>}
      {!o.label && o.ok && <b style={{ color: "#9fe0c9" }}>✓ </b>}{o.text}
      {o.link && <> · <a href={o.link} target="_blank" rel="noreferrer">see the proof ↗</a></>}
    </div>
  );

  return (
    <section className={s.walletCard} aria-label="Your wallet">
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "start" }}>
        <div>
          <h2>Your wallet is connected</h2>
          <p>
            QoreX · Testnet{qor != null ? ` · ${qor} test QOR` : ""} ·{" "}
            {account.pqcRegistered == null ? "" : account.pqcRegistered ? "quantum-safe key registered ✓" : "no quantum-safe key registered yet (QoreX registers it with your first transaction)"}
          </p>
          <span className={s.addr}>{account.address}</span>
        </div>
        <button className={`${s.runBtn} ${s.runSmall}`} style={{ background: "rgba(248,240,227,.12)" }} onClick={onDisconnect}>Disconnect</button>
      </div>
      <div className={s.walletActions}>
        <div className={s.wAction}>
          <h3>Pay a machine from your wallet</h3>
          <p>Send 0.001 test QOR to Node 2, a live BRONT machine. QoreX signs it with a quantum-safe signature.</p>
          <button className={s.runBtn} disabled={payBusy || !providerNative} onClick={payMachine}>{payBusy ? "Approve in QoreX…" : "Pay 0.001 QOR"}</button>
          {pay && <Res o={pay} />}
        </div>
        <div className={s.wAction}>
          <h3>Try to hack BRONT from your wallet</h3>
          <p>Your wallet tries to remove Node 1&apos;s spending limits with a fake operator signature. BRONT should refuse it.</p>
          <button className={s.runBtn} disabled={hackBusy || !wallet || !agentMachineId} onClick={tryHack}>{hackBusy ? "Approve in QoreX…" : "Try the hack"}</button>
          {hack && <Res o={hack} />}
        </div>
      </div>
      {account.uqor === 0n && <p style={{ marginTop: 14, fontSize: 14 }}>Your wallet has no test QOR yet. Get some free from the <a href="https://docs.qorechain.io/dashboard/faucet" target="_blank" rel="noreferrer">QoreChain testnet faucet</a>, then reconnect.</p>}
    </section>
  );
}
