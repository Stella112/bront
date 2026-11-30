// P2 setup on Diana: register role keys (PoP) + lock, register 3 SIMULATED robots (maker credential + PoP),
// operator-signed spending policies, fund each robot with fUSD. Idempotent: checks state before each step.
// Every action carries a REAL ML-DSA-87 signature verified on-chain by pqcVerify (0x0A01).
// Requires a scoped window: node dist/window.js scoped
import { type Address, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json } from "./lib/chain.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys, ROLE_NAMES, ROBOTS, machineId, DEVICE_CLASS } from "./lib/demo-keys.js";
import { bront } from "./lib/contracts.js";

const ROBOT_FUNDING = 100_000_000n; // 100 fUSD (6 decimals)
const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const dom = (c: Address): E.Domain => ({ chainId: 9800n, verifyingContract: c });

const read = (name: Parameters<typeof at>[0], functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ ...at(name), functionName, args } as any) as Promise<any>;

async function send(step: string, name: Parameters<typeof at>[0], functionName: string, args: unknown[]) {
  const hash = await wallet.writeContract({ ...at(name), functionName, args } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${step} reverted: ${hash}`);
  recordTx(d, step, hash);
  return r;
}

async function freshNonce(signerHash: Hex, name: Parameters<typeof at>[0]): Promise<bigint> {
  for (let n = BigInt(Date.now()); ; n++) if (!(await read(name, "nonceUsed", [signerHash, n]))) return n;
}
const deadline = async () => (await publicClient.getBlock()).timestamp + 3600n;

// 1) role keys with proof of possession, then lock
const R = d.contracts.ReleaseRegistry;
for (const [role, n] of ROLE_NAMES.entries()) {
  const have = (await read("ReleaseRegistry", "roleKeyHash", [BigInt(role)])) as Hex;
  if (have !== "0x" + "0".repeat(64)) { console.log(`  = ${n} key already registered`); continue; }
  const msg = E.encodeRegisterRoleKey(dom(R), { role, keyHash: keyHash(keys[n]) });
  await send(`registerRoleKey ${n}`, "ReleaseRegistry", "registerRoleKey", [role, pubHex(keys[n]), sign(keys[n], msg)]);
}
if (!(await read("ReleaseRegistry", "rolesLocked"))) await send("lockRoles", "ReleaseRegistry", "lockRoles", []);
else console.log("  = roles already locked");

// 2) robots: maker credential + machine proof of possession
const F = d.contracts.FleetRegistry;
const makerHash = keyHash(keys.maker);
for (const r of ROBOTS) {
  const id = machineId(r);
  if ((await read("FleetRegistry", "getMachine", [id])).registered) { console.log(`  = ${r} already registered`); continue; }
  const mk = keys[r];
  const nonce = await freshNonce(makerHash, "FleetRegistry");
  const dl = await deadline();
  const makerMsg = E.encodeRegisterMachine(dom(F), { machineId: id, deviceClass: DEVICE_CLASS, machineKeyHash: keyHash(mk), nonce, deadline: dl });
  const popMsg = E.encodeMachinePoP(dom(F), { machineId: id, machineKeyHash: keyHash(mk) });
  await send(`registerMachine ${r}`, "FleetRegistry", "registerMachine", [
    id, DEVICE_CLASS, pubHex(mk), pubHex(keys.maker), sign(keys.maker, makerMsg), sign(mk, popMsg), nonce, dl,
  ]);
}

// 3) operator-signed spending policies (daily cap 50 fUSD, payee = charging station)
const W = d.contracts.MachineWallet;
const opHash = keyHash(keys.operator);
const cap = BigInt(d.params.dailyCap);
const payees = [d.payees.chargingStation];
for (const r of ROBOTS) {
  const id = machineId(r);
  if (await read("MachineWallet", "isApprovedPayee", [id, payees[0]])) { console.log(`  = ${r} policy already set`); continue; }
  const nonce = await freshNonce(opHash, "MachineWallet");
  const dl = await deadline();
  const msg = E.encodeSetPolicy(dom(W), { machineId: id, dailyCap: cap, payees, nonce, deadline: dl });
  await send(`setPolicy ${r}`, "MachineWallet", "setPolicy", [id, cap, payees, pubHex(keys.operator), nonce, dl, sign(keys.operator, msg)]);
}

// 4) fund robots: approve the EXACT total, then deposit
const unfunded: Hex[] = [];
for (const r of ROBOTS) if ((await read("MachineWallet", "balanceOf", [machineId(r)])) === 0n) unfunded.push(machineId(r));
if (unfunded.length) {
  const total = ROBOT_FUNDING * BigInt(unfunded.length);
  await send(`fUSD approve ${total}`, "fUSD", "approve", [W, total]);
  for (const id of unfunded) {
    const name = ROBOTS.find((r) => machineId(r) === id)!;
    await send(`deposit 100 fUSD ${name}`, "MachineWallet", "deposit", [id, ROBOT_FUNDING]);
  }
} else console.log("  = robots already funded");

// read-back
const check = {
  rolesLocked: await read("ReleaseRegistry", "rolesLocked"),
  roleKeyHashesMatch: await Promise.all(ROLE_NAMES.map(async (n, i) => (await read("ReleaseRegistry", "roleKeyHash", [BigInt(i)])) === keyHash(keys[n]))),
  machines: await Promise.all(ROBOTS.map(async (r) => {
    const m = await read("FleetRegistry", "getMachine", [machineId(r)]);
    return { r, registered: m.registered, keyMatches: m.machineKeyHash === keyHash(keys[r]), revoked: m.revoked,
      payeeApproved: await read("MachineWallet", "isApprovedPayee", [machineId(r), payees[0]]),
      balance: await read("MachineWallet", "balanceOf", [machineId(r)]) };
  })),
  walletFusd: await read("fUSD", "balanceOf", [W]),
};
console.log(json(check));
