// /proof feed (change order 10.1): every BRONT claim as a row with a testnet tx hash, built from chain events of
// the v3 contracts plus the relayer's on-chain refusals (a revert emits no event, so the relayer records each
// forced, reverted tx with its decoded error; `pnpm judge` re-derives every reason from the chain by eth_call replay).
// Incremental: scans new blocks in 9,000-block chunks (Diana's eth_getLogs limit) and caches rows, block times and
// Cosmos hashes (the explorer indexes the Cosmos hash) in apps/control/data/proof-cache.json.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { parseEventLogs, type Abi, type Address, type Hex } from "viem";
import { ABI, cosmosHashOf, explorerTx, publicClient } from "@bront/scripts";
import { dep, fmtV } from "./chain.js";

export interface ProofRow {
  block: number; at: number; logIndex: number;
  evmHash: Hex; cosmosHash?: string; explorerUrl?: string;
  feature: "maker" | "release" | "recall" | "fleet" | "attestation" | "policy" | "payment" | "fix" | "refusal" | "insurer" | "hardware-key" | "cross-vm" | "rollup";
  kind: string; result: "success" | "reverted"; reason?: string;
  machineId?: string; detail: string;
}

const DIR = new URL("../../data/", import.meta.url);
const CACHE = new URL("proof-cache.json", DIR);
const RELAYER_LOG = new URL("../../../relayer/data/intents.jsonl", import.meta.url);
const ROLES = ["maker", "auditor", "operator"];

interface Cache { lastBlock: number; rows: ProofRow[]; times: Record<string, number>; cosmos: Record<string, string> }
const load = (): Cache => (existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, "utf8")) : { lastBlock: (dep as any).deployBlock ?? 0, rows: [], times: {}, cosmos: {} });
const save = (c: Cache) => { mkdirSync(DIR, { recursive: true }); writeFileSync(CACHE, JSON.stringify(c)); };

const NAMES = ["ReleaseRegistry", "FleetRegistry", "Attestation", "MachineWallet", "FixChannel", "HardwareKeyRegistry", "IncidentFeed", "TrustJournal"] as const;
const ALL_ABI: Abi = NAMES.flatMap((n) => ((ABI as any)[n] ?? []) as Abi);
const addresses = NAMES
  .map((n) => (dep.contracts as any)[n] as Address).filter(Boolean)
  .concat(Object.values((dep as any).previous ?? {}) as Address[]); // superseded contracts stay in the proof history
const s = (h: unknown) => String(h).slice(0, 10) + "…";

