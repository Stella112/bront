// Open/replace or read the relayer's EVM authorisation window.
// Usage: node dist/window.js status
//        node dist/window.js open <blocks> <maxTxs> <maxValueUqor> [0xTarget,...]
//        node dist/window.js scoped [blocks] [maxTxs] [maxValueUqor]   -> targets = BRONT contracts + fUSD
//        node dist/window.js renew [minBlocks=1000] [minTxs=20]        -> reopen scoped window only if low
import { openWindow, windowStatus, json } from "./lib/chain.js";
import { loadDeployment, type Deployment } from "./lib/deployments.js";

const scopedTargets = (c: Deployment["contracts"]) =>
  [c.ReleaseRegistry, c.FleetRegistry, c.Attestation, c.MachineWallet, c.fUSD, c.ClassicalMachineWallet, c.FixChannel, c.HardwareKeyRegistry, c.IncidentFeed, c.TrustJournal, c.RollupTrustCourt].filter(Boolean) as string[];

const [cmd, ...a] = process.argv.slice(2);
if (cmd === "open") {
  console.log(json(await openWindow({ blocks: +a[0], maxTxs: +a[1], maxValueUqor: +a[2], targets: a[3]?.split(",") })));
} else if (cmd === "scoped") {
  const c = loadDeployment().contracts;
  const targets = scopedTargets(c);
  console.log(json(await openWindow({ blocks: +(a[0] ?? 17280), maxTxs: +(a[1] ?? 400), maxValueUqor: +(a[2] ?? 40_000_000), targets })));
} else if (cmd === "renew") {
  // Re-open the scoped window ONLY when it is running low. Opening is a deliberate, hybrid-signed act.
  const minBlocks = BigInt(a[0] ?? 1000);
  const minTxs = BigInt(a[1] ?? 20);
  const w = await windowStatus();
  if (w.live && w.remainingBlocks >= minBlocks && w.remainingTxs >= minTxs) {
    console.log(json({ renewed: false, reason: "window still healthy", window: w }));
  } else {
    const c = loadDeployment().contracts;
    const targets = scopedTargets(c);
    console.log(json({ renewed: true, ...(await openWindow({ blocks: 17280, maxTxs: 400, maxValueUqor: 40_000_000, targets })) }));
  }
} else {
  console.log(json(await windowStatus()));
}
