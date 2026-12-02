// BRONT relayer core: turn an ML-DSA-signed intent into exactly one allowed contract call.
// The relayer holds NO ML-DSA keys and cannot forge actions: every signed action is checked on-chain
// by the contract (PQAuth._verifyPQ -> pqcVerify 0x0A01). It only pays gas with its classical EVM key,
// inside a scoped EVM window (DEPLOYMENTS.md). Relayer pattern credited to fest project RedZone (README).
// viem APIs used: simulateContract, writeContract, sendTransaction, encodeFunctionData, decodeErrorResult,
// parseEventLogs (https://viem.sh/docs).
import { appendFileSync, mkdirSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeErrorResult,
  encodeFunctionData,
  parseEventLogs,
  type Abi,
  type AbiFunction,
  type Address,
  type Hex,
} from "viem";
import { classifyEvmWindowRejection } from "@qorechain/evm/window";
import { ABI, publicClient, walletClient, windowStatus, loadDeployment, cosmosHashOf, explorerTx, json } from "@bront/scripts";

/** Allowlist: action -> contract. Nothing else can be called through the relayer. */
export const ACTIONS = {
  proposeRelease: "ReleaseRegistry",
  approveRelease: "ReleaseRegistry",
  activateRelease: "ReleaseRegistry",
  revokeRelease: "ReleaseRegistry",
  recallRelease: "ReleaseRegistry",
  registerMachine: "FleetRegistry",
  revokeMachine: "FleetRegistry",
  bindKemKey: "FleetRegistry",
  requestChallenge: "Attestation",
  submitAttestation: "Attestation",
  setPolicy: "MachineWallet",
  payService: "MachineWallet",
  confirmDelivery: "MachineWallet",
  reclaim: "MachineWallet",
  /** MachineWallet.withdraw (machine-signed cash-out); named apart from the weak wallet's withdraw below. */
  machineWithdraw: "MachineWallet",
  publishFix: "FixChannel",
  ackFix: "FixChannel",
  // v4
  payServiceWithPasskey: "MachineWallet",
  payServiceWithOverride: "MachineWallet",
  bindHardwareKey: "HardwareKeyRegistry",
  postIncident: "IncidentFeed",
  // v5: dispute window + velocity freeze
  dispute: "MachineWallet",
  finalize: "MachineWallet",
  resolveDispute: "MachineWallet",
  setVelocity: "MachineWallet",
  unfreeze: "MachineWallet",
  // 10.5: the same role-signed actions, forwarded through TrustJournal (EVM action + Native journal entry, atomic)
  journalRevokeMachine: "TrustJournal",
  journalRecallRelease: "TrustJournal",
  journalPublishFix: "TrustJournal",
  journalRevokeThenFail: "TrustJournal",
  /** Funding a machine (local callers only): approve the EXACT amount, then deposit. */
  approve: "fUSD",
  deposit: "MachineWallet",
  /** DELIBERATELY WEAK control contract: the relayer's classical key IS its owner (the "stolen key" demo). */
  withdraw: "ClassicalMachineWallet",
} as const;
export type Action = keyof typeof ACTIONS;
/** Relayer action names that differ from the contract function name. */
const FN: Partial<Record<Action, string>> = {
  machineWithdraw: "withdraw",
  journalRevokeMachine: "revokeMachine",
  journalRecallRelease: "recallRelease",
  journalPublishFix: "publishFix",
  journalRevokeThenFail: "revokeThenFailNative",
};
export const fnName = (a: Action): string => FN[a] ?? a;

/** What a PUBLIC caller (internet, via Caddy) may submit: a machine's own signed actions only. */
export const PUBLIC_ACTIONS = new Set<Action>([
  "requestChallenge", "submitAttestation", "payService", "confirmDelivery", "reclaim", "bindKemKey", "ackFix",
  "payServiceWithPasskey", "bindHardwareKey",
  // v5: the payer's own signed dispute; finalize needs no signature (fixed by the receipt + the window)
  "dispute", "finalize",
]);

/** Global budget for public forced (on-chain refusal) submissions. */
export const PUBLIC_FORCED_PER_HOUR = Number(process.env.PUBLIC_FORCED_PER_HOUR ?? 20);
let forcedTimes: number[] = [];
export function takePublicForced(): boolean {
  const now = Date.now();
  forcedTimes = forcedTimes.filter((t) => now - t < 3_600_000);
  if (forcedTimes.length >= PUBLIC_FORCED_PER_HOUR) return false;
  forcedTimes.push(now);
  return true;
}

/** Gas used when deliberately submitting an intent that simulation says will revert (real on-chain refusal). */
export const FORCED_GAS = 900_000n;

export class IntentError extends Error {
  constructor(public status: number, public body: Record<string, unknown>) {
    super(String(body.error ?? body.refused ?? "intent error"));
  }
}

