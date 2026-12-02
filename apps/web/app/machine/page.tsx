"use client";
// BRONT phone machine page. The phone IS a machine: it generates an ML-DSA-87 key in the browser
// (testnet only, stored in this browser), asks the maker to register it (QR + short code shown on the
// dashboard), then answers on-chain challenges and pays for a service — every action signed here with
// ML-DSA-87 and checked on-chain by the pqcVerify precompile. Its "firmware" is the deployed page build
// (honest label: a web build hash, not hardware).
import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { hexToBytes, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import { category, encodeAttest, encodeBindHardwareKey, encodeBindKemKey, encodeMachinePoP, encodePayService, FIX_SEAL, keyFromSeed, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { open as openSealed, sealKeysFromSeed, isQoreSealError, type SealKeyPair } from "@qorechain/qoreseal";
import { api, CONTROL, RELAYER, short } from "@/lib/api";
import s from "./machine.module.css";

const SEED_KEY = "bront-phone-seed-v2";
const COMPUTE = category("COMPUTE");
type Result = { label: string; status: string; error?: string; explorerUrl?: string; evmHash?: string };

const REST = "https://api-testnet.qore.host";
const EXPLORER = "https://explore.qore.network";
const NATIVE_KEY = "bront-phone-native-mnemonic-v1"; // testnet-only native account for MsgRegisterKEMKey; stays in this browser
/** Broadcast a signed TxRaw through QoreChain's public REST API (CORS open) and wait for inclusion. */
const restBroadcaster = {
  async broadcastTx(tx: Uint8Array) {
    let bin = "";
    for (const b of tx) bin += String.fromCharCode(b);
    const r: any = await (await fetch(`${REST}/cosmos/tx/v1beta1/txs`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tx_bytes: btoa(bin), mode: "BROADCAST_MODE_SYNC" }) })).json();
    const tr = r.tx_response;
    if (!tr) throw new Error("broadcast failed: " + JSON.stringify(r).slice(0, 200));
    if (tr.code !== 0) return { code: tr.code, transactionHash: tr.txhash, rawLog: tr.raw_log };
    for (let i = 0; i < 20; i++) {
      await new Promise((res) => setTimeout(res, 2000));
      const q: any = await (await fetch(`${REST}/cosmos/tx/v1beta1/txs/${tr.txhash}`)).json().catch(() => ({}));
      if (q.tx_response) return { code: q.tx_response.code, transactionHash: tr.txhash, height: Number(q.tx_response.height), rawLog: q.tx_response.raw_log };
    }
    return { code: 0, transactionHash: tr.txhash, rawLog: "accepted to mempool; not yet seen in a block" };
  },
};

function loadOrCreateSeed(): Hex {
  let seed = localStorage.getItem(SEED_KEY) as Hex | null;
  if (!seed) {
    const b = new Uint8Array(32);
    crypto.getRandomValues(b);
    seed = toHex(b);
    localStorage.setItem(SEED_KEY, seed);
  }
  return seed;
}

