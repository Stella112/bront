"use client";
// Connect a QoreChain EVM wallet (QoreX dApp browser, MetaMask or any EIP-1193 / EIP-6963 wallet) and try BRONT's
// core attack yourself: your wallet holds only a classical (secp256k1) key, so it cannot produce the operator's
// ML-DSA-87 signature. It sends a forged "lift agent-1's spending limits" call; MachineWallet runs pqcVerify and the
// transaction reverts ON-CHAIN with InvalidPQSignature, from YOUR address, with a tx hash you can check.
// Wallet helpers: @qorechain/evm 0.14.0 (node_modules/@qorechain/evm/dist/index.d.ts: getEvmWalletClient,
// addQoreChainNetwork, switchChain, discoverEvmProviders) and classifyEvmWindowRejection (@qorechain/evm/window):
// on Diana an EVM tx is admitted only from an account with a registered PQC key and an open EVM window
// (@qorechain/sdk README "EVM authorisation window"), so a plain classical-only wallet is refused before execution.
import { useEffect, useState } from "react";
import { addQoreChainNetwork, discoverEvmProviders, getEvmWalletClient, switchChain, type Eip6963ProviderDetail } from "@qorechain/evm";
import { classifyEvmWindowRejection } from "@qorechain/evm/window";
import { createPublicClient, decodeErrorResult, encodeFunctionData, http, keccak256, toBytes, toHex, formatEther, type Hex, type Address } from "viem";
import s from "./page.module.css";
import { short } from "@/lib/api";

const CHAIN_ID = 9800;
const EVM_RPC = "https://evm-testnet.qore.host";
const REST = "https://api-testnet.qore.host";
const EXPLORER = "https://explore.qore.network";
const ML_DSA_87_SIG_BYTES = 4627;

const ABI = [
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
  { type: "error", name: "PrecompileUnavailable", inputs: [] },
  { type: "error", name: "UnknownMachine", inputs: [] },
  { type: "error", name: "PolicyLengthMismatch", inputs: [] },
  { type: "error", name: "Expired", inputs: [{ name: "deadline", type: "uint256" }] },
  { type: "error", name: "NonceUsed", inputs: [{ name: "keyHash", type: "bytes32" }, { name: "nonce", type: "uint256" }] },
] as const;

const pub = createPublicClient({ transport: http(EVM_RPC) });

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

type Result = { kind: "reverted" | "success" | "refused" | "error"; text: string; evmHash?: string; cosmosHash?: string };

/** QoreX native lane (window.qorex.native), docs.qorechain.io/qorex/dapp-integration: enable(chainId) once per site,
 *  getKey(chainId) -> { bech32Address, algo }, signAndBroadcast({ chainId, messages:[{typeUrl, value: protobuf bytes}],
 *  memo, gasLimit }) -> { txHash, code, height?, shield }. QoreX itself adds the hybrid secp256k1 + ML-DSA-87 signature
 *  ("shielded"); a page cannot. User rejection: code 4001. */
const DIANA = "qorechain-diana";
type NativeRes = { txHash: string; code: number; height?: number; shield: string };

