// Bront Devices key ceremony (change order 10.2).
// Bront Devices is a DEMO MANUFACTURER run by the BRONT team, not a third-party company.
//
// 1. Generates three SEPARATE ML-DSA-87 role keys — maker, auditor, operator — each in its own file
//    keys/maker/<role>.seed (git-ignored, mode 600). Existing files are never overwritten.
//    Custody (honest): in this demo ONE person (Maris) holds all three files.
// 2. Registers each key on the deployed ReleaseRegistry with proof of possession (the key signs
//    RegisterRoleKey(role, keyHash); the contract checks it with pqcVerify 0x0A01), then locks the roles.
// 3. Records the registration tx hashes in deployments/diana.json under "maker".
// Prints only public data (key hashes, tx hashes). Requires a scoped EVM window (scripts/dist/window.js scoped).
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { type Hex } from "viem";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath } from "../lib/chain.js";
import { recordTx, saveDeployment } from "../lib/deployments.js";
import { loadDemoKeys, roleSeedFile, ROLE_NAMES } from "../lib/demo-keys.js";
import { bront } from "../lib/contracts.js";

export const MAKER_LABEL = "Bront Devices — a demo manufacturer run by the BRONT team, not a third-party company";
export const CUSTODY = "Demo custody: one person (Maris) holds all three role key files (maker, auditor, operator). A real maker would split them across people and an offline machine.";

// 1. key files
mkdirSync(repoPath("keys/maker/"), { recursive: true });
const created: string[] = [];
for (const r of ROLE_NAMES) {
  const f = roleSeedFile(r);
  if (!existsSync(f)) {
    writeFileSync(f, "0x" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
    created.push(r);
  }
}
const keys = loadDemoKeys(); // role keys now come from keys/maker/*.seed

// 2. on-chain registration with proof of possession, then lock
const { d, at } = bront();
const wallet = await walletClient();
const read = (functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ ...at("ReleaseRegistry"), functionName, args } as any) as Promise<any>;

d.maker = d.maker ?? { name: "Bront Devices", label: MAKER_LABEL, custody: CUSTODY, roles: {} };
for (const [role, n] of ROLE_NAMES.entries()) {
  const kh = keyHash(keys[n]);
  d.maker.roles[n] = { ...(d.maker.roles[n] ?? {}), keyHash: kh };
  const have = (await read("roleKeyHash", [BigInt(role)])) as Hex;
  if (have.toLowerCase() === kh.toLowerCase()) { console.log(`  = ${n} key already registered`); continue; }
  if (have !== "0x" + "0".repeat(64)) throw new Error(`${n}: a DIFFERENT key is registered on-chain; refusing`);
  const msg = E.encodeRegisterRoleKey({ chainId: 9800n, verifyingContract: d.contracts.ReleaseRegistry }, { role, keyHash: kh });
  const hash = await wallet.writeContract({ ...at("ReleaseRegistry"), functionName: "registerRoleKey", args: [role, pubHex(keys[n]), sign(keys[n], msg)] } as any);
  const rcpt = await publicClient.waitForTransactionReceipt({ hash });
  if (rcpt.status !== "success") throw new Error(`registerRoleKey ${n} reverted: ${hash}`);
  d.maker.roles[n].registerTx = hash;
  recordTx(d, `Bront Devices ceremony: register ${n} ML-DSA-87 key (proof of possession)`, hash);
}
if (!(await read("rolesLocked"))) {
  const hash = await wallet.writeContract({ ...at("ReleaseRegistry"), functionName: "lockRoles", args: [] } as any);
  const rcpt = await publicClient.waitForTransactionReceipt({ hash });
  if (rcpt.status !== "success") throw new Error(`lockRoles reverted: ${hash}`);
  recordTx(d, "Bront Devices ceremony: lock roles", hash);
}
d.keyHashes = { ...d.keyHashes, maker: keyHash(keys.maker), auditor: keyHash(keys.auditor), operator: keyHash(keys.operator) };
saveDeployment(d);

console.log(json({
  maker: MAKER_LABEL,
  custody: CUSTODY,
  newKeyFiles: created.map((r) => `keys/maker/${r}.seed`),
  rolesLocked: await read("rolesLocked"),
  roles: d.maker.roles,
}));