export default function MachinePage() {
  const [key, setKey] = useState<PQKey | null>(null);
  const [kem, setKem] = useState<SealKeyPair | null>(null);
  const [dep, setDep] = useState<any>(null);
  const [fw, setFw] = useState<any>(null);
  const [reg, setReg] = useState<any>(null);
  const [qr, setQr] = useState<string>("");
  const [busy, setBusy] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    // ML-DSA-87 keygen in the browser (@qorechain/pqc via @bront/pq, pure JS)
    const seed = loadOrCreateSeed();
    setKey(keyFromSeed(toBytes(seed)));
    // ML-KEM-1024 key for sealed fixes (QoreSeal), derived in this browser from the same local seed
    setKem(sealKeysFromSeed(toBytes(keccak256(toBytes(seed + "|bront-phone-kem-v1")))));
    api(`${RELAYER}/deployment`).then(setDep).catch((e) => setErr(String(e.message)));
    api(`${CONTROL}/firmware/phone`).then(setFw).catch(() => undefined);
  }, []);

  const machineId = useMemo(() => (key ? keccak256(key.publicKey) : undefined), [key]);

  const refresh = useCallback(async () => {
    if (!machineId) return;
    try {
      setReg(await api(`${CONTROL}/machine/${machineId}`));
    } catch {
      setReg(null);
    }
  }, [machineId]);

  useEffect(() => {
    if (!machineId) return;
    QRCode.toDataURL(`bront:machine:${machineId}`, { margin: 1, width: 220 }).then(setQr);
    refresh();
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, [machineId, refresh]);

  const dom = (c: string) => ({ chainId: 9800n, verifyingContract: dep.contracts[c] as Address });
  const push = (r: Result) => setResults((x) => [r, ...x].slice(0, 12));

  async function register() {
    if (!key || !machineId || !dep) return;
    setBusy("register");
    setErr(null);
    try {
      const popSig = sign(key, encodeMachinePoP(dom("FleetRegistry"), { machineId, machineKeyHash: keyHash(key) }));
      await api(`${CONTROL}/register-request`, {
        method: "POST",
        body: JSON.stringify({ kind: "phone", label: "phone", deviceClass: "bront-phone-web", machineId, pubkey: pubHex(key), popSig }),
      });
      await refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function intent(action: string, args: unknown[], force: boolean) {
    const r = await fetch(`${RELAYER}/intent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, args, submitIfReverts: force }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)),
    });
    const b = await r.json();
    if (r.status !== 200) return { status: `refused (${r.status})`, error: b.error?.name ?? b.error } as any;
    return b;
  }

  async function attest() {
    if (!key || !machineId || !dep || !fw) return;
    setBusy("attest");
    try {
      const ch = await intent("requestChallenge", [machineId], false);
      push({ label: "request challenge", status: ch.status, error: ch.error?.name ?? ch.error, explorerUrl: ch.explorerUrl, evmHash: ch.evmHash });
      const challenge = ch.returnValue?.challenge as Hex | undefined;
      if (!challenge) return;
      const msg = encodeAttest(dom("Attestation"), { machineId, version: fw.versionUint, manifestHash: fw.manifestHash, challenge });
      const r = await intent("submitAttestation", [machineId, fw.versionUint, fw.manifestHash, challenge, pubHex(key), sign(key, msg)], true);
      push({ label: `attest web build v${fw.version}`, status: r.status, error: r.error?.name ?? r.error, explorerUrl: r.explorerUrl, evmHash: r.evmHash });
    } finally {
      setBusy(null);
    }
  }

  async function pay() {
    if (!key || !machineId || !dep || !fw) return;
    setBusy("pay");
    try {
      const amount = 10_000n; // 0.01 fUSD
      const nonce = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      // buy a COMPUTE job from a provider MACHINE (a VPS node that is itself registered, attested and approved)
      const providers = (await api(`${CONTROL}/providers`)) as { machineId: Hex; label: string }[];
      const providerId = (providers[0]?.machineId ?? ("0x" + "0".repeat(64))) as Hex;
      const msg = encodePayService(dom("MachineWallet"), {
        machineId, providerId, category: COMPUTE, version: fw.versionUint, manifestHash: fw.manifestHash, amount, nonce, deadline,
      });
      // submitIfReverts: if the chain refuses (e.g. this phone was revoked), the refusal is a REAL on-chain revert.
      const r = await intent("payService", [machineId, providerId, COMPUTE, fw.versionUint, fw.manifestHash, amount, nonce, deadline, pubHex(key), sign(key, msg)], true);
      push({ label: `pay 0.01 fUSD into escrow for a compute job (${providers[0]?.label ?? "no provider online"})`, status: r.status, error: r.error?.name ?? r.error, explorerUrl: r.explorerUrl, evmHash: r.evmHash });
      if (r.status !== "success" || !r.returnValue?.paymentId) return;
      // the job: the provider hashes our payload (SHA-256) and signs a delivery receipt that releases the escrow
      const payload = new Uint8Array(64);
      crypto.getRandomValues(payload);
      const expected = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", payload)));
      const j = await fetch(`${CONTROL}/job`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ providerId, paymentId: r.returnValue.paymentId, payload: toHex(payload) }),
      }).then((x) => x.json()).catch((e) => ({ error: String(e) }));
      const ok = String(j.result ?? "").toLowerCase() === expected.toLowerCase();
      push({
        label: ok ? "provider returned SHA-256 = what this phone computed; signed receipt released the escrow" : "job result did not match (escrow can be reclaimed after the window)",
        status: ok && j.receipt?.status === "success" ? "success" : j.receipt?.status ?? "failed", error: j.receipt?.error ?? j.error,
        explorerUrl: j.receipt?.explorerUrl, evmHash: j.receipt?.evmHash,
      });
    } finally {
      setBusy(null);
    }
  }

  /** Bind this phone's ML-KEM-1024 key to its ML-DSA-87 identity on-chain (FleetRegistry.bindKemKey). */
  async function bindKem() {
    if (!key || !machineId || !dep || !kem) return;
    setBusy("kem");
    try {
      const nonce = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const kemKeyHash = keccak256(kem.mlkemPublicKey);
      const msg = encodeBindKemKey(dom("FleetRegistry"), { machineId, kemKeyHash, nonce, deadline });
      const r = await intent("bindKemKey", [machineId, toHex(kem.mlkemPublicKey), pubHex(key), nonce, deadline, sign(key, msg)], true);
      push({ label: "bind ML-KEM-1024 key (for sealed fixes)", status: r.status, error: r.error?.name ?? r.error, explorerUrl: r.explorerUrl, evmHash: r.evmHash });
    } finally {
      setBusy(null);
    }
  }

  /** Register this phone's ML-KEM-1024 key in QoreChain's native KEM registry (MsgRegisterKEMKey, @qorechain/qoreseal 0.1.0),
   *  from the phone's OWN native account (generated here, mnemonic kept only in this browser). Same steps as the VPS agents
   *  (apps/agent/src/fix.ts ensureKem): one-time funding by the operator (control /fund-native, registered phones only),
   *  hybrid PQC key registration with proof of possession, then MsgRegisterKEMKey; broadcast through the public REST API. */
  async function registerKemNative() {
    if (!kem || !machineId) return;
    setBusy("kemnative");
    try {
      const sdk = await import("@qorechain/sdk");
      const { buildRegisterKemKeyMessage, MSG_REGISTER_KEM_KEY_TYPE_URL } = await import("@qorechain/qoreseal");
      const { fetchKemKey } = await import("@qorechain/qoreseal/network");
      let mn = localStorage.getItem(NATIVE_KEY);
      if (!mn) { mn = sdk.generateMnemonic(256); localStorage.setItem(NATIVE_KEY, mn); }
      const acct = await sdk.deriveUnifiedAccount(mn, 0);
      const st: any = await fetchKemKey({ rest: REST, address: acct.cosmos }).catch(() => ({ registered: false }));
      if (st.registered && st.publicKey && toHex(st.publicKey) === toHex(kem.mlkemPublicKey)) {
        push({ label: `ML-KEM-1024 key already in the native KEM registry (${short(acct.cosmos, 10)})`, status: "success" });
        return;
      }
      const bal = BigInt((await (await fetch(`${REST}/cosmos/bank/v1beta1/balances/${acct.cosmos}/by_denom?denom=uqor`)).json()).balance?.amount ?? 0);
      if (bal < 300_000n) {
        const f: any = await api(`${CONTROL}/fund-native`, { method: "POST", body: JSON.stringify({ machineId, address: acct.cosmos }) }).catch((e) => ({ error: (e as Error).message }));
        push({ label: `operator funds this phone's native account ${short(acct.cosmos, 10)} (1 test QOR, once)`, status: f.error ? "failed" : "success", error: f.error, explorerUrl: f.explorerUrl });
        if (f.error) return;
        await new Promise((r) => setTimeout(r, 7000));
      }
      const send = async (messages: any[], gas: number, fee: number, opts: Record<string, unknown>) => {
        const a: any = (await (await fetch(`${REST}/cosmos/auth/v1beta1/accounts/${acct.cosmos}`)).json()).account;
        const base = a?.base_account ?? a;
        const signer = new sdk.EthNativeSigner(acct, { rest: REST, ...opts } as any);
        return signer.signAndBroadcast(restBroadcaster, {
          chainId: "qorechain-diana", accountNumber: BigInt(base.account_number), sequence: BigInt(base.sequence ?? 0), messages,
          fee: { amount: [{ denom: "uqor", amount: String(fee) }], gas: String(gas) },
        } as any);
      };
      if (!(await sdk.fetchPqcStatus({ rest: REST, address: acct.cosmos })).registered) {
        const proofOfPossession = sdk.signProofOfPossession({ chainId: "qorechain-diana", account: acct.cosmos, algorithmId: 1, keypair: acct.pqc });
        const m = sdk.buildRegisterPqcKeyMsg(acct.cosmos, { pqcKeypair: acct.pqc, ecdsaPubkey: hexToBytes(acct.publicKey as Hex), keyType: "hybrid", proofOfPossession });
        const t: any = await send([m], 600000, 60000, { signMode: "classical" });
        push({ label: "register the native account's ML-DSA key (proof of possession)", status: t.code === 0 ? "success" : "failed", error: t.code ? t.rawLog : undefined, explorerUrl: `${EXPLORER}/tx/${t.transactionHash}` });
        if (t.code !== 0) return;
        await new Promise((r) => setTimeout(r, 6000));
      }
      const km = buildRegisterKemKeyMessage({ sender: acct.cosmos, mlkemPublicKey: kem.mlkemPublicKey });
      const passthrough = { encode: (v: Uint8Array) => ({ finish: () => v }), decode: (b: Uint8Array) => b, fromPartial: (v: Uint8Array) => v };
      const t: any = await send([{ typeUrl: km.typeUrl, value: km.value }], 400000, 80000, { signMode: "hybrid", registry: sdk.qorechainRegistry([[MSG_REGISTER_KEM_KEY_TYPE_URL, passthrough as any]]) });
      push({ label: "MsgRegisterKEMKey: phone's ML-KEM-1024 key into QoreChain's native KEM registry (hybrid-signed)", status: t.code === 0 ? "success" : "failed", error: t.code ? t.rawLog : undefined, explorerUrl: `${EXPLORER}/tx/${t.transactionHash}` });
    } catch (e) {
      push({ label: "native KEM registration", status: "failed", error: (e as Error).message.slice(0, 200) });
    } finally {
      setBusy(null);
    }
  }

  /** Try to open the newest sealed fix with this phone's KEM key. Only listed recipients can (QoreSeal ML-KEM-1024). */
  async function tryOpenFix() {
    if (!kem) return;
    setBusy("open");
    try {
      const m = await api(`${CONTROL}/maker`);
      const fix = m.fixes?.[m.fixes.length - 1];
      if (!fix) { push({ label: "no sealed fix published yet", status: "—" }); return; }
      const envelope = new Uint8Array(await (await fetch(fix.vaultUri)).arrayBuffer());
      try {
        const plain = openSealed({ ...FIX_SEAL, envelope, keys: kem });
        push({ label: `opened sealed fix ${short(fix.fixId, 8)} (${plain.length} bytes): this phone is a recipient`, status: "success" });
      } catch (e) {
        push({ label: `cannot open sealed fix ${short(fix.fixId, 8)} (${envelope.length} bytes of ciphertext): not a recipient — revoked or not in this device class`, status: "refused on this phone", error: isQoreSealError(e) ? e.code : String(e) });
      }
    } catch (e) {
      push({ label: "sealed fix check failed", status: "error", error: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  // ------------------------------------------------------------------ hardware passkey (change order 10.3)
  // WebAuthn (W3C Level 2): navigator.credentials.create with ES256 (alg -7, P-256), key kept in the phone's secure
  // hardware; getPublicKey() returns SPKI DER whose last 64 bytes are x ‖ y. Assertions return DER (r, s).
  const PASSKEY_KEY = "bront-phone-passkey-v1";
  const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
  function derToRS(der: Uint8Array): [Hex, Hex] {
    let i = 2; // 0x30 len
    const rl = der[i + 1]; const r = der.slice(i + 2, i + 2 + rl); i = i + 2 + rl;
    const sl = der[i + 1]; const sv = der.slice(i + 2, i + 2 + sl);
    const big = (b: Uint8Array) => BigInt(toHex(b));
    let sn = big(sv);
    if (sn > N / 2n) sn = N - sn; // low-s, as OpenZeppelin P256 requires
    return [toHex(big(r), { size: 32 }), toHex(sn, { size: 32 })];
  }

  async function bindPasskey() {
    if (!key || !machineId || !dep) return;
    setBusy("passkey");
    try {
      const cred = (await navigator.credentials.create({
        publicKey: {
          rp: { name: "BRONT machine", id: location.hostname },
          user: { id: new Uint8Array(toBytes(machineId).slice(0, 32)), name: `bront-${machineId.slice(2, 10)}`, displayName: "BRONT phone machine" },
          challenge: crypto.getRandomValues(new Uint8Array(32)),
          pubKeyCredParams: [{ type: "public-key", alg: -7 }],
          authenticatorSelection: { userVerification: "preferred", residentKey: "preferred" },
          timeout: 60_000,
        },
      })) as PublicKeyCredential;
      const spki = new Uint8Array((cred.response as AuthenticatorAttestationResponse).getPublicKey()!);
      const xy = spki.slice(spki.length - 64);
      const qx = toHex(xy.slice(0, 32)), qy = toHex(xy.slice(32));
      localStorage.setItem(PASSKEY_KEY, JSON.stringify({ id: b64u(new Uint8Array(cred.rawId)), qx, qy }));
      const nonce = BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000));
      const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
      const msg = encodeBindHardwareKey(dom("HardwareKeyRegistry"), { machineId, qx, qy, nonce, deadline });
      const r = await intent("bindHardwareKey", [machineId, qx, qy, pubHex(key), nonce, deadline, sign(key, msg)], true);
      push({ label: "bind hardware passkey (P-256) to this machine's ML-DSA-87 identity", status: r.status, error: r.error?.name ?? r.error, explorerUrl: r.explorerUrl, evmHash: r.evmHash });
    } catch (e) {
      push({ label: "passkey creation", status: "error", error: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function payWithPasskey() {
    if (!key || !machineId || !dep || !fw) return;
    const stored = localStorage.getItem(PASSKEY_KEY);
    if (!stored) { push({ label: "no passkey on this phone yet", status: "—" }); return; }
    setBusy("paypk");
    try {
      const { id: credId } = JSON.parse(stored);
      const providers = (await api(`${CONTROL}/providers`)) as { machineId: Hex }[];
      const providerId = (providers[0]?.machineId ?? ("0x" + "0".repeat(64))) as Hex;
      const a = { machineId, providerId, category: COMPUTE, version: fw.versionUint, manifestHash: fw.manifestHash, amount: 10_000n,
        nonce: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)), deadline: BigInt(Math.floor(Date.now() / 1000) + 3600) };
      const msg = encodePayService(dom("MachineWallet"), a);
      const challenge = new Uint8Array(toBytes(keccak256(msg))); // the passkey signs the SAME payment the ML-DSA key signs
      const asr = (await navigator.credentials.get({
        publicKey: { challenge, allowCredentials: [{ type: "public-key", id: fromB64u(credId) }], userVerification: "preferred", timeout: 60_000, rpId: location.hostname },
      })) as PublicKeyCredential;
      const resp = asr.response as AuthenticatorAssertionResponse;
      const clientDataJSON = new TextDecoder().decode(resp.clientDataJSON);
      const [r, sv] = derToRS(new Uint8Array(resp.signature));
      const auth = { r, s: sv, challengeIndex: clientDataJSON.indexOf('"challenge"'), typeIndex: clientDataJSON.indexOf('"type"'),
        authenticatorData: toHex(new Uint8Array(resp.authenticatorData)), clientDataJSON };
      const res = await intent("payServiceWithPasskey", [a, pubHex(key), sign(key, msg), auth], true);
      push({ label: "pay with BOTH signatures (ML-DSA-87 + hardware passkey)", status: res.status, error: res.error?.name ?? res.error, explorerUrl: res.explorerUrl, evmHash: res.evmHash });
    } catch (e) {
      push({ label: "passkey payment", status: "error", error: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  const registered = reg?.registered && !reg?.revoked;
  return (
    <main className={s.wrap}>
      <p style={{ margin: "0 0 8px", fontSize: 14 }}><a href="/dashboard">← BRONT control centre</a> · <a href="/fleet">fleet</a></p>
      <h1 className={s.title}>BRONT machine</h1>
      <p className={s.sub}>This phone is a machine on QoreChain Diana testnet. Its ML-DSA-87 key was generated in this browser (testnet only).</p>

      <section className={s.card}>
        <div className={s.row}><span>Machine id</span><code>{short(machineId, 10)}</code></div>
        <div className={s.row}><span>Key</span><code>ML-DSA-87 · 2,592-byte public key</code></div>
        <div className={s.row}><span>Firmware</span><code>{fw ? `web build v${fw.version} · ${short(fw.manifestHash, 8)}` : "…"}</code></div>
        <div className={s.row}>
          <span>Status</span>
          <b className={reg?.revoked ? s.bad : registered ? s.ok : s.warn}>
            {reg?.revoked ? "REVOKED by operator" : registered ? "registered (maker credential)" : reg?.status === "pending" ? "waiting for maker approval" : "not registered"}
          </b>
        </div>
      </section>

      {!registered && !reg?.revoked && (
        <section className={s.card}>
          {qr && <img src={qr} alt="machine QR" className={s.qr} />}
          <p className={s.code}>Code <b>{reg?.shortCode ?? (machineId ? `${machineId.slice(2, 6).toUpperCase()}-${machineId.slice(-4).toUpperCase()}` : "")}</b></p>
          {reg?.status === "pending" ? (
            <p className={s.sub}>Request sent. The maker approves this code on the dashboard.</p>
          ) : (
            <button className={s.btn} disabled={!!busy || !dep} onClick={register}>{busy === "register" ? "Sending…" : "Ask the maker to register this phone"}</button>
          )}
        </section>
      )}

      {(registered || reg?.revoked) && (
        <section className={s.actions}>
          <button className={s.btn} disabled={!!busy || reg?.revoked} onClick={attest}>{busy === "attest" ? "Attesting…" : "1 · Answer challenge (attest)"}</button>
          <button className={`${s.btn} ${s.pay}`} disabled={!!busy} onClick={pay}>{busy === "pay" ? "Paying…" : "2 · Buy a compute job, ML-DSA-87 only (0.01 fUSD; refused with HardwareKeyRequired once a passkey is bound)"}</button>
          <button className={s.btn} disabled={!!busy || reg?.revoked} onClick={bindPasskey}>{busy === "passkey" ? "Creating passkey…" : "5 · Create + bind hardware passkey"}</button>
          <button className={`${s.btn} ${s.pay}`} disabled={!!busy} onClick={payWithPasskey}>{busy === "paypk" ? "Paying…" : "6 · Pay with BOTH signatures (ML-DSA-87 + passkey)"}</button>
          <button className={s.btn} disabled={!!busy || reg?.revoked} onClick={bindKem}>{busy === "kem" ? "Binding…" : "3 · Bind ML-KEM-1024 key (sealed fixes)"}</button>
          <button className={s.btn} disabled={!!busy || reg?.revoked} onClick={registerKemNative}>{busy === "kemnative" ? "Registering…" : "3b · Register ML-KEM key in QoreChain's KEM registry"}</button>
          <button className={s.btn} disabled={!!busy} onClick={tryOpenFix}>{busy === "open" ? "Opening…" : "4 · Try to open the latest sealed fix"}</button>
        </section>
      )}

      {err && <p className={s.bad}>{err}</p>}

      {results.length > 0 && (
        <section className={s.card}>
          {results.map((r, i) => (
            <div key={i} className={s.result}>
              <div>{r.label}</div>
              <b className={r.status === "success" ? s.ok : s.bad}>{r.status === "success" ? "success" : `${r.status}${r.error ? `: ${r.error}` : ""}`}</b>
              {r.explorerUrl && <a href={r.explorerUrl} target="_blank" rel="noreferrer">explorer (Testnet) →</a>}
            </div>
          ))}
          <p className={s.note}>Refusals are real reverted transactions. On the explorer set the network to Testnet; a refusal shows the event ethereumTxFailed.</p>
        </section>
      )}
    </main>
  );
}
