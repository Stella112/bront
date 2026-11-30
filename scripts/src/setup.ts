// v2 setup on Diana: register the 3 role keys (ML-DSA-87 proof of possession) + lock roles, and fund the
// DELIBERATELY WEAK ClassicalMachineWallet for the side-by-side demo. Idempotent.
// Machines are registered later by the control service (maker credential + machine PoP).
// Requires a scoped window: node dist/window.js scoped
import { type Hex } from "viem";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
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

const R = d.contracts.ReleaseRegistry;
for (const [role, n] of ROLE_NAMES.entries()) {
  const have = (await read("ReleaseRegistry", "roleKeyHash", [BigInt(role)])) as Hex;
  if (have !== "0x" + "0".repeat(64)) { console.log(`  = ${n} key already registered`); continue; }
  const msg = E.encodeRegisterRoleKey({ chainId: 9800n, verifyingContract: R }, { role, keyHash: keyHash(keys[n]) });
  await send(`registerRoleKey ${n}`, "ReleaseRegistry", "registerRoleKey", [role, pubHex(keys[n]), sign(keys[n], msg)]);
}
if (!(await read("ReleaseRegistry", "rolesLocked"))) await send("lockRoles", "ReleaseRegistry", "lockRoles", []);
else console.log("  = roles already locked");

const weak = d.contracts.ClassicalMachineWallet!;
const weakBal = (await read("fUSD", "balanceOf", [weak])) as bigint;
if (weakBal === 0n) await send("fund ClassicalMachineWallet 5 fUSD (weak control)", "fUSD", "transfer", [weak, CLASSICAL_FUNDING]);
else console.log(`  = weak control wallet already funded (${weakBal})`);

console.log(json({
  rolesLocked: await read("ReleaseRegistry", "rolesLocked"),
  roleKeyHashesMatch: await Promise.all(ROLE_NAMES.map(async (n, i) => (await read("ReleaseRegistry", "roleKeyHash", [BigInt(i)])) === keyHash(keys[n]))),
  classicalWalletFusd: await read("fUSD", "balanceOf", [weak]),
}));
