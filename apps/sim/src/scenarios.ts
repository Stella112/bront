// The seven BRONT demo scenarios (build prompt §3) as independent, state-aware functions.
// Shared by the CLI (demo.ts) and the dashboard control service (control.ts).
// Robots, bundle server and installs are SIMULATED; ML-DSA-87 signatures, pqcVerify checks and txs are REAL.
// Every refusal is submitted with submitIfReverts, so it is a mined, reverted tx with a decoded error.
import { keccak256, toBytes, type Hex } from "viem";
import { pubHex } from "@bront/pq";
import { loadDemoKeys, DEVICE_CLASS } from "@bront/scripts";
import { intent, type RelayerResult } from "./relayer-client.js";
import { Robot } from "./robot.js";
import { Attacker } from "./attacker.js";
import { approveIntent, revokeMachine, signApproval, ROLE_ID, type ReleaseInfo } from "./roles.js";
import { saveBundle, type Bundle } from "./bundle.js";
import { dep, read, blockTime } from "./chain.js";

export type Expect = { status: "success" | "reverted"; error?: string };
export interface Step {
  scenario: number;
  title: string;
  expected: Expect;
  ok: boolean;
  status?: string;
  error?: string;
  errorArgs?: unknown[];
  evmHash?: string;
  cosmosHash?: string;
  explorerUrl?: string;
  gasUsed?: string;
  note?: string;
}

export const SCENARIOS: Record<number, { title: string; expected: string }> = {
  1: { title: "Maker, auditor and operator approve the next release (2-of-3); robots install it", expected: "Release approved; robots verify locally, install (simulated), attest" },
  2: { title: "Attacker with only a classical EVM key pushes a release", expected: "Reverts: NoQuorum; forged approval reverts InvalidPQSignature" },
  3: { title: "Push an older version", expected: "Reverts: VersionRollback" },
  4: { title: "Robot replays an old attestation", expected: "Reverts: ChallengeUsed" },
  5: { title: "Revoked robot requests charging", expected: "Reverts: MachineRevoked" },
  6: { title: "Healthy robot buys charging", expected: "Payment succeeds" },
  7: { title: "Robot exceeds its daily cap", expected: "Reverts: OverDailyCap" },
};

export const fmtV = (v: number) => `v${Math.floor(v / 1e6)}.${Math.floor((v % 1e6) / 1e3)}.${v % 1e3}`;
const manifest = (v: number): Hex => keccak256(toBytes(`BRONT robot firmware ${fmtV(v)} (simulated bundle)`));
const MALICIOUS: Hex = keccak256(toBytes("MALICIOUS bundle"));

export type Log = (line: string) => void;

class Recorder {
  steps: Step[] = [];
  constructor(private scenario: number, private log: Log) {}
  async tx(title: string, expected: Expect, fn: () => Promise<RelayerResult>): Promise<RelayerResult> {
    const r = await fn();
    const ok = r.status === expected.status && (!expected.error || r.error?.name === expected.error);
    this.steps.push({
      scenario: this.scenario, title, expected, ok, status: r.status, error: r.error?.name, errorArgs: r.error?.args,
      evmHash: r.evmHash, cosmosHash: r.cosmosHash, explorerUrl: r.explorerUrl, gasUsed: r.gasUsed,
    });
    const outcome = r.status === "success" ? "success" : `REVERTED ${r.error?.name ?? "?"}${r.error?.args?.length ? `(${r.error.args.join(", ")})` : ""}`;
    this.log(`  ${ok ? "✓" : "✗ UNEXPECTED"}  ${title}\n       → ${outcome}  evm ${r.evmHash}\n         explorer (Testnet) ${r.explorerUrl ?? "(cosmos hash pending)"}`);
    return r;
  }
  note(title: string, ok: boolean, text: string) {
    this.steps.push({ scenario: this.scenario, title, expected: { status: "success" }, ok, note: text });
    this.log(`  ${ok ? "✓" : "✗"}  ${title}\n       → ${text}`);
  }
}

const keys = loadDemoKeys();
export const robots = (["robot-1", "robot-2", "robot-3"] as const).map((n) => new Robot(n, keys[n]));
const [r1, r2, r3] = robots;
const attacker = new Attacker(keys.attacker, pubHex(keys.maker));
const CAP = BigInt(dep.params.dailyCap);
const FRESHNESS = BigInt(dep.params.freshnessSeconds);

export const lastApproved = async () => Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [DEVICE_CLASS]));
const today = async () => (await blockTime()) / 86400n;
/** Robot that paid in the most recent scenario 6 (in this process), so scenario 7 tells the same story. */
let lastPayer: Robot | undefined;