function describe(name: string, a: any): Pick<ProofRow, "feature" | "detail" | "machineId"> | null {
  switch (name) {
    case "RoleKeyRegistered": return { feature: "maker", detail: `Bront Devices ${ROLES[a.role]} ML-DSA-87 key registered (proof of possession) ${s(a.keyHash)}` };
    case "RolesLockedEvent": return { feature: "maker", detail: "role keys locked" };
    case "ReleaseProposed": return { feature: "release", detail: `release #${a.releaseId} proposed: ${fmtV(Number(a.version))} manifest ${s(a.manifestHash)}` };
    case "ReleaseApprovalAdded": return { feature: "release", detail: `release #${a.releaseId}: ${ROLES[a.role]} approval (ML-DSA-87)` };
    case "ReleaseApproved": return { feature: "release", detail: `release #${a.releaseId} APPROVED ${fmtV(Number(a.version))} (2-of-3)` };
    case "ReleaseRevocationAdded": return { feature: "release", detail: `release #${a.releaseId}: ${ROLES[a.role]} revocation vote` };
    case "ReleaseRevoked": return { feature: "release", detail: `release #${a.releaseId} revoked` };
    case "ReleaseRecallVote": return { feature: "recall", detail: `release #${a.releaseId}: ${ROLES[a.role]} recall vote (severity ${a.severity})` };
    case "ReleaseRecalled": return { feature: "recall", detail: `release #${a.releaseId} RECALLED (severity ${a.severity}${Number(a.severity) === 2 ? ": payments stop" : ": advisory"})` };
    case "MachineRegistered": return { feature: "fleet", machineId: a.machineId, detail: `machine registered by the maker credential as ${Number(a.kind) === 1 ? "provider" : "consumer"}` };
    case "MachineRevokedEvent": return { feature: "fleet", machineId: a.machineId, detail: "machine revoked by the operator (ML-DSA-87)" };
    case "KemKeyBound": return { feature: "fleet", machineId: a.machineId, detail: `ML-KEM-1024 key bound to the machine's ML-DSA-87 identity ${s(a.kemKeyHash)}` };
    case "Attested": return { feature: "attestation", machineId: a.machineId, detail: `fresh attestation: ${fmtV(Number(a.version))} manifest ${s(a.manifestHash)}` };
    case "PolicySet": return { feature: "policy", machineId: a.machineId, detail: a.dailyCaps
      ? `operator policy: ${a.categories.length} categor${a.categories.length === 1 ? "y" : "ies"}, caps ${a.dailyCaps.map((c: bigint) => Number(c) / 1e6).join("/")} fUSD/day, per-payment max ${a.perTxMax.map((c: bigint) => Number(c) / 1e6).join("/")}${a.providers.length ? `, ${a.providers.length} approved provider(s)` : ", any trusted provider"}`
      : `operator policy: cap ${Number(a.dailyCap) / 1e6} fUSD/day, ${a.categories.length} categories` };
    case "OverrideUsed": return { feature: "policy", machineId: a.machineId, detail: `single-use operator override (ML-DSA-87) let one payment exceed the caps` };
    case "PasskeyVerified": return { feature: "hardware-key", machineId: a.machineId, detail: `payment signed with BOTH ML-DSA-87 and the hardware passkey (WebAuthn P-256)` };
    case "HardwareKeyBound": return { feature: "hardware-key", machineId: a.machineId, detail: `hardware passkey (P-256) bound to the machine's ML-DSA-87 identity` };
    case "Journaled": return { feature: "cross-vm", detail: `cross-VM journal: "${a.note}" written on the Native lane (CosmWasm) in the same tx` };
    case "InsurerRegistered": return { feature: "insurer", detail: `demo insurer ML-DSA-87 key (proof of possession) + ML-KEM-1024 key hash registered` };
    case "IncidentPosted": return { feature: "insurer", machineId: a.machineId === "0x" + "0".repeat(64) ? undefined : a.machineId, detail: `sealed incident report (kind ${a.kind}) for tx ${s(a.refTxHash)}, envelope ${s(a.envelopeHash)}` };
    case "Deposited": return { feature: "policy", machineId: a.machineId, detail: `funded ${Number(a.amount) / 1e6} fUSD` };
    case "PaymentEscrowed": return { feature: "payment", machineId: a.payer, detail: `paid ${Number(a.amount) / 1e6} fUSD into escrow for provider ${s(a.provider)}` };
    case "DeliveryConfirmed": return { feature: "payment", machineId: a.provider, detail: `provider receipt released escrow ${s(a.paymentId)} (result ${s(a.resultHash)})` };
    case "PaymentReclaimed": return { feature: "payment", machineId: a.payer, detail: `no receipt: payer reclaimed ${Number(a.amount) / 1e6} fUSD` };
    case "Withdrawn": return a.machineId ? { feature: "payment", machineId: a.machineId, detail: `machine withdrew ${Number(a.amount) / 1e6} fUSD` } : null;
    case "FixVote": return { feature: "fix", detail: `sealed fix ${s(a.fixId)}: ${ROLES[a.role]} signs publishFix` };
    case "FixPublished": return { feature: "fix", detail: `sealed fix PUBLISHED: release #${a.recalledReleaseId} -> #${a.fixedReleaseId}, envelope ${s(a.envelopeHash)}` };
    case "FixAcked": return { feature: "fix", machineId: a.machineId, detail: `machine installed the fix and acknowledged it (${a.delaySeconds}s after publish)` };
    default: return null; // ChallengeIssued etc.: noise
  }
}

const FEATURE_OF_ACTION: Record<string, ProofRow["feature"]> = {
  proposeRelease: "release", approveRelease: "release", activateRelease: "release", revokeRelease: "release", recallRelease: "recall",
  registerMachine: "fleet", revokeMachine: "fleet", bindKemKey: "fleet", requestChallenge: "attestation", submitAttestation: "attestation",
  dispute: "payment", finalize: "payment", resolveDispute: "payment", setVelocity: "policy", unfreeze: "policy", setPolicy: "policy", payService: "payment", confirmDelivery: "payment", reclaim: "payment", machineWithdraw: "payment",
  publishFix: "fix", ackFix: "fix", withdraw: "refusal",
  journalRevokeMachine: "cross-vm", journalRecallRelease: "cross-vm", journalPublishFix: "cross-vm", journalRevokeThenFail: "cross-vm",
  payServiceWithPasskey: "hardware-key", payServiceWithOverride: "policy", bindHardwareKey: "hardware-key", postIncident: "insurer",
};

let building: Promise<ProofRow[]> | null = null;
export const proofRows = () => (building ??= build().finally(() => (building = null)));

