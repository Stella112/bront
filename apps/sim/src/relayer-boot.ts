// Start the relayer if it is not running; refuse to run when the EVM window is too low.
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { relayerHealth } from "./relayer-client.js";

export async function ensureRelayer(minTxs = 40n): Promise<{ health: any; child?: ChildProcess }> {
  let health = await relayerHealth();
  let child: ChildProcess | undefined;
  if (!health) {
    console.log("Starting the BRONT relayer …");
    child = spawn(process.execPath, [fileURLToPath(new URL("../../../relayer/dist/src/server.js", import.meta.url))], { stdio: "inherit" });
    for (let i = 0; i < 30 && !health; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      health = await relayerHealth();
    }
    if (!health) throw new Error("relayer did not start (build it: pnpm -C apps/relayer build)");
  }
  const remaining = BigInt(health.window.remainingTxs);
  if (!health.window.live || remaining < minTxs) {
    child?.kill();
    throw new Error(`EVM window too low (${remaining} txs). Renew first: node scripts/dist/window.js renew`);
  }
  return { health, child };
}