async function attestRobot(rec: Recorder, r: Robot, version: number) {
  const ch = await rec.tx(`${r.name} requests attestation challenge`, { status: "success" }, () => r.requestChallenge());
  await rec.tx(`${r.name} answers challenge (ML-DSA-87 over challenge + ${fmtV(version)})`, { status: "success" }, () =>
    intent("submitAttestation", r.attestationArgs(ch.returnValue!.challenge as Hex, version)));
}

async function isFresh(r: Robot) {
  const t = BigInt(await read<bigint | number>("Attestation", "lastFreshAt", [r.id]));
  return t > 0n && t + FRESHNESS > (await blockTime()) + 120n; // 2 min margin
}

export async function scenario1(log: Log): Promise<Step[]> {
  const rec = new Recorder(1, log);
  const last = await lastApproved();
  const target = last === 0 ? 1_003_000 : last + 1_000; // first ever run: exactly v1.3
  log(`1) Maker, auditor and operator approve ${fmtV(target)} (needs 2-of-3 distinct ML-DSA-87 roles)`);
  const p = await rec.tx(`propose ${fmtV(target)}`, { status: "success" }, () => intent("proposeRelease", [DEVICE_CLASS, target, manifest(target)]));
  const rel: ReleaseInfo = { releaseId: BigInt(p.returnValue!.releaseId), deviceClass: DEVICE_CLASS, version: target, manifestHash: manifest(target) };
  const approvals = [];
  for (const role of ["maker", "auditor", "operator"] as const) {
    const a = await signApproval(keys[role], ROLE_ID[role], rel);
    approvals.push(a);
    await rec.tx(`${role} approves (ML-DSA-87 intent)`, { status: "success" }, () => approveIntent(rel, a));
  }
  await rec.tx(`activate ${fmtV(target)} (quorum reached)`, { status: "success" }, () => intent("activateRelease", [rel.releaseId]));
  const bundle: Bundle = {
    simulated: true, chainId: 9800, registry: dep.contracts.ReleaseRegistry, releaseId: rel.releaseId.toString(),
    deviceClass: DEVICE_CLASS, version: target, manifestHash: rel.manifestHash, approvals,
  };
  saveBundle(bundle);
  for (const r of robots) {
    if (await read<boolean>("FleetRegistry", "isRevoked", [r.id])) {
      rec.note(`${r.name} install`, true, "skipped: robot is revoked (revocation is permanent)");
      continue;
    }
    const c = await r.install(bundle);
    rec.note(`${r.name} verifies bundle locally (@qorechain/pqc) and installs (simulated)`, c.ok,
      c.ok ? `valid ML-DSA-87 approvals from roles [${c.validRoles}] + approved on-chain → installed ${fmtV(target)}` : `REFUSED: ${c.reason}`);
    await attestRobot(rec, r, target);
  }
  return rec.steps;
}

export async function scenario2(log: Log): Promise<Step[]> {
  const rec = new Recorder(2, log);
  const attack = (await lastApproved()) + 1_000 || 1_004_000;
  log(`2) Attacker holds a classical EVM key, but not the maker's ML-DSA key, and pushes ${fmtV(attack)}`);
  const ap = await rec.tx(`attacker proposes ${fmtV(attack)} (proposals are open; approval is what matters)`, { status: "success" }, () =>
    attacker.propose({ deviceClass: DEVICE_CLASS, version: attack, manifestHash: MALICIOUS }));
  const atk: ReleaseInfo = { releaseId: BigInt(ap.returnValue!.releaseId), deviceClass: DEVICE_CLASS, version: attack, manifestHash: MALICIOUS };
  await rec.tx(`attacker activates ${fmtV(attack)} with no ML-DSA approvals`, { status: "reverted", error: "NoQuorum" }, () => attacker.activate(atk.releaseId));
  await rec.tx("attacker forges a maker approval (maker public key, attacker's signature)", { status: "reverted", error: "InvalidPQSignature" }, () =>
    attacker.forgeMakerApproval(atk));
  return rec.steps;
}

export async function scenario3(log: Log): Promise<Step[]> {
  const rec = new Recorder(3, log);
  const last = await lastApproved();
  const old = last > 2_000 ? last - 2_000 : 1_001_000;
  log(`3) Push old ${fmtV(old)}`);
  await rec.tx(`propose ${fmtV(old)} (older than approved ${last ? fmtV(last) : "none"})`, { status: "reverted", error: "VersionRollback" }, () =>
    intent("proposeRelease", [DEVICE_CLASS, old, manifest(old)], true));
  return rec.steps;
}

