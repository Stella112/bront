// MachineWallet v6 on Diana: a stolen machine ML-DSA-87 key can no longer withdraw the machine's balance.
//
// Uses a THROWAWAY demo machine (registered here by the Bront Devices maker key; its ML-DSA key comes from a fresh
// random seed held only in memory) so we can play the thief who stole that key. No live machine is touched.
//   1. v5 (before): deposit 0.01 fUSD for the machine on MachineWallet v5, then withdraw it to the thief's address
//      with the machine key ALONE -> succeeds (this is the limitation)
//   2. v6 (after): deposit 0.01 fUSD on MachineWallet v6, then the same theft:
//      a. machine signature + a forged operator signature -> reverts InvalidPQSignature
//      b. machine signature + the thief's own key presented as "operator" -> reverts WrongKeyHash
//   3. v6 legitimate: machine + operator (ML-DSA-87) both sign -> the balance goes to the address they approved
// Refusals are sent with a fixed gas limit so they are mined as reverted transactions. Writes evidence/v6-demo.json.
// Run: node scripts/dist/v6-demo.js
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { decodeErrorResult, encodeFunctionData, erc20Abi, keccak256, type Address, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath, cosmosHashOf, explorerTx } from "./lib/index.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { ABI, bront } from "./lib/contracts.js";

const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const V6 = d.contracts.MachineWallet as Address;
const V5 = (d as any).previous?.MachineWallet_v5 as Address;
if (!V5) throw new Error("deployments/diana.json has no previous.MachineWallet_v5");
const FUSD = d.contracts.fUSD as Address;
const THIEF = "0x000000000000000000000000000000000000dEaD" as Address; // stands in for the thief's address (burn)
const AMOUNT = 10_000n; // 0.01 fUSD (6 decimals)
const fleetDom = { chainId: 9800n, verifyingContract: d.contracts.FleetRegistry as Address };
const out: Record<string, unknown> = { v5: V5, v6: V6, thiefAddress: THIEF, amount: "0.01 fUSD" };
const steps: any[] = [];
const dl = async () => (await publicClient.getBlock()).timestamp + 3600n;
const link = async (h: Hex) => { const c = await cosmosHashOf(h); return c ? explorerTx(c) : undefined; };

async function tx(step: string, to: Address, data: Hex, expectRevert = false) {
  const hash = await wallet.sendTransaction({ to, data, gas: expectRevert ? 1_500_000n : 2_000_000n });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  let error: string | undefined;
  if (r.status === "reverted") {
    // re-derive the revert reason by replaying the call at the parent block
    try {
      await publicClient.call({ to, data, account: wallet.account, blockNumber: r.blockNumber - 1n });
    } catch (e: any) {
      const raw = e?.cause?.data ?? e?.data ?? e?.cause?.cause?.data;
      try { error = (decodeErrorResult({ abi: ABI.MachineWallet, data: raw }) as any).errorName; } catch { error = String(e?.shortMessage ?? e).slice(0, 80); }
    }
  }
  const label = `v6 demo: ${step}${r.status === "reverted" && error ? ` -> reverts ${error}` : ""}`;
  recordTx(d, label, hash);
  const s = { step, evmHash: hash, status: r.status, error, explorerUrl: await link(hash) };
  steps.push(s);
  console.log(`  ${r.status}${error ? ` ${error}` : ""}  ${step}  ${hash}`);
  if (expectRevert !== (r.status === "reverted")) throw new Error(`unexpected result for: ${step}`);
  return s;
}

