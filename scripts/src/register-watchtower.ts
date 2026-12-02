// Anchor the bront-1 watchtower's ML-DSA-87 verdict key on-chain (2 Dec 2026), so browsers can check verdicts against
// QoreChain instead of a hash pinned in source. The key is registered in FleetRegistry under a dedicated device class
// "bront-watchtower" with the Bront Devices maker credential (ML-DSA-87, checked by pqcVerify) and the key's own proof of
// possession — the same registerMachine path as every machine (FleetRegistry.sol). machineId = keccak256(verdict key).
// The operator can revoke it like any machine. The seed (keys/rollup/watchtower-verdict.seed) is read, never printed.
import { readFileSync } from "node:fs";
import { encodeFunctionData, keccak256, toBytes, type Address, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, repoPath, walletClient, cosmosHashOf, explorerTx } from "./lib/index.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { ABI, bront } from "./lib/contracts.js";

const { d, at } = bront();
const vk = keyFromSeed(toBytes(readFileSync(repoPath("keys/rollup/watchtower-verdict.seed"), "utf8").trim() as Hex));
const machineId = keyHash(vk) as Hex;
const cls = keccak256(toBytes("bront-watchtower"));
const zero = ("0x" + "0".repeat(64)) as Hex;

const already = await publicClient.readContract({ ...at("FleetRegistry"), functionName: "hasActiveCredential", args: [machineId] } as any).catch(() => false);
if (already) {
  console.log(JSON.stringify({ machineId, deviceClass: cls, status: "already registered" }));
} else {
  const keys = loadDemoKeys();
  let n = BigInt(Date.now());
  while (await publicClient.readContract({ ...at("FleetRegistry"), functionName: "nonceUsed", args: [keyHash(keys.maker), n] } as any)) n++;
  const deadline = (await publicClient.getBlock()).timestamp + 3600n;
  const dom = { chainId: 9800n, verifyingContract: d.contracts.FleetRegistry as Address };
  const cred = E.encodeRegisterMachine(dom, { machineId, deviceClass: cls, machineKeyHash: keyHash(vk), kind: 0, serviceCategory: zero, nonce: n, deadline });
  const pop = E.encodeMachinePoP(dom, { machineId, machineKeyHash: keyHash(vk) });
  const wallet = await walletClient();
  const h = await wallet.sendTransaction({ to: d.contracts.FleetRegistry as Address, gas: 2_000_000n,
    data: encodeFunctionData({ abi: ABI.FleetRegistry, functionName: "registerMachine", args: [machineId, cls, 0, zero, pubHex(vk), pubHex(keys.maker), sign(keys.maker, cred), sign(vk, pop), n, deadline] } as any) } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error(`register watchtower key reverted: ${h}`);
  recordTx(d, "register the bront-1 watchtower verdict key (class bront-watchtower, maker credential + proof of possession)", h);
  const c = await cosmosHashOf(h);
  console.log(JSON.stringify({ machineId, deviceClass: cls, evmHash: h, block: Number(r.blockNumber), explorerUrl: c ? explorerTx(c) : undefined }));
}