/** All custom errors of the four BRONT contracts, for decoding reverts from any of them. */
const ERRORS_ABI: Abi = Object.values(ABI).flatMap((abi) => (abi as Abi).filter((i) => i.type === "error"));

export function decodeRevert(data: Hex | undefined): { name: string; args: unknown[] } | undefined {
  if (!data || data === "0x") return undefined;
  try {
    const r = decodeErrorResult({ abi: ERRORS_ABI, data });
    return { name: r.errorName, args: (r.args ?? []) as unknown[] };
  } catch {
    return undefined;
  }
}

function fnAbi(action: Action): AbiFunction {
  const f = (ABI[ACTIONS[action]] as Abi).find((i) => i.type === "function" && i.name === fnName(action)) as AbiFunction | undefined;
  if (!f) throw new Error(`ABI has no function ${action}`);
  return f;
}

/** JSON args -> viem args, driven by the ABI types (uint>48 bits -> bigint; small uints -> number). */
export function coerceArgs(action: Action, raw: unknown): unknown[] {
  const f = fnAbi(action);
  if (!Array.isArray(raw) || raw.length !== f.inputs.length) {
    throw new IntentError(400, { error: `args must be an array of ${f.inputs.length}`, inputs: f.inputs.map((i) => `${i.type} ${i.name}`) });
  }
  // ABI-driven: tuples (structs, e.g. PayArgs / WebAuthnAuth) accept an object keyed by component name or an array
  const conv = (type: string, v: unknown, components?: readonly any[]): unknown => {
    if (type.endsWith("[]")) {
      if (!Array.isArray(v)) throw new IntentError(400, { error: `${type} must be an array` });
      return v.map((x) => conv(type.slice(0, -2), x, components));
    }
    if (type === "tuple") {
      if (!v || typeof v !== "object") throw new IntentError(400, { error: "tuple must be an object or array" });
      const comps = components ?? [];
      const get = (c: any, i: number) => (Array.isArray(v) ? v[i] : (v as Record<string, unknown>)[c.name]);
      return Object.fromEntries(comps.map((c: any, i: number) => [c.name, conv(c.type, get(c, i), c.components)]));
    }
    const m = type.match(/^u?int(\d*)$/);
    if (m) {
      const bits = Number(m[1] || 256);
      const b = BigInt(v as string | number);
      return bits <= 48 ? Number(b) : b;
    }
    if (type === "bool") return v === true || v === "true";
    if (typeof v !== "string") throw new IntentError(400, { error: `${type} must be a string` });
    return v;
  };
  const out = f.inputs.map((inp, i) => conv(inp.type, raw[i], (inp as any).components));
  // full ABI validation (types, sizes) — throws on any mismatch
  try {
    encodeFunctionData({ abi: [f], functionName: fnName(action), args: out } as any);
  } catch (e) {
    throw new IntentError(400, { error: "args do not match the ABI", detail: (e as Error).message.split("\n")[0] });
  }
  return out;
}

export interface IntentResult {
  action: Action;
  status: "success" | "reverted";
  evmHash: Hex;
  cosmosHash?: string;
  explorerUrl?: string;
  gasUsed: string;
  blockNumber: string;
  error?: { name: string; args: unknown[] };
  returnValue?: Record<string, unknown>;
}

// ----- single sender, one queue (one EVM nonce) -----
let tail: Promise<unknown> = Promise.resolve();
export function enqueue<T>(fn: () => Promise<T>): Promise<T> {
  const run = tail.then(fn, fn);
  tail = run.catch(() => undefined);
  return run;
}

const LOG_DIR = new URL("../../data/", import.meta.url);
function logIntent(entry: Record<string, unknown>) {
  mkdirSync(LOG_DIR, { recursive: true });
  appendFileSync(new URL("intents.jsonl", LOG_DIR), JSON.stringify({ at: new Date().toISOString(), ...entry }, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) + "\n");
}