export async function scenario4(log: Log): Promise<Step[]> {
  const rec = new Recorder(4, log);
  log("4) Robot replays an old attestation");
  const fw = Number(await read<number>("Attestation", "firmwareVersion", [r1.id])) || (await lastApproved());
  const c = await rec.tx("robot-1 requests a fresh challenge", { status: "success" }, () => r1.requestChallenge());
  const answer = r1.attestationArgs(c.returnValue!.challenge as Hex, fw);
  await rec.tx("robot-1 answers (fresh)", { status: "success" }, () => intent("submitAttestation", answer));
  await rec.tx("robot-1 replays the SAME signed answer", { status: "reverted", error: "ChallengeUsed" }, () => intent("submitAttestation", answer, true));
  return rec.steps;
}

export async function scenario5(log: Log): Promise<Step[]> {
  const rec = new Recorder(5, log);
  log("5) Revoked robot requests charging");
  if (await read<boolean>("FleetRegistry", "isRevoked", [r3.id])) rec.note("operator revokes robot-3", true, "already revoked (revocation is permanent)");
  else await rec.tx("operator revokes robot-3 (ML-DSA-87 intent)", { status: "success" }, () => revokeMachine(keys.operator, r3.id));
  await rec.tx("robot-3 buys 5 fUSD of charging", { status: "reverted", error: "MachineRevoked" }, () => r3.buyCharging(5_000_000n, true));
  return rec.steps;
}

async function headroom(r: Robot): Promise<{ spent: bigint; room: bigint; bal: bigint }> {
  const spent = await read<bigint>("MachineWallet", "spentOnDay", [r.id, await today()]);
  const bal = await read<bigint>("MachineWallet", "balanceOf", [r.id]);
  return { spent, room: CAP - spent, bal };
}

export async function scenario6(log: Log): Promise<Step[]> {
  const rec = new Recorder(6, log);
  let payer: Robot | undefined;
  let amount = 0n;
  for (const r of [r1, r2]) {
    if (await read<boolean>("FleetRegistry", "isRevoked", [r.id])) continue;
    const h = await headroom(r);
    if (h.room >= 10_000_000n && h.bal >= 5_000_000n) {
      payer = r;
      amount = [30_000_000n, h.room - 5_000_000n, h.bal].reduce((a, b) => (b < a ? b : a));
      break;
    }
  }
  if (!payer) throw new Error("no healthy robot has cap headroom today");
  lastPayer = payer;
  log(`6) Healthy robot buys charging (${payer.name}, cap ${Number(CAP) / 1e6} fUSD/day)`);
  if (!(await isFresh(payer))) {
    const fw = Number(await read<number>("Attestation", "firmwareVersion", [payer.id])) || (await lastApproved());
    await attestRobot(rec, payer, fw);
  }
  const before = await read<bigint>("fUSD", "balanceOf", [dep.payees.chargingStation]);
  await rec.tx(`${payer.name} buys ${Number(amount) / 1e6} fUSD of charging`, { status: "success" }, () => payer!.buyCharging(amount));
  const after = await read<bigint>("fUSD", "balanceOf", [dep.payees.chargingStation]);
  rec.note("charging station received fUSD", after - before === amount, `+${Number(after - before) / 1e6} fUSD`);
  return rec.steps;
}

export async function scenario7(log: Log): Promise<Step[]> {
  const rec = new Recorder(7, log);
  // prefer the robot scenario 6 just used (same story); else the one that spent most today
  let payer: Robot | undefined = lastPayer;
  let best = -1n;
  if (!payer) {
    for (const r of [r1, r2]) {
      if (await read<boolean>("FleetRegistry", "isRevoked", [r.id])) continue;
      const h = await headroom(r);
      if (h.spent > best) { best = h.spent; payer = r; }
    }
  }
  if (!payer) throw new Error("no healthy robot");
  const { spent } = await headroom(payer);
  const amount = CAP - spent + 5_000_000n;
  log(`7) Robot exceeds its daily cap (${payer.name}: spent ${Number(spent) / 1e6} of ${Number(CAP) / 1e6} fUSD today)`);
  if (!(await isFresh(payer))) {
    const fw = Number(await read<number>("Attestation", "firmwareVersion", [payer.id])) || (await lastApproved());
    await attestRobot(rec, payer, fw);
  }
  await rec.tx(`${payer.name} buys ${Number(amount) / 1e6} fUSD more`, { status: "reverted", error: "OverDailyCap" }, () => payer!.buyCharging(amount, true));
  return rec.steps;
}

export const RUNNERS: Record<number, (log: Log) => Promise<Step[]>> = {
  1: scenario1, 2: scenario2, 3: scenario3, 4: scenario4, 5: scenario5, 6: scenario6, 7: scenario7,
};
