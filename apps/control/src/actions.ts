// What the maker, auditor and operator do (demo ML-DSA-87 keys, held server-side on the VPS), plus the
// attacker refusals for the dashboard. Every on-chain step goes through the relayer (single sender).
import { readFileSync, existsSync } from "node:fs";
import { decodeFunctionData, keccak256, toBytes, type Address, type Hex } from "viem";
import { deriveUnifiedAccount } from "@qorechain/sdk";
import {
  encodeApproveRelease, encodeMachinePoP, encodeOverride, encodeResolveDispute, encodeSetVelocity, encodeUnfreeze, encodeRecallRelease, encodeRegisterMachine, encodeRevokeMachine, encodeSetPolicy,
  category, keyHash, pubHex, sign, verify, KIND, type PQKey,
} from "@bront/pq";
import { ABI, loadDemoKeys, loadEnv, publicClient } from "@bront/scripts";
import { intent, type RelayerResult } from "./relayer-client.js";
import { dep, domain, classHash, freshNonce, deadline, read, fmtV, parseV, blockTime } from "./chain.js";
import { findMachine, upsertMachine, type MachineRecord } from "./store.js";

const keys = loadDemoKeys();
const ROLE = { maker: 0, auditor: 1, operator: 2 } as const;
const FUNDING = { agent: 5_000_000n, phone: 1_000_000n }; // fUSD (6 decimals), consumers only
export const CATEGORIES = ["COMPUTE", "CHARGING", "MAPS", "REPAIR"] as const;
/** consumer machines may buy these (operator policy) */
const CONSUMER_POLICY = [category("COMPUTE")];

export interface Step { title: string; expected?: { status: string; error?: string }; ok?: boolean; status?: string; error?: string; errorArgs?: unknown[]; evmHash?: string; cosmosHash?: string; explorerUrl?: string; note?: string }
const step = (title: string, r: RelayerResult, expected?: Step["expected"]): Step => ({
  title, expected, status: r.status, error: r.error?.name, errorArgs: r.error?.args, evmHash: r.evmHash, cosmosHash: r.cosmosHash, explorerUrl: r.explorerUrl,
  ok: expected ? r.status === expected.status && (!expected.error || r.error?.name === expected.error) : r.status === "success",
});

// ------------------------------------------------------------------ registration
export function shortCode(machineId: string) {
  return machineId.slice(2, 6).toUpperCase() + "-" + machineId.slice(-4).toUpperCase();
}

/** Validate a registration request (machine proof of possession checked locally before anything costs gas). */
export function checkRequest(b: any): MachineRecord {
  if (!/^0x[0-9a-fA-F]{64}$/.test(b?.machineId ?? "")) throw new Error("machineId must be bytes32 hex");
  if (!["agent", "phone"].includes(b.kind)) throw new Error("kind must be agent|phone");
  if (!["bront-edge-node", "bront-phone-web"].includes(b.deviceClass)) throw new Error("unknown device class");
  const role = (b.role ?? "consumer") as "consumer" | "provider";
  if (!["consumer", "provider"].includes(role)) throw new Error("role must be consumer|provider");
  if (role === "provider" && !(CATEGORIES as readonly string[]).includes(b.category)) throw new Error("provider category must be one of " + CATEGORIES.join(", "));
  const pubkey = b.pubkey as Hex;
  if (!/^0x[0-9a-fA-F]+$/.test(pubkey) || pubkey.length !== 2 + 2592 * 2) throw new Error("pubkey must be a 2592-byte ML-DSA-87 key");
  const kh = keccak256(pubkey);
  if (kh.toLowerCase() !== b.machineId.toLowerCase()) throw new Error("machineId must be keccak256(pubkey)");
  const pop = encodeMachinePoP(domain("FleetRegistry"), { machineId: b.machineId, machineKeyHash: kh });
  if (!verify(pubkey, pop, b.popSig)) throw new Error("proof of possession does not verify (ML-DSA-87)");
  return {
    machineId: b.machineId, label: String(b.label ?? b.kind).slice(0, 40), kind: b.kind, deviceClass: b.deviceClass,
    role, category: role === "provider" ? b.category : undefined,
    keyHash: kh, pubkey, popSig: b.popSig, status: "pending", createdAt: new Date().toISOString(), shortCode: shortCode(b.machineId), txs: [],
  };
}