async function build(): Promise<ProofRow[]> {
  const c = load();
  const head = Number(await publicClient.getBlockNumber());
  // 1) events
  for (let from = c.lastBlock + 1; from <= head; from += 9_000) {
    const to = Math.min(from + 8_999, head);
    const logs = await publicClient.getLogs({ address: addresses, fromBlock: BigInt(from), toBlock: BigInt(to) });
    for (const l of parseEventLogs({ abi: ALL_ABI, logs }) as any[]) {
      const d = describe(l.eventName, l.args);
      if (!d) continue;
      c.rows.push({ block: Number(l.blockNumber), at: 0, logIndex: l.logIndex, evmHash: l.transactionHash, kind: l.eventName, result: "success", ...d });
    }
    c.lastBlock = to;
  }
  // 2) on-chain refusals recorded by the relayer (deliberately submitted, reverted txs)
  const seen = new Set(c.rows.filter((r) => r.result === "reverted").map((r) => r.evmHash));
  if (existsSync(RELAYER_LOG)) {
    for (const line of readFileSync(RELAYER_LOG, "utf8").split("\n")) {
      if (!line.includes('"reverted"')) continue;
      try {
        const e = JSON.parse(line);
        if (e.status !== "reverted" || !e.evmHash || seen.has(e.evmHash) || Number(e.blockNumber) < ((dep as any).deployBlock ?? 0)) continue;
        seen.add(e.evmHash);
        const reason = e.error?.name ? `${e.error.name}${e.error.args?.length ? `(${e.error.args.join(", ")})` : ""}` : "reverted";
        c.rows.push({
          block: Number(e.blockNumber), at: 0, logIndex: 0, evmHash: e.evmHash, cosmosHash: e.cosmosHash, explorerUrl: e.explorerUrl,
          feature: FEATURE_OF_ACTION[e.action] ?? "refusal", kind: `refused ${e.action}`, result: "reverted", reason,
          detail: `${e.action} refused on-chain: ${reason}`,
        });
      } catch { /* partial line */ }
    }
  }
  // 3) block times + Cosmos hashes for explorer links (bounded work per refresh)
  c.rows.sort((a, b) => b.block - a.block || b.logIndex - a.logIndex);
  let budget = 60;
  for (const r of c.rows) {
    if (!r.at) {
      const k = String(r.block);
      if (c.times[k] === undefined && budget-- > 0) c.times[k] = Number((await publicClient.getBlock({ blockNumber: BigInt(r.block) })).timestamp);
      r.at = c.times[k] ?? 0;
    }
    if (!r.cosmosHash) {
      if (c.cosmos[r.evmHash] === undefined && budget-- > 0) c.cosmos[r.evmHash] = (await cosmosHashOf(r.evmHash).catch(() => undefined)) ?? "";
      if (c.cosmos[r.evmHash]) r.cosmosHash = c.cosmos[r.evmHash];
    }
    if (r.cosmosHash && !r.explorerUrl) r.explorerUrl = explorerTx(r.cosmosHash);
  }
  save(c);
  return c.rows;
}

/** bront-1 lane for /proof: the gateway's records (QoreChain native txs: binds, check-ins, payments, anchors, withdrawals). */
export async function rollupRows(): Promise<ProofRow[]> {
  const g: any = await fetch("http://127.0.0.1:8820/state", { signal: AbortSignal.timeout(20_000) }).then((r) => r.json()).catch(() => null);
  if (!g) return [];
  const rows: ProofRow[] = [];
  const add = (r: { cosmosHash: string; detail: string; at: string; machineId?: string }) =>
    rows.push({ block: 0, at: Math.floor(Date.parse(r.at) / 1000), logIndex: 0, evmHash: "" as Hex, cosmosHash: r.cosmosHash, explorerUrl: `https://explore.qore.network/tx/${r.cosmosHash}`, feature: "rollup", kind: "bront-1", result: "success", machineId: r.machineId, detail: r.detail });
  for (const b of g.batches ?? []) {
    if (b.anchorTx) add({ cosmosHash: b.anchorTx, at: b.at || new Date(0).toISOString(), detail: `bront-1 batch ${b.index} anchored on QoreChain (ML-DSA-87), ${b.entries} inbox entries` });
    for (const p of b.posts ?? []) add({ cosmosHash: p.cosmosHash, at: p.at, machineId: p.machineId, detail: `bront-1 ${p.kind}${p.amount ? ` ${Number(p.amount) / 1e6} QOR` : ""}${p.providerId ? " to a trusted provider" : ""}` });
    for (const r of b.rejected ?? []) rows.push({ block: 0, at: Math.floor(Date.parse(r.at) / 1000), logIndex: 0, evmHash: "" as Hex, feature: "rollup", kind: "bront-1 rejected", result: "reverted", reason: r.reason, machineId: r.machineId, detail: `bront-1 gateway rejected a payment (reason ${r.code}: ${r.reason}) — never posted` });
    for (const w of b.withdrawalTxs ?? []) add({ cosmosHash: w.cosmosHash, at: b.at || new Date(0).toISOString(), detail: `bront-1 withdrawal #${w.index} paid on QoreChain after the challenge window` });
  }
  return rows;
}