// 0. throwaway demo machine; the "thief" holds its ML-DSA-87 key
const mk = keyFromSeed(randomBytes(32));
const machineId = keccak256(mk.publicKey) as Hex;
const cls = d.deviceClasses!["bront-journal-demo"] as Hex;
{
  let n = BigInt(Date.now());
  while (await publicClient.readContract({ ...at("FleetRegistry"), functionName: "nonceUsed", args: [keyHash(keys.maker), n] } as any)) n++;
  const deadline = await dl();
  const zero = ("0x" + "0".repeat(64)) as Hex;
  const cred = E.encodeRegisterMachine(fleetDom, { machineId, deviceClass: cls, machineKeyHash: keyHash(mk), kind: 0, serviceCategory: zero, nonce: n, deadline });
  const pop = E.encodeMachinePoP(fleetDom, { machineId, machineKeyHash: keyHash(mk) });
  await tx("register a throwaway demo machine (maker credential)", d.contracts.FleetRegistry as Address,
    encodeFunctionData({ abi: ABI.FleetRegistry, functionName: "registerMachine", args: [machineId, cls, 0, zero, pubHex(mk), pubHex(keys.maker), sign(keys.maker, cred), sign(mk, pop), n, deadline] } as any));
  out.machineId = machineId;
}
const fund = async (w: Address, tag: string) => {
  await tx(`${tag}: approve 0.01 fUSD`, FUSD, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [w, AMOUNT] }));
  await tx(`${tag}: deposit 0.01 fUSD for the demo machine`, w, encodeFunctionData({ abi: ABI.MachineWallet, functionName: "deposit", args: [machineId, AMOUNT] } as any));
};
const freshNonce = async (w: Address, ...hashes: Hex[]) => {
  let n = BigInt(Date.now());
  for (;;) {
    const used = await Promise.all(hashes.map((h) => publicClient.readContract({ address: w, abi: ABI.MachineWallet, functionName: "nonceUsed", args: [h, n] } as any)));
    if (!used.some(Boolean)) return n;
    n++;
  }
};
const opHash = keyHash(keys.operator);

// 1. v5: the machine key alone drains the balance (the limitation v6 removes)
await fund(V5, "v5");
{
  const n = await freshNonce(V5, keyHash(mk));
  const deadline = await dl();
  const m = E.encodeWithdraw({ chainId: 9800n, verifyingContract: V5 }, { machineId, to: THIEF, amount: AMOUNT, nonce: n, deadline });
  const v5abi = [{ type: "function", name: "withdraw", stateMutability: "nonpayable", outputs: [], inputs: [
    { type: "bytes32", name: "machineId" }, { type: "address", name: "to" }, { type: "uint256", name: "amount" }, { type: "uint256", name: "nonce" },
    { type: "uint256", name: "deadline" }, { type: "bytes", name: "machinePubkey" }, { type: "bytes", name: "sig" }] }] as const;
  out.v5StolenKeyWithdraw = await tx("v5 (before): stolen machine key ALONE withdraws the balance to the thief", V5,
    encodeFunctionData({ abi: v5abi, functionName: "withdraw", args: [machineId, THIEF, AMOUNT, n, deadline, pubHex(mk), sign(mk, m)] }));
}

// 2. v6: the same theft is refused
await fund(V6, "v6");
const forged = keyFromSeed(randomBytes(32)); // the thief's own ML-DSA-87 key
{
  const n = await freshNonce(V6, keyHash(mk), opHash);
  const deadline = await dl();
  const m = E.encodeWithdraw({ chainId: 9800n, verifyingContract: V6 }, { machineId, to: THIEF, amount: AMOUNT, nonce: n, deadline });
  out.v6ForgedOperator = await tx("v6: stolen machine key + forged operator signature -> refused", V6,
    encodeFunctionData({ abi: ABI.MachineWallet, functionName: "withdraw", args: [machineId, THIEF, AMOUNT, n, deadline, pubHex(mk), sign(mk, m), pubHex(keys.operator), sign(forged, m)] } as any), true);
  out.v6ThiefKeyAsOperator = await tx("v6: stolen machine key + the thief's own key as operator -> refused", V6,
    encodeFunctionData({ abi: ABI.MachineWallet, functionName: "withdraw", args: [machineId, THIEF, AMOUNT, n, deadline, pubHex(mk), sign(mk, m), pubHex(forged), sign(forged, m)] } as any), true);
}
const balAfterAttack = await publicClient.readContract({ address: V6, abi: ABI.MachineWallet, functionName: "balanceOf", args: [machineId] } as any);
out.v6BalanceAfterAttack = String(balAfterAttack);

// 3. v6: machine + operator both sign -> withdrawn to the address they agreed on (back to the BRONT relayer account)
{
  const to = wallet.account.address as Address;
  const n = await freshNonce(V6, keyHash(mk), opHash);
  const deadline = await dl();
  const m = E.encodeWithdraw({ chainId: 9800n, verifyingContract: V6 }, { machineId, to, amount: AMOUNT, nonce: n, deadline });
  out.v6BothSign = await tx("v6: machine + operator (ML-DSA-87) both sign -> withdrawn", V6,
    encodeFunctionData({ abi: ABI.MachineWallet, functionName: "withdraw", args: [machineId, to, AMOUNT, n, deadline, pubHex(mk), sign(mk, m), pubHex(keys.operator), sign(keys.operator, m)] } as any));
}
out.steps = steps;
writeFileSync(repoPath("evidence/v6-demo.json"), json(out));
console.log(json(out));
