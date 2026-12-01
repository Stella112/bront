// v3 setup on Diana (after the Bront Devices ceremony registered + locked the role keys): fund the
// DELIBERATELY WEAK ClassicalMachineWallet for the side-by-side demo. Idempotent.
// Machines are registered later by the control service (maker credential + machine PoP).
// Requires a scoped window: node dist/window.js scoped
import { type Hex } from "viem";
import { keyHash } from "@bront/pq";
import { publicClient, walletClient, json } from "./lib/chain.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys, ROLE_NAMES } from "./lib/demo-keys.js";
import { bront } from "./lib/contracts.js";

const CLASSICAL_FUNDING = 5_000_000n; // 5 fUSD into the weak control wallet
const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();

const read = (name: Parameters<typeof at>[0], functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ ...at(name), functionName, args } as any) as Promise<any>;

async function send(step: string, name: Parameters<typeof at>[0], functionName: string, args: unknown[]) {
  const hash = await wallet.writeContract({ ...at(name), functionName, args } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${step} reverted: ${hash}`);
  recordTx(d, step, hash);
  return r;
}

// Role keys are registered by the Bront Devices ceremony (scripts/dist/maker/ceremony.js), run before this.
if (!(await read("ReleaseRegistry", "rolesLocked"))) throw new Error("run the maker ceremony first (node dist/maker/ceremony.js)");

const weak = d.contracts.ClassicalMachineWallet!;
const weakBal = (await read("fUSD", "balanceOf", [weak])) as bigint;
if (weakBal === 0n) await send("fund ClassicalMachineWallet 5 fUSD (weak control)", "fUSD", "transfer", [weak, CLASSICAL_FUNDING]);
else console.log(`  = weak control wallet already funded (${weakBal})`);

console.log(json({
  rolesLocked: await read("ReleaseRegistry", "rolesLocked"),
  roleKeyHashesMatch: await Promise.all(ROLE_NAMES.map(async (n, i) => (await read("ReleaseRegistry", "roleKeyHash", [BigInt(i)])) === keyHash(keys[n]))),
  classicalWalletFusd: await read("fUSD", "balanceOf", [weak]),
}));
