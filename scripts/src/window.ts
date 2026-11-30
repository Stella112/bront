// Open/replace or read the relayer's EVM authorisation window.
// Usage: node dist/window.js status
//        node dist/window.js open <blocks> <maxTxs> <maxValueUqor> [0xTarget,...]
//        node dist/window.js scoped [blocks] [maxTxs] [maxValueUqor]   -> targets = BRONT contracts + fUSD
import { openWindow, windowStatus, json } from "./lib/chain.js";
import { loadDeployment } from "./lib/deployments.js";

const [cmd, ...a] = process.argv.slice(2);
if (cmd === "open") {
  console.log(json(await openWindow({ blocks: +a[0], maxTxs: +a[1], maxValueUqor: +a[2], targets: a[3]?.split(",") })));
} else if (cmd === "scoped") {
  const c = loadDeployment().contracts;
  const targets = [c.ReleaseRegistry, c.FleetRegistry, c.Attestation, c.MachineWallet, c.fUSD];
  console.log(json(await openWindow({ blocks: +(a[0] ?? 17280), maxTxs: +(a[1] ?? 200), maxValueUqor: +(a[2] ?? 30_000_000), targets })));
} else {
  console.log(json(await windowStatus()));
}