/** Maker credential + machine PoP on-chain, operator policy, fUSD funding. */
export async function approveRegistration(machineId: string): Promise<MachineRecord> {
  const rec = findMachine(machineId);
  if (!rec) throw new Error("unknown machine request");
  const onChain = await read<any>("FleetRegistry", "getMachine", [rec.machineId]);
  const record = (title: string, r: RelayerResult) => { rec.txs.push({ step: title, evmHash: r.evmHash, explorerUrl: r.explorerUrl, status: r.status, error: r.error?.name }); upsertMachine(rec); return r; };
  if (!onChain.registered) {
    const nonce = await freshNonce("FleetRegistry", keyHash(keys.maker));
    const dl = await deadline();
    const provider = rec.role === "provider";
    const kind = provider ? KIND.PROVIDER : KIND.CONSUMER;
    const serviceCategory = provider ? category(rec.category!) : (("0x" + "0".repeat(64)) as Hex);
    const msg = encodeRegisterMachine(domain("FleetRegistry"), {
      machineId: rec.machineId, deviceClass: classHash(rec.deviceClass), machineKeyHash: rec.keyHash, kind, serviceCategory, nonce, deadline: dl,
    });
    const what = provider ? rec.category + " provider" : "consumer";
    const r = record("Bront Devices (maker) registers the machine as " + what + " (ML-DSA-87 credential + machine PoP)", await intent("registerMachine", [
      rec.machineId, classHash(rec.deviceClass), kind, serviceCategory, rec.pubkey, pubHex(keys.maker), sign(keys.maker, msg), rec.popSig, nonce, dl,
    ]));
    if (r.status !== "success") { rec.status = "failed"; upsertMachine(rec); return rec; }
  }
  if (rec.role === "provider") { rec.status = "registered"; upsertMachine(rec); return rec; } // providers earn; no spending policy
  if (!(await read<boolean>("MachineWallet", "isCategoryAllowed", [rec.machineId, CONSUMER_POLICY[0]]))) {
    const nonce = await freshNonce("MachineWallet", keyHash(keys.operator));
    const dl = await deadline();
    const cap = BigInt(dep.params.dailyCap);
    const perTx = cap / 4n; // one payment may use at most a quarter of the day's budget
    const caps = [cap], maxes = [perTx], providers: Hex[] = []; // any trusted COMPUTE provider
    const msg = encodeSetPolicy(domain("MachineWallet"), { machineId: rec.machineId, categories: CONSUMER_POLICY, dailyCaps: caps, perTxMax: maxes, providers, nonce, deadline: dl });
    record("operator sets spending policy: COMPUTE, daily cap + per-payment max (ML-DSA-87)", await intent("setPolicy", [rec.machineId, CONSUMER_POLICY, caps, maxes, providers, pubHex(keys.operator), nonce, dl, sign(keys.operator, msg)]));
  }
  if ((await read<bigint>("MachineWallet", "balanceOf", [rec.machineId])) === 0n) {
    const amount = FUNDING[rec.kind];
    if (existsSync(new URL("../../../../keys/relayer-funding.ed25519", import.meta.url)) && process.env.FUND_DIRECT !== "1") {
      // second cap (description §6): fund through the relayer's RULE-BOUND authenticator key (x/abstractaccount
      // SpendingRule: fUSD only, <= 2 fUSD per execution, <= 10 fUSD per day, only approve + deposit), MsgExecuteEVM
      const { executeAsFundingKey } = await import("@bront/scripts/dist/spending-rules.js");
      const { encodeFunctionData, erc20Abi, parseAbi } = await import("viem");
      const chunk = 1_000_000n;
      for (let left = amount; left > 0n; left -= chunk) {
        const amt = left < chunk ? left : chunk;
        const ap = await executeAsFundingKey(dep.contracts.fUSD as string, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [dep.contracts.MachineWallet as Address, amt] }));
        rec.txs.push({ step: `rule-bound funding key approves ${Number(amt) / 1e6} fUSD (MsgExecuteEVM under a native spending rule)`, explorerUrl: ap.explorerUrl, status: ap.success ? "success" : "refused", error: ap.success ? undefined : String(ap.reason) });
        if (!ap.success) break;
        const dp = await executeAsFundingKey(dep.contracts.MachineWallet as string, encodeFunctionData({ abi: parseAbi(["function deposit(bytes32,uint256)"]), functionName: "deposit", args: [rec.machineId, amt] }));
        rec.txs.push({ step: `rule-bound funding key deposits ${Number(amt) / 1e6} fUSD`, explorerUrl: dp.explorerUrl, status: dp.success ? "success" : "refused", error: dp.success ? undefined : String(dp.reason) });
        upsertMachine(rec);
        if (!dp.success) break;
      }
    }
    // the rule-bound key is capped per day (native spending rule): if it refused, fund through the relayer directly
    if ((await read<bigint>("MachineWallet", "balanceOf", [rec.machineId])) === 0n) {
      record(`approve exactly ${Number(amount) / 1e6} fUSD`, await intent("approve", [dep.contracts.MachineWallet, amount]));
      record(`deposit ${Number(amount) / 1e6} fUSD`, await intent("deposit", [rec.machineId, amount]));
    }
  }
  rec.status = "registered";
  upsertMachine(rec);
  return rec;
}