function NativeQorex({ providerNative }: { providerNative?: string }) {
  const [key, setKey] = useState<{ address: string; algo: string } | null>(null);
  const [pqc, setPqc] = useState<{ registered: boolean; possessionProven?: boolean } | null>(null);
  const [res, setRes] = useState<NativeRes | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const qx = () => (typeof window !== "undefined" ? (window as any).qorex?.native : undefined);

  async function connect() {
    setErr(null);
    try {
      const n = qx();
      if (!n) throw new Error("QoreX not found. Open this page in the QoreX app's dApp browser, or a browser with the QoreX extension.");
      await n.enable(DIANA);
      const k = await n.getKey(DIANA);
      setKey({ address: k.bech32Address, algo: k.algo });
      const sdk = await import("@qorechain/sdk");
      setPqc(await sdk.fetchPqcStatus({ rest: REST, address: k.bech32Address }));
    } catch (e: any) {
      setErr(e?.code === 4001 ? "You declined in QoreX." : String(e?.message ?? e).slice(0, 240) + (/chain/i.test(String(e?.message)) ? " (switch QoreX to Testnet / Diana)" : ""));
    }
  }

  async function payMachine() {
    if (!key || !providerNative) return;
    setBusy(true); setErr(null); setRes(null);
    try {
      const n = qx();
      if (!(n.capabilities?.includes?.("signAndBroadcast") || typeof n.signAndBroadcast === "function")) throw new Error("Please update QoreX (signAndBroadcast needs app 1.2.1 / extension 0.3.5 or newer).");
      const sdk = await import("@qorechain/sdk");
      const value = sdk.qorechainRegistry().encode({
        typeUrl: "/cosmos.bank.v1beta1.MsgSend",
        value: { fromAddress: key.address, toAddress: providerNative, amount: [{ denom: "uqor", amount: "1000" }] },
      });
      const r: NativeRes = await n.signAndBroadcast({
        chainId: DIANA, gasLimit: 200000, memo: "BRONT: QoreX pays machine agent-2 on the native lane (hybrid ML-DSA-87)",
        messages: [{ typeUrl: "/cosmos.bank.v1beta1.MsgSend", value }],
      });
      setRes(r);
    } catch (e: any) {
      setErr(e?.code === 4001 ? "You declined in QoreX." : String(e?.message ?? e).slice(0, 240));
    } finally { setBusy(false); }
  }

  return (
    <div style={{ marginTop: 14 }}>
      <h3>QoreX native lane (post-quantum signed by your wallet)</h3>
      <p className={s.note}>
        QoreChain&apos;s native lane signs every transaction with a classical key <b>and</b> ML-DSA-87. QoreX adds the post-quantum layer itself.
        Connect, see your account&apos;s post-quantum key status read from the chain, and pay a BRONT machine (agent-2, the compute provider) 0.001 test QOR from your wallet.
      </p>
      {!key ? (
        <div className={s.btns}><button className={s.btn} onClick={connect}>Connect QoreX (native, {DIANA})</button></div>
      ) : (
        <>
          <p className={s.meta}>
            <span className={s.hash}>{key.address}</span> · {key.algo} ·{" "}
            {pqc ? (pqc.registered ? <span className={`${s.badge} ${s.ok}`}>ML-DSA key registered{pqc.possessionProven ? " · possession proven" : ""}</span> : <span className={`${s.badge} ${s.bad}`}>no post-quantum key registered yet</span>) : "reading key status…"}
          </p>
          <div className={s.btns}><button className={s.btn} disabled={busy || !providerNative} onClick={payMachine}>{busy ? "Waiting for QoreX…" : "Pay agent-2 0.001 QOR from QoreX (native, hybrid-signed)"}</button></div>
        </>
      )}
      {res && (
        <p>
          <span className={`${s.badge} ${res.code === 0 ? s.ok : s.bad}`}>{res.code === 0 ? "paid" : `failed (code ${res.code})`}</span>{" "}
          shield: <b>{res.shield}</b>{res.shield === "shielded" ? " (carries the hybrid ML-DSA-87 layer)" : res.shield === "downgraded" ? " (committed WITHOUT the post-quantum layer)" : ""} ·{" "}
          <a href={`${EXPLORER}/tx/${res.txHash}`} target="_blank" rel="noreferrer">{short(res.txHash, 10)}</a> (explorer: switch to Testnet)
        </p>
      )}
      {err && <p className={s.err}>{err}</p>}
    </div>
  );
}

