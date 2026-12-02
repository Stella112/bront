// bront-1 client, machine side (change order 11.3). The machine controls its own rollup account: a qledger-v1
// (ML-DSA-44) key derived from its own secret AGENT_SEED, bound to its BRONT ML-DSA-87 identity with a signature.
// It signs every rollup PAY and CHECKIN itself; the gateway (apps/rollup/src/gateway.ts) checks BRONT's trust rules
// and posts them to the bront-1 inbox on QoreChain. API: @qorechain/rdk 0.9.0 (qledgerKeypairFromSeed, signQledgerTx,
// encodeQledgerTx — same calls as the official Workshop 4 example).
import { bytesToHex, encodeQledgerTx, qledgerKeypairFromSeed, signQledgerTx } from "@qorechain/rdk";
import { keccak256, toBytes, toHex, type Hex } from "viem";
import { encodeCheckin, encodeRollupAccount, pubHex, sign, type PQKey } from "@bront/pq";

const CHAIN = "qorechain-diana";
const ROLLUP_ID = process.env.BRONT_ROLLUP_ID ?? "bront-1";
const GATEWAY = process.env.ROLLUP_GATEWAY_URL ?? "http://127.0.0.1:8820";
const PAY_AMOUNT = BigInt(process.env.ROLLUP_PAY_UQOR ?? 1000); // 0.001 QOR per rollup payment
const PAYS_PER_CYCLE = Number(process.env.ROLLUP_PAYS_PER_CYCLE ?? 3);

export const rollupState = {
  accountId: "", bound: false, bindTx: "" as string | undefined, lastCheckin: null as null | Record<string, unknown>,
  lastPays: [] as Record<string, unknown>[], lastWithdraw: null as null | Record<string, unknown>, note: "",
};

export interface RollupCtx { KEY: PQKey; MACHINE_ID: Hex; SEED: Hex; MANIFEST: Hex; log: (e: Record<string, unknown>) => void }

const account = (c: RollupCtx) => qledgerKeypairFromSeed(toBytes(keccak256(toBytes(c.SEED + "|bront-1-qledger-v1"))));
const j = async (url: string, body?: unknown) => {
  const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) } : { signal: AbortSignal.timeout(30_000) });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error ?? `HTTP ${r.status}`);
  return b;
};

export async function ensureBound(c: RollupCtx) {
  const a = account(c);
  rollupState.accountId = "0x" + bytesToHex(a.accountId);
  if (rollupState.bound) return;
  const existing = await j(`${GATEWAY}/binding/${c.MACHINE_ID}`).catch(() => null);
  if (existing?.accountId && existing.accountId === bytesToHex(a.accountId)) { rollupState.bound = true; rollupState.bindTx = existing.bindTx; return; }
  const sig = sign(c.KEY, encodeRollupAccount({ machineId: c.MACHINE_ID, accountId: rollupState.accountId as Hex }));
  const b = await j(`${GATEWAY}/bind`, { machineId: c.MACHINE_ID, accountId: rollupState.accountId, mldsaPubkey: pubHex(c.KEY), sig });
  rollupState.bound = true;
  rollupState.bindTx = b.bindTx;
  c.log({ action: "rollup-bind", accountId: rollupState.accountId, bindTx: b.bindTx, depositTx: b.depositTx });
}

/** A signed health check-in on bront-1 (no balance change), bound to the machine's latest on-chain attestation. */
export async function checkin(c: RollupCtx, releaseId: bigint, challengeRef: Hex) {
  const timestamp = BigInt(Math.floor(Date.now() / 1000));
  const msg = encodeCheckin({ machineId: c.MACHINE_ID, releaseId, manifestHash: c.MANIFEST, challengeRef, timestamp });
  const p = await j(`${GATEWAY}/checkin`, {
    machineId: c.MACHINE_ID, releaseId: releaseId.toString(), manifestHash: c.MANIFEST, challengeRef, timestamp: timestamp.toString(), mldsaPubkey: pubHex(c.KEY), sig: sign(c.KEY, msg),
  });
  rollupState.lastCheckin = { at: new Date().toISOString(), cosmosHash: p.cosmosHash, explorerUrl: p.explorerUrl };
  c.log({ action: "rollup-checkin", cosmosHash: p.cosmosHash });
  return p;
}

/** Cheap machine payments: PAYS_PER_CYCLE signed qledger transfers to the provider's rollup account. */
export async function payProvider(c: RollupCtx, providerId: Hex) {
  const a = account(c);
  const pb = await j(`${GATEWAY}/binding/${providerId}`);
  if (!pb?.accountId) { rollupState.note = "provider has no bront-1 account yet"; return []; }
  const out: Record<string, unknown>[] = [];
  for (let i = 0; i < PAYS_PER_CYCLE; i++) {
    const { nonce } = await j(`${GATEWAY}/nonce/${bytesToHex(a.accountId)}`);
    const q = signQledgerTx({ chainId: CHAIN, rollupId: ROLLUP_ID, secretKey: a.secretKey, publicKey: a.publicKey, nonce: BigInt(nonce), to: toBytes(("0x" + pb.accountId) as Hex), amount: PAY_AMOUNT });
    const r = await j(`${GATEWAY}/pay`, { machineId: c.MACHINE_ID, providerId, qtx: toHex(encodeQledgerTx(q)) });
    out.push({ at: new Date().toISOString(), status: r.status, reason: r.reason, cosmosHash: r.cosmosHash, explorerUrl: r.explorerUrl, amount: PAY_AMOUNT.toString() });
    if (r.status !== "posted") break;
  }
  rollupState.lastPays = [...out, ...rollupState.lastPays].slice(0, 20);
  c.log({ action: "rollup-pays", results: out.map((x) => x.status + (x.reason ? `:${x.reason}` : "")) });
  return out;
}

/** Provider: withdraw rollup earnings to its own QoreChain account (paid after the batch is final). */
export async function withdrawEarnings(c: RollupCtx, recipient: string, max?: bigint) {
  const a = account(c);
  const g = await j(`${GATEWAY}/state`);
  const bal = BigInt((g.ledger ?? []).find((x: any) => x.id === bytesToHex(a.accountId))?.balance ?? "0");
  if (bal === 0n) return { withdrawn: false, reason: "no settled balance yet" };
  const amount = max !== undefined && max < bal ? max : bal;
  const { nonce } = await j(`${GATEWAY}/nonce/${bytesToHex(a.accountId)}`);
  const q = signQledgerTx({ chainId: CHAIN, rollupId: ROLLUP_ID, secretKey: a.secretKey, publicKey: a.publicKey, nonce: BigInt(nonce), recipient, amount });
  const p = await j(`${GATEWAY}/withdraw`, { machineId: c.MACHINE_ID, qtx: toHex(encodeQledgerTx(q)) });
  rollupState.lastWithdraw = { at: new Date().toISOString(), amount: amount.toString(), recipient, cosmosHash: p.cosmosHash, explorerUrl: p.explorerUrl, note: "paid on QoreChain once the batch is final (challenge window)" };
  c.log({ action: "rollup-withdraw", amount: amount.toString(), recipient, cosmosHash: p.cosmosHash });
  return rollupState.lastWithdraw;
}