export async function revokeMachine(machineId: Hex): Promise<Step[]> {
  const nonce = await freshNonce("FleetRegistry", keyHash(keys.operator));
  const dl = await deadline();
  const msg = encodeRevokeMachine(domain("FleetRegistry"), { machineId, nonce, deadline: dl });
  // 10.5: through TrustJournal — the EVM revocation and a Native-lane journal receipt in ONE transaction (atomic)
  const action = dep.contracts.TrustJournal ? "journalRevokeMachine" : "revokeMachine";
  return [step("operator revokes the machine (ML-DSA-87) + cross-VM journal entry on the Native lane", await intent(action, [machineId, pubHex(keys.operator), nonce, dl, sign(keys.operator, msg)]))];
}

// ------------------------------------------------------------------ releases (2-of-3)
async function signApproval(k: PQKey, role: number, rel: { releaseId: bigint; deviceClass: Hex; version: number; manifestHash: Hex }) {
  const nonce = await freshNonce("ReleaseRegistry", keyHash(k));
  const dl = await deadline();
  const msg = encodeApproveRelease(domain("ReleaseRegistry"), { ...rel, role, nonce, deadline: dl });
  return [rel.releaseId, role, pubHex(k), nonce, dl, sign(k, msg)];
}

/** Propose + maker & auditor approve (2-of-3 ML-DSA-87) + activate. */
export async function approveRelease(deviceClassLabel: string, versionStr: string, manifestHash: Hex): Promise<Step[]> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(manifestHash)) throw new Error("manifestHash must be bytes32 hex");
  const deviceClass = classHash(deviceClassLabel);
  const version = parseV(versionStr);
  const steps: Step[] = [];
  const p = await intent("proposeRelease", [deviceClass, version, manifestHash]);
  steps.push(step(`propose ${deviceClassLabel} ${fmtV(version)}`, p));
  if (p.status !== "success") return steps;
  const rel = { releaseId: BigInt(p.returnValue!.releaseId), deviceClass, version, manifestHash };
  for (const role of ["maker", "auditor"] as const) {
    steps.push(step(`${role} approves (ML-DSA-87)`, await intent("approveRelease", await signApproval(keys[role], ROLE[role], rel))));
  }
  steps.push(step(`activate ${fmtV(version)} (2-of-3 quorum)`, await intent("activateRelease", [rel.releaseId])));
  return steps;
}

// ------------------------------------------------------------------ recall (9.1): 2 distinct roles, same reason + severity
export async function recallRelease(releaseId: bigint, reason: string, severity: 1 | 2, roles: ("maker" | "auditor" | "operator")[] = ["maker", "auditor"]): Promise<Step[]> {
  const reasonHash = keccak256(toBytes(reason));
  const steps: Step[] = [];
  for (const role of roles) {
    const k = keys[role];
    const nonce = await freshNonce("ReleaseRegistry", keyHash(k));
    const dl = await deadline();
    const msg = encodeRecallRelease(domain("ReleaseRegistry"), { releaseId, reasonHash, severity, role: ROLE[role], nonce, deadline: dl });
    steps.push(step(role + " signs the recall of release #" + releaseId + " (severity " + severity + ", ML-DSA-87)",
      await intent(dep.contracts.TrustJournal ? "journalRecallRelease" : "recallRelease", [releaseId, reasonHash, severity, ROLE[role], pubHex(k), nonce, dl, sign(k, msg)])));
  }
  return steps;
}

// ------------------------------------------------------------------ demo refusals (real reverts)
const attackerAddr = async (): Promise<Address> => (await deriveUnifiedAccount(loadEnv().RELAYER_MNEMONIC, 2)).evm as Address;
const EDGE = "bront-edge-node";

