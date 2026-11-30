// BRONT demo CLI: the seven scenarios (build prompt §3), live on QoreChain Diana, from ONE command.
// Robots, the bundle server and "install" are SIMULATED. Signatures (ML-DSA-87), checks (pqcVerify on-chain)
// and transactions are REAL. Every refusal is a mined, reverted transaction with a decoded custom error.
// Run: pnpm demo   (starts the relayer if it is not running). Same code as the dashboard (scenarios.ts).
import { RUNNERS, fmtV, lastApproved, type Step } from "./scenarios.js";
import { ensureRelayer } from "./relayer-boot.js";
import { saveRun } from "./runs.js";

const { health, child } = await ensureRelayer();
const startedAt = new Date().toISOString();
const last = await lastApproved();
console.log(`\nBRONT demo on QoreChain Diana (EVM 9800) — relayer ${health.relayer.evm}, window ${health.window.remainingTxs} txs left`);
console.log(`Device class robot-class/charging-v1; last approved ${last ? fmtV(last) : "none"}`);
console.log("Robots, bundle server and installs are SIMULATED; ML-DSA-87 signatures, pqcVerify checks and txs are REAL.\n");

const steps: Step[] = [];
try {
  for (const n of [1, 2, 3, 4, 5, 6, 7]) {
    steps.push(...(await RUNNERS[n]((l) => console.log(l))));
    console.log("");
  }
} finally {
  const run = saveRun("cli", [1, 2, 3, 4, 5, 6, 7], startedAt, steps);
  const reverted = steps.filter((s) => s.status === "reverted");
  console.log(`${run.allMatched && steps.length ? "ALL 7 SCENARIOS MATCHED" : "SOME OUTCOMES DID NOT MATCH"} — ${steps.length} steps, ${reverted.length} real on-chain refusals.`);
  child?.kill();
  process.exitCode = run.allMatched && steps.length ? 0 : 1;
}