export async function submitIntent(
  body: { action?: string; args?: unknown; submitIfReverts?: boolean },
  opts: { public?: boolean; wallet?: Awaited<ReturnType<typeof walletClient>> } = {},
): Promise<IntentResult> {
  const action = body.action as Action;
  if (!action || !(action in ACTIONS)) throw new IntentError(400, { error: "unknown action", allowed: Object.keys(ACTIONS) });
  if (opts.public) {
    if (!PUBLIC_ACTIONS.has(action)) throw new IntentError(403, { error: "action not allowed from the public internet", allowed: [...PUBLIC_ACTIONS] });
    // A machine (e.g. the phone page) may ask for its refusal to be recorded ON-CHAIN, but forced reverts
    // cost real gas, so the whole internet shares a small hourly budget.
    if (body.submitIfReverts && !takePublicForced()) {
      throw new IntentError(429, { error: "public forced-submission budget used up for this hour", budgetPerHour: PUBLIC_FORCED_PER_HOUR });
    }
  }
  const args = coerceArgs(action, body.args);
  const d = loadDeployment();
  const contract = ACTIONS[action];
  const address = d.contracts[contract] as Address;
  const abi = ABI[contract] as Abi;
  const functionName = fnName(action);

  return enqueue(async () => {
    // opts.wallet: relay-self — anyone's own EVM account submits the same ML-DSA-signed intent (no BRONT relayer)
    const wallet = opts.wallet ?? (await walletClient());
    // 1) simulate
    let simError: { name: string; args: unknown[] } | undefined;
    try {
      await publicClient.simulateContract({ address, abi, functionName, args, account: wallet.account } as any);
    } catch (e) {
      const reverted = e instanceof BaseError ? (e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null) : null;
      simError = reverted?.data
        ? { name: reverted.data.errorName, args: (reverted.data.args ?? []) as unknown[] }
        : decodeRevert((reverted as any)?.raw) ?? { name: "Unknown", args: [String((e as Error).message).split("\n")[0]] };
      if (!body.submitIfReverts) {
        logIntent({ action, refused: "simulation", error: simError });
        throw new IntentError(422, { refused: "simulation", action, error: simError, hint: "set submitIfReverts:true to get a real on-chain revert" });
      }
    }
    // 2) window guard for the BRONT relayer (never opened automatically); a self-relayer's own account is left to the chain
    const w = opts.wallet ? undefined : await windowStatus();
    if (w && (!w.live || w.remainingTxs < 3n)) {
      throw new IntentError(503, { window: "exhausted-or-closed", remainingTxs: w.remainingTxs.toString(), remainingBlocks: w.remainingBlocks.toString(), fix: "node scripts/dist/window.js renew" });
    }
    // 3) send
    let hash: Hex;
    try {
      hash = simError
        ? await wallet.sendTransaction({ to: address, data: encodeFunctionData({ abi, functionName, args } as any), gas: FORCED_GAS })
        : await wallet.writeContract({ address, abi, functionName, args } as any);
    } catch (e) {
      const kind = classifyEvmWindowRejection(e);
      throw new IntentError(kind ? 503 : 502, { error: "broadcast refused", window: kind ?? null, detail: String((e as Error).message).split("\n")[0] });
    }
    const r = await publicClient.waitForTransactionReceipt({ hash });
    const result: IntentResult = {
      action,
      status: r.status,
      evmHash: hash,
      gasUsed: r.gasUsed.toString(),
      blockNumber: r.blockNumber.toString(),
      ...(r.status === "reverted" ? { error: simError ?? { name: "Unknown", args: [] } } : {}),
    };
    if (r.status === "success") {
      const logs = parseEventLogs({ abi, logs: r.logs }) as any[];
      const proposed = logs.find((l) => l.eventName === "ReleaseProposed");
      const challenge = logs.find((l) => l.eventName === "ChallengeIssued");
      const escrowed = logs.find((l) => l.eventName === "PaymentEscrowed");
      const fixVote = logs.find((l) => l.eventName === "FixVote");
      const fixPublished = logs.find((l) => l.eventName === "FixPublished");
      const recalled = logs.find((l) => l.eventName === "ReleaseRecalled");
      const incident = logs.find((l) => l.eventName === "IncidentPosted");
      const frozenEv = logs.find((l) => l.eventName === "MachineFrozenByVelocity");
      if (incident) result.returnValue = { refTxHash: incident.args.refTxHash };
      if (proposed) result.returnValue = { releaseId: proposed.args.releaseId.toString() };
      if (challenge) result.returnValue = { challenge: challenge.args.challenge, expiresAtBlock: challenge.args.expiresAtBlock.toString() };
      if (escrowed) result.returnValue = { paymentId: escrowed.args.paymentId, amount: escrowed.args.amount.toString() };
      if (fixVote) result.returnValue = { fixId: fixVote.args.fixId, published: !!fixPublished };
      if (recalled) result.returnValue = { recalled: true, releaseId: recalled.args.releaseId.toString() };
      // v5: over the velocity limit the tx succeeds but NO payment is made; the machine is frozen
      if (frozenEv) result.returnValue = { frozen: true, paymentsThisHour: frozenEv.args.paymentsThisHour.toString(), limit: Number(frozenEv.args.limit) };
    }
    result.cosmosHash = await cosmosHashOf(hash);
    if (result.cosmosHash) result.explorerUrl = explorerTx(result.cosmosHash);
    logIntent(result as unknown as Record<string, unknown>);
    return result;
  });
}

export async function health() {
  const d = loadDeployment();
  const w = await windowStatus();
  const bal = await publicClient.getBalance({ address: d.relayer.evm });
  return JSON.parse(json({ relayer: d.relayer, balanceQOR: Number(bal) / 1e18, window: w, actions: Object.keys(ACTIONS) }));
}