export default function WalletPanel({ wallet, agentMachineId, providerNative }: { wallet?: string; agentMachineId?: string; providerNative?: string }) {
  const [providers, setProviders] = useState<Eip6963ProviderDetail[]>([]);
  const [conn, setConn] = useState<{ address: Address; walletClient: any; name: string } | null>(null);
  const [balance, setBalance] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // QoreX first (EIP-6963 rdns network.qore.qorex), then other wallets
  useEffect(() => { discoverEvmProviders(400).then((ps) => setProviders([...ps].sort((x, y) => Number(y.info.rdns === "network.qore.qorex") - Number(x.info.rdns === "network.qore.qorex")))).catch(() => setProviders([])); }, []);

  async function connect(p?: Eip6963ProviderDetail) {
    setErr(null);
    try {
      // QoreX injects window.qorex (.native / .evm / .svm) and announces EIP-6963 rdns "network.qore.qorex"; it never
      // writes window.ethereum (docs.qorechain.io/qorex/dapp-integration). Prefer QoreX, then any other EVM wallet.
      const w: any = typeof window !== "undefined" ? window : {};
      const provider = p?.provider ?? w.qorex?.evm ?? w.ethereum;
      if (!provider) throw new Error("No wallet found. Open this page in the QoreX app's dApp browser or a browser with the QoreX extension.");
      try { await switchChain(provider, CHAIN_ID); }
      catch { await addQoreChainNetwork(provider, { endpoints: { evmRpc: EVM_RPC }, coin: { display: "QOR" } }, { chainId: CHAIN_ID, blockExplorerUrl: EXPLORER }); }
      const c = await getEvmWalletClient({ provider, chainId: CHAIN_ID });
      setConn({ address: c.address, walletClient: c.walletClient, name: p?.info.name ?? "injected wallet" });
      setBalance(formatEther(await pub.getBalance({ address: c.address })));
    } catch (e) { setErr((e as Error).message); }
  }

  async function attack() {
    if (!conn || !wallet || !agentMachineId) return;
    setBusy(true); setRes(null); setErr(null);
    try {
      const keys = await (await fetch("/public-keys.json")).json();
      const rnd = new Uint8Array(32); crypto.getRandomValues(rnd);
      const forged = new Uint8Array(ML_DSA_87_SIG_BYTES); crypto.getRandomValues(forged);
      const huge = 10n ** 12n;
      const args = [
        agentMachineId as Hex, [keccak256(toBytes("COMPUTE"))], [huge], [huge], [], keys.operator.pubkey as Hex,
        BigInt(toHex(rnd)), BigInt(Math.floor(Date.now() / 1000) + 600), toHex(forged),
      ] as const;
      const data = encodeFunctionData({ abi: ABI, functionName: "setPolicy", args });
      let hash: Hex;
      try {
        // explicit gas: skip the wallet's pre-flight estimate so the attempt really goes on-chain
        hash = await conn.walletClient.sendTransaction({ account: conn.address, to: wallet as Address, data, gas: 3_000_000n });
      } catch (e) {
        const why = classifyEvmWindowRejection(e);
        if (why === "no-pqc-key" || why === "no-window" || why === "exhausted" || why === "invalid") {
          setRes({ kind: "refused", text: `QoreChain refused the transaction before execution (${why}): an EVM transaction is admitted only from an account with a registered post-quantum key and an open EVM window. A classical-only key cannot even send it.` });
          return;
        }
        throw e;
      }
      const rc = await pub.waitForTransactionReceipt({ hash, timeout: 120_000 });
      const cosmosHash = await cosmosHashOf(hash);
      if (rc.status === "success") { setRes({ kind: "success", text: "Unexpected: the call succeeded.", evmHash: hash, cosmosHash }); return; }
      let reason = "reverted";
      try { await pub.call({ account: conn.address, to: wallet as Address, data, blockNumber: rc.blockNumber - 1n }); }
      catch (e: any) {
        const raw: Hex | undefined = e?.data ?? e?.cause?.data ?? e?.walk?.((x: any) => x?.data)?.data;
        if (raw) { try { reason = decodeErrorResult({ abi: ABI, data: raw }).errorName; } catch { /* keep generic */ } }
      }
      setRes({ kind: "reverted", text: `Refused on-chain: ${reason}`, evmHash: hash, cosmosHash });
      setBalance(formatEther(await pub.getBalance({ address: conn.address })));
    } catch (e) { setRes({ kind: "error", text: (e as Error).message.slice(0, 300) }); }
    finally { setBusy(false); }
  }

  return (
    <section className={s.card}>
      <h2>Connect your wallet and try the attack</h2>
      <p className={s.note}>
        Your wallet holds a classical key, like an attacker who stole one. It will send a forged request to lift agent-1&apos;s spending limits
        (operator <b>ML-DSA-87</b> signature replaced by random bytes) to the live MachineWallet. Testnet only, a few hundredths of a test QOR in gas.
      </p>
      {!conn ? (
        <div className={s.btns}>
          {providers.map((p) => <button key={p.info.uuid} className={s.btn} onClick={() => connect(p)}>Connect {p.info.name}</button>)}
          {!providers.length && <button className={s.btn} onClick={() => connect()}>Connect QoreX</button>}
        </div>
      ) : (
        <>
          <p className={s.meta}>Connected ({conn.name}): <span className={s.hash}>{conn.address}</span> · QoreChain Diana (EVM {CHAIN_ID}) · {balance ? `${Number(balance).toFixed(4)} QOR` : ""}</p>
          <div className={s.btns}><button className={s.btn} disabled={busy || !wallet || !agentMachineId} onClick={attack}>{busy ? "Sending…" : "Try to lift agent-1's limits with your classical key"}</button></div>
        </>
      )}
      {res && (
        <p>
          <span className={`${s.badge} ${res.kind === "reverted" || res.kind === "refused" ? s.ok : s.bad}`}>{res.kind === "reverted" ? "BRONT refused" : res.kind}</span>{" "}
          {res.text}
          {res.evmHash && <> · EVM tx <span className={s.hash}>{short(res.evmHash, 10)}</span></>}
          {res.cosmosHash && <> · <a href={`${EXPLORER}/tx/${res.cosmosHash}`} target="_blank" rel="noreferrer">explorer</a> (network switch: Testnet)</>}
        </p>
      )}
      {err && <p className={s.err}>{err}</p>}
      <NativeQorex providerNative={providerNative} />
    </section>
  );
}