export async function demoAttackerPush(): Promise<Step[]> {
  const deviceClass = classHash(EDGE);
  const last = Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [deviceClass]));
  const v = (last || 1_000_000) + 1_000;
  const evil = keccak256(toBytes(`MALICIOUS build ${fmtV(v)}`));
  const steps: Step[] = [];
  const p = await intent("proposeRelease", [deviceClass, v, evil]);
  steps.push(step(`attacker proposes ${fmtV(v)} (proposals are open; approval is what counts)`, p));
  if (p.status !== "success") return steps;
  const id = BigInt(p.returnValue!.releaseId);
  steps.push(step(`attacker activates ${fmtV(v)} with a classical key only`, await intent("activateRelease", [id], true), { status: "reverted", error: "NoQuorum" }));
  // forge a maker approval: maker's PUBLIC key + attacker's own signature
  const forged = await signApproval(keys.attacker, 0, { releaseId: id, deviceClass, version: v, manifestHash: evil });
  forged[2] = pubHex(keys.maker);
  steps.push(step("attacker forges a maker approval (maker public key, attacker signature)", await intent("approveRelease", forged, true), { status: "reverted", error: "InvalidPQSignature" }));
  return steps;
}

export async function demoRollback(): Promise<Step[]> {
  const deviceClass = classHash(EDGE);
  const last = Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [deviceClass]));
  const old = last >= 1_001_000 ? last - 1_000 : 900_000;
  return [step(`push older ${fmtV(old)} (approved is ${last ? fmtV(last) : "none"})`,
    await intent("proposeRelease", [deviceClass, old, keccak256(toBytes(`old build ${fmtV(old)}`))], true), { status: "reverted", error: "VersionRollback" })];
}

/** Take the latest REAL attestation an agent submitted (public calldata on-chain) and replay it. */
export async function demoReplay(): Promise<Step[]> {
  const head = await publicClient.getBlockNumber();
  const ev = (ABI.Attestation as any[]).find((x) => x.type === "event" && x.name === "Attested");
  let logs: any[] = [];
  // Diana's RPC rejects eth_getLogs ranges above ~10k blocks: scan backwards in 9,000-block chunks
  for (let to = head; logs.length === 0 && to > 0n && head - to < 90_000n; to -= 9_000n) {
    logs = await publicClient.getLogs({ address: dep.contracts.Attestation as Address, event: ev, fromBlock: to > 9_000n ? to - 8_999n : 0n, toBlock: to });
  }
  // newest attestation of a machine that is still ACTIVE (a revoked machine is refused earlier: MachineRevoked)
  let last: any;
  for (const l of [...logs].reverse()) {
    const m = await read<any>("FleetRegistry", "getMachine", [l.args.machineId]);
    if (m.registered && !m.revoked) { last = l; break; }
  }
  if (!last) return [{ title: "no attestation of an active machine found yet to replay", ok: false, note: "wait for an agent cycle" }];
  const tx = await publicClient.getTransaction({ hash: last.transactionHash });
  const { args } = decodeFunctionData({ abi: ABI.Attestation, data: tx.input });
  return [step(`replay the attestation from tx ${last.transactionHash.slice(0, 12)}… (copied from public calldata)`,
    await intent("submitAttestation", args as unknown[], true), { status: "reverted", error: "ChallengeUsed" })];
}

/** Side by side: the relayer's classical key (imagine it stolen) vs the weak control wallet and vs BRONT. */
export async function demoClassical(): Promise<Step[]> {
  const to = await attackerAddr();
  const steps: Step[] = [];
  const weakBal = await read<bigint>("fUSD", "balanceOf", [dep.contracts.ClassicalMachineWallet]);
  const amt = weakBal < 250_000n ? weakBal : 250_000n;
  if (amt > 0n) steps.push(step(`stolen classical key drains the WEAK control wallet (${Number(amt) / 1e6} fUSD to attacker)`, await intent("withdraw", [to, amt]), { status: "success" }));
  else steps.push({ title: "weak control wallet already empty", ok: true, note: "drained in earlier runs" });
  // same key vs BRONT: forge the operator's signature to lift the machine's cap and open every category
  const agent = (await import("./store.js")).loadMachines().find((m) => m.kind === "agent" && m.status === "registered" && m.role !== "provider");
  if (!agent) return [...steps, { title: "no BRONT machine registered yet", ok: false }];
  const nonce = await freshNonce("MachineWallet", keyHash(keys.attacker));
  const dl = await deadline();
  const all = CATEGORIES.map((c) => category(c));
  const huge = all.map(() => 10n ** 12n);
  const msg = encodeSetPolicy(domain("MachineWallet"), { machineId: agent.machineId, categories: all, dailyCaps: huge, perTxMax: huge, providers: [], nonce, deadline: dl });
  steps.push(step("same stolen key tries to rewrite the machine's spending policy on BRONT (forged operator signature)",
    await intent("setPolicy", [agent.machineId, all, huge, huge, [], pubHex(keys.operator), nonce, dl, sign(keys.attacker, msg)], true), { status: "reverted", error: "InvalidPQSignature" }));
  return steps;
}

