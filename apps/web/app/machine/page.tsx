"use client";
// BRONT phone machine page. The phone IS a machine: it generates an ML-DSA-87 key in the browser
// (testnet only, stored in this browser), asks the maker to register it (QR + short code shown on the
// dashboard), then answers on-chain challenges and pays for a service — every action signed here with
// ML-DSA-87 and checked on-chain by the pqcVerify precompile. Its "firmware" is the deployed page build
// (honest label: a web build hash, not hardware).
import { useCallback, useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import { category, encodeAttest, encodeBindKemKey, encodeMachinePoP, encodePayService, FIX_SEAL, keyFromSeed, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { open as openSealed, sealKeysFromSeed, isQoreSealError, type SealKeyPair } from "@qorechain/qoreseal";
import { api, CONTROL, RELAYER, short } from "@/lib/api";
import s from "./machine.module.css";

const SEED_KEY = "bront-phone-seed-v2";
const COMPUTE = category("COMPUTE");
type Result = { label: string; status: string; error?: string; explorerUrl?: string; evmHash?: string };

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

  const registered = reg?.registered && !reg?.revoked;
  return (
    <main className={s.wrap}>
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
          <button className={`${s.btn} ${s.pay}`} disabled={!!busy} onClick={pay}>{busy === "pay" ? "Paying…" : "2 · Buy a compute job (0.01 fUSD, escrowed)"}</button>
          <button className={s.btn} disabled={!!busy || reg?.revoked} onClick={bindKem}>{busy === "kem" ? "Binding…" : "3 · Bind ML-KEM-1024 key (sealed fixes)"}</button>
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
