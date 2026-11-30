// BRONT demo: the seven scenarios of the build prompt (§3), live on QoreChain Diana, from ONE command.
// Robots, the bundle server and "install" are SIMULATED. Signatures (ML-DSA-87), checks (pqcVerify on-chain)
// and transactions are REAL. Every refusal is a mined, reverted transaction with a decoded custom error.
// Run: pnpm -C apps/sim demo   (starts the relayer if it is not running)
import { spawn, type ChildProcess } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { keccak256, toBytes, type Hex } from "viem";
import { pubHex } from "@bront/pq";
import { loadDemoKeys, DEVICE_CLASS } from "@bront/scripts";
import { intent, relayerHealth, type RelayerResult } from "./relayer-client.js";
import { Robot } from "./robot.js";
import { Attacker } from "./attacker.js";
import { approveIntent, revokeMachine, signApproval, ROLE_ID, type ReleaseInfo } from "./roles.js";
import { saveBundle, type Bundle } from "./bundle.js";
import { dep, read, blockTime } from "./chain.js";

type Expect = { status: "success" | "reverted"; error?: string };
interface Step {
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

const steps: Step[] = [];
const fmtV = (v: number) => `v${Math.floor(v / 1e6)}.${Math.floor((v % 1e6) / 1e3)}.${v % 1e3}`;
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

async function step(scenario: number, title: string, expected: Expect, fn: () => Promise<RelayerResult>): Promise<RelayerResult> {
  const r = await fn();
  const ok = r.status === expected.status && (!expected.error || r.error?.name === expected.error);
  const s: Step = {
    scenario, title, expected, ok, status: r.status, error: r.error?.name, errorArgs: r.error?.args,
    evmHash: r.evmHash, cosmosHash: r.cosmosHash, explorerUrl: r.explorerUrl, gasUsed: r.gasUsed,
  };
  steps.push(s);
  const outcome = r.status === "success" ? "success" : `REVERTED ${r.error?.name ?? "?"}${r.error?.args?.length ? `(${r.error.args.join(", ")})` : ""}`;
  console.log(`  ${ok ? "✓" : "✗ UNEXPECTED"}  ${title}\n       → ${outcome}  evm ${r.evmHash}\n         explorer (Testnet) ${r.explorerUrl ?? "(cosmos hash pending)"}`);
  return r;
}

function note(scenario: number, title: string, ok: boolean, text: string) {
  steps.push({ scenario, title, expected: { status: "success" }, ok, note: text });
  console.log(`  ${ok ? "✓" : "✗"}  ${title}\n       → ${text}`);
}

// ---------------------------------------------------------------- relayer bootstrap
let child: ChildProcess | undefined;
let health = await relayerHealth();
if (!health) {
  console.log("Starting the BRONT relayer …");
  child = spawn(process.execPath, [new URL("../../../relayer/dist/src/server.js", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")], { stdio: "inherit" });
  for (let i = 0; i < 30 && !health; i++) {
    await new Promise((r) => setTimeout(r, 1000));
    health = await relayerHealth();
  }
  if (!health) throw new Error("relayer did not start (build it: pnpm -C apps/relayer build)");
}
const remaining = BigInt(health.window.remainingTxs);
if (!health.window.live || remaining < 40n) {
  console.error(`EVM window too low (${remaining} txs). Renew first: node scripts/dist/window.js renew`);
  child?.kill();
  process.exit(2);
}

// ---------------------------------------------------------------- actors
const keys = loadDemoKeys();
const robots = (["robot-1", "robot-2", "robot-3"] as const).map((n) => new Robot(n, keys[n]));
const [r1, r2, r3] = robots;
const attacker = new Attacker(keys.attacker, pubHex(keys.maker));

const last = Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [DEVICE_CLASS]));
const target = last === 0 ? 1_003_000 : last + 1_000; // first run: exactly v1.3
const attack = target + 1_000; // v1.4
const rollback = last === 0 ? 1_001_000 : Math.max(1, target - 2_000); // v1.1
const manifest = (v: number): Hex => keccak256(toBytes(`BRONT robot firmware ${fmtV(v)} (simulated bundle)`));
const startedAt = new Date().toISOString();

console.log(`\nBRONT demo on QoreChain Diana (EVM 9800) — relayer ${health.relayer.evm}, window ${remaining} txs left`);
console.log(`Device class robot-class/charging-v1; last approved ${last ? fmtV(last) : "none"} → this run: ${fmtV(target)} / attack ${fmtV(attack)} / rollback ${fmtV(rollback)}`);
console.log("Robots, bundle server and installs are SIMULATED; ML-DSA-87 signatures, pqcVerify checks and txs are REAL.\n");

// ---------------------------------------------------------------- 1. 2-of-3 approval, robots install
console.log(`1) Maker, auditor and operator approve ${fmtV(target)} (needs 2-of-3 distinct ML-DSA-87 roles)`);
const proposed = await step(1, `propose ${fmtV(target)}`, { status: "success" }, () =>
  intent("proposeRelease", [DEVICE_CLASS, target, manifest(target)]));
const rel: ReleaseInfo = { releaseId: BigInt(proposed.returnValue!.releaseId), deviceClass: DEVICE_CLASS, version: target, manifestHash: manifest(target) };
const approvals = [];
for (const role of ["maker", "auditor", "operator"] as const) {
  const a = await signApproval(keys[role], ROLE_ID[role], rel);
  approvals.push(a);
  await step(1, `${role} approves (ML-DSA-87 intent)`, { status: "success" }, () => approveIntent(rel, a));
}
await step(1, `activate ${fmtV(target)} (quorum reached)`, { status: "success" }, () => intent("activateRelease", [rel.releaseId]));
const bundle: Bundle = {
  simulated: true, chainId: 9800, registry: dep.contracts.ReleaseRegistry, releaseId: rel.releaseId.toString(),
  deviceClass: DEVICE_CLASS, version: target, manifestHash: rel.manifestHash, approvals,
};
saveBundle(bundle);
for (const r of robots) {
  if (await read<boolean>("FleetRegistry", "isRevoked", [r.id])) {
    note(1, `${r.name} install`, true, "skipped: robot revoked in an earlier run");
    continue;
  }
  const c = await r.install(bundle);
  note(1, `${r.name} verifies bundle locally (@qorechain/pqc) and installs (simulated)`, c.ok,
    c.ok ? `valid ML-DSA-87 approvals from roles [${c.validRoles}] + approved on-chain → installed ${fmtV(target)}` : `REFUSED: ${c.reason}`);
  const ch = await step(1, `${r.name} requests attestation challenge`, { status: "success" }, () => r.requestChallenge());
  await step(1, `${r.name} answers challenge (ML-DSA-87 over challenge + ${fmtV(target)})`, { status: "success" }, () =>
    intent("submitAttestation", r.attestationArgs(ch.returnValue!.challenge as Hex)));
}

// ---------------------------------------------------------------- 2. attacker with only a classical key
console.log(`\n2) Attacker holds a classical EVM key, but not the maker's ML-DSA key, and pushes ${fmtV(attack)}`);
const ap = await step(2, `attacker proposes ${fmtV(attack)} (proposals are open; approval is what matters)`, { status: "success" }, () =>
  attacker.propose({ deviceClass: DEVICE_CLASS, version: attack, manifestHash: keccak256(toBytes("MALICIOUS bundle")) }));
const atk: ReleaseInfo = { releaseId: BigInt(ap.returnValue!.releaseId), deviceClass: DEVICE_CLASS, version: attack, manifestHash: keccak256(toBytes("MALICIOUS bundle")) };
await step(2, `attacker activates ${fmtV(attack)} with no ML-DSA approvals`, { status: "reverted", error: "NoQuorum" }, () => attacker.activate(atk.releaseId));
await step(2, "attacker forges a maker approval (maker public key, attacker's signature)", { status: "reverted", error: "InvalidPQSignature" }, () => attacker.forgeMakerApproval(atk));

// ---------------------------------------------------------------- 3. rollback
console.log(`\n3) Push old ${fmtV(rollback)}`);
await step(3, `propose ${fmtV(rollback)} (older than approved ${fmtV(target)})`, { status: "reverted", error: "VersionRollback" }, () =>
  intent("proposeRelease", [DEVICE_CLASS, rollback, manifest(rollback)], true));

// ---------------------------------------------------------------- 4. replay
console.log("\n4) Robot replays an old attestation");
const c4 = await step(4, "robot-1 requests a fresh challenge", { status: "success" }, () => r1.requestChallenge());
const answer = r1.attestationArgs(c4.returnValue!.challenge as Hex, target);
await step(4, "robot-1 answers (fresh)", { status: "success" }, () => intent("submitAttestation", answer));
await step(4, "robot-1 replays the SAME signed answer", { status: "reverted", error: "ChallengeUsed" }, () => intent("submitAttestation", answer, true));

// ---------------------------------------------------------------- 5. revoked robot
console.log("\n5) Revoked robot requests charging");
if (await read<boolean>("FleetRegistry", "isRevoked", [r3.id])) note(5, "operator revokes robot-3", true, "already revoked in an earlier run (revocation is permanent)");
else await step(5, "operator revokes robot-3 (ML-DSA-87 intent)", { status: "success" }, () => revokeMachine(keys.operator, r3.id));
await step(5, "robot-3 buys 5 fUSD of charging", { status: "reverted", error: "MachineRevoked" }, () => r3.buyCharging(5_000_000n, true));

// ---------------------------------------------------------------- 6 + 7. pay, then exceed the cap
const cap = BigInt(dep.params.dailyCap);
const day = (await blockTime()) / 86400n;
let payer: Robot | undefined;
let headroom = 0n;
for (const r of [r1, r2]) {
  const spent = await read<bigint>("MachineWallet", "spentOnDay", [r.id, day]);
  const bal = await read<bigint>("MachineWallet", "balanceOf", [r.id]);
  if (cap - spent >= 10_000_000n && bal >= 10_000_000n) { payer = r; headroom = cap - spent < bal ? cap - spent : bal; break; }
}
if (!payer) throw new Error("no robot has cap headroom today (re-run tomorrow, or top up)");
const a6 = headroom < 30_000_000n ? headroom : 30_000_000n;
const spentBefore = await read<bigint>("MachineWallet", "spentOnDay", [payer.id, day]);
const a7 = cap - (spentBefore + a6) + 5_000_000n; // first run: 50 - 30 + 5 = 25 fUSD -> over cap
const payeeBefore = await read<bigint>("fUSD", "balanceOf", [dep.payees.chargingStation]);
console.log(`\n6) Healthy robot buys charging (${payer.name}, cap ${Number(cap) / 1e6} fUSD/day)`);
await step(6, `${payer.name} buys ${Number(a6) / 1e6} fUSD of charging`, { status: "success" }, () => payer!.buyCharging(a6));
const payeeAfter = await read<bigint>("fUSD", "balanceOf", [dep.payees.chargingStation]);
note(6, "charging station received fUSD", payeeAfter - payeeBefore === a6, `+${Number(payeeAfter - payeeBefore) / 1e6} fUSD`);
console.log("\n7) Robot exceeds its daily cap");
await step(7, `${payer.name} buys ${Number(a7) / 1e6} fUSD more`, { status: "reverted", error: "OverDailyCap" }, () => payer!.buyCharging(a7, true));

// ---------------------------------------------------------------- report
const allMatched = steps.every((s) => s.ok);
const run = {
  simulated: "robots, bundle server and installs are simulated; signatures, checks and txs are real",
  network: "qorechain-diana", evmChainId: 9800, startedAt, finishedAt: new Date().toISOString(),
  versions: { target: fmtV(target), attack: fmtV(attack), rollback: fmtV(rollback) },
  explorerNote: "explore.qore.network (network switch: Testnet). Reverted EVM calls show Cosmos 'success'; see event ethereumTxFailed.",
  allMatched, steps,
};
const dir = new URL("../../data/runs/", import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`${startedAt.replace(/[:.]/g, "-")}.json`, dir), ser(run));
writeFileSync(new URL("../latest-run.json", dir), ser(run));
const reverted = steps.filter((s) => s.status === "reverted");
console.log(`\n${allMatched ? "ALL 7 SCENARIOS MATCHED" : "SOME OUTCOMES DID NOT MATCH"} — ${steps.length} steps, ${reverted.length} real on-chain refusals.`);
child?.kill();
process.exit(allMatched ? 0 : 1);