// ------------------------------------------------------------------ agents (local HTTP, 127.0.0.1)
export const AGENT_PORTS = (process.env.AGENT_PORTS ?? "8811,8812").split(",").map(Number);
export async function agentStatus(port: number) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/status`, { signal: AbortSignal.timeout(15_000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export async function demoAgent(port: number, what: "overspend" | "pay-now" | "override"): Promise<Step[]> {
  const r = await fetch(`http://127.0.0.1:${port}/demo/${what}`, { method: "POST" });
  const b = await r.json();
  if (what === "overspend") {
    const err = b.limit === "daily cap" ? "OverDailyCap" : "OverPerTxMax";
    return [step(`agent tries to spend over its ${b.limit ?? "limit"}`, b, { status: "reverted", error: err })];
  }
  if (what === "override") return [step("agent pays ABOVE its per-payment maximum with a single-use operator override (ML-DSA-87)", b, { status: "success" })];
  return [step("agent pays the service provider now", b, { status: "success" })];
}

/** Operator (ML-DSA-87) allows ONE payment above the caps: signs Override(machineId, paymentHash, expiresAt). */
export async function operatorOverride(machineId: Hex, paymentHash: Hex) {
  const rec = findMachine(machineId);
  if (!rec || rec.status !== "registered" || rec.role === "provider") throw Object.assign(new Error("unknown consumer machine"), { status: 404 });
  if (!/^0x[0-9a-fA-F]{64}$/.test(paymentHash)) throw Object.assign(new Error("paymentHash must be bytes32"), { status: 400 });
  const expiresAt = (await blockTime()) + 600n;
  const msg = encodeOverride(domain("MachineWallet"), { machineId, paymentHash, expiresAt });
  return { expiresAt: expiresAt.toString(), operatorPubkey: pubHex(keys.operator), operatorSig: sign(keys.operator, msg) };
}

// ------------------------------------------------------------------ v5: disputes + velocity freeze (operator, ML-DSA-87)
export async function resolveDispute(paymentId: Hex, payProvider: boolean): Promise<Step[]> {
  const nonce = await freshNonce("MachineWallet", keyHash(keys.operator));
  const dl = await deadline();
  const msg = encodeResolveDispute(domain("MachineWallet"), { paymentId, payProvider, nonce, deadline: dl });
  const what = payProvider ? "pays the provider" : "refunds the payer";
  return [step(`operator decides the disputed payment: ${what} (ML-DSA-87)`, await intent("resolveDispute", [paymentId, payProvider, nonce, dl, pubHex(keys.operator), sign(keys.operator, msg)]))];
}

export async function setVelocity(machineId: Hex, max: number, force = false): Promise<Step[]> {
  const nonce = await freshNonce("MachineWallet", keyHash(keys.operator));
  const dl = await deadline();
  const msg = encodeSetVelocity(domain("MachineWallet"), { machineId, maxPaymentsPerHour: max, nonce, deadline: dl });
  const label = max === 0 ? "back to the default" : `${max} per hour`;
  return [step(`operator sets the machine's payment velocity limit: ${label} (ML-DSA-87)`, await intent("setVelocity", [machineId, max, nonce, dl, pubHex(keys.operator), sign(keys.operator, msg)], force))];
}

export async function unfreeze(machineId: Hex): Promise<Step[]> {
  const nonce = await freshNonce("MachineWallet", keyHash(keys.operator));
  const dl = await deadline();
  const msg = encodeUnfreeze(domain("MachineWallet"), { machineId, nonce, deadline: dl });
  return [step("operator unfreezes the machine (ML-DSA-87)", await intent("unfreeze", [machineId, nonce, dl, pubHex(keys.operator), sign(keys.operator, msg)]))];
}

// ------------------------------------------------------------------ phone firmware (= deployed web build)
export function phoneFirmware() {
  const web = new URL("../../../web/", import.meta.url);
  const version = JSON.parse(readFileSync(new URL("package.json", web), "utf8")).version as string;
  const idFile = new URL(".next/BUILD_ID", web);
  const buildId = existsSync(idFile) ? readFileSync(idFile, "utf8").trim() : "dev";
  const manifestHash = keccak256(toBytes(`bront-phone-web:${version}:${buildId}`));
  return { deviceClass: "bront-phone-web", version, versionUint: parseV(version), buildId, manifestHash, label: "web build (honest label: a page build hash, not hardware)" };
}
