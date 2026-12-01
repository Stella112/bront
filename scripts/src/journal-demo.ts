// Cross-VM trust journal demo on Diana (change order 10.5). Uses a THROWAWAY demo machine (registered here by the
// Bront Devices maker key, ML-DSA key from a fresh random seed that is not kept) so no real machine is revoked.
//   1. revokeThenFailNative: revoke + a Native call that fails on purpose ({"fail":{}}) -> the whole EVM tx reverts;
//      the machine is still NOT revoked (atomicity, proven on-chain)
//   2. TrustJournal.revokeMachine: revocation on the EVM lane + a journal receipt on the Native lane, one tx
//   3. read the receipt back from the Native contract (CosmWasm smart query over REST): sender = TrustJournal's qor1
// Writes evidence/journal-demo.json. Run: node scripts/dist/journal-demo.js
import { writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { encodeFunctionData, keccak256, type Address, type Hex } from "viem";
import { qoreAddresses } from "@qorechain/sdk";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath, NET, cosmosHashOf, explorerTx } from "./lib/index.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { bront } from "./lib/contracts.js";

const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const fleetDom = { chainId: 9800n, verifyingContract: d.contracts.FleetRegistry as Address };
const out: Record<string, unknown> = { journal: d.contracts.TrustJournal, nativeContract: (d as any).nativeJournal?.contract };
const link = async (h: Hex) => { const c = await cosmosHashOf(h); return c ? explorerTx(c) : undefined; };
const nonceFor = async (c: "FleetRegistry", kh: Hex) => { let n = BigInt(Date.now()); while (await publicClient.readContract({ ...at(c), functionName: "nonceUsed", args: [kh, n] } as any)) n++; return n; };
const dl = async () => (await publicClient.getBlock()).timestamp + 3600n;

// 0. a throwaway demo machine
const mk = keyFromSeed(randomBytes(32));
const machineId = keccak256(mk.publicKey) as Hex;
const cls = d.deviceClasses!["bront-edge-node"] as Hex;
{
  const n = await nonceFor("FleetRegistry", keyHash(keys.maker));
  const deadline = await dl();
  const zero = ("0x" + "0".repeat(64)) as Hex;
  const cred = E.encodeRegisterMachine(fleetDom, { machineId, deviceClass: cls, machineKeyHash: keyHash(mk), kind: 0, serviceCategory: zero, nonce: n, deadline });
  const pop = E.encodeMachinePoP(fleetDom, { machineId, machineKeyHash: keyHash(mk) });
  const h = await wallet.writeContract({ ...at("FleetRegistry"), functionName: "registerMachine", args: [machineId, cls, 0, zero, pubHex(mk), pubHex(keys.maker), sign(keys.maker, cred), sign(mk, pop), n, deadline] } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash: h });
  recordTx(d, "journal demo: register a throwaway demo machine (maker credential)", h);
  out.register = { machineId, evmHash: h, status: r.status, explorerUrl: await link(h) };
}
const revokeArgs = async () => {
  const n = await nonceFor("FleetRegistry", keyHash(keys.operator));
  const deadline = await dl();
  const m = E.encodeRevokeMachine(fleetDom, { machineId, nonce: n, deadline });
  return [machineId, pubHex(keys.operator), n, deadline, sign(keys.operator, m)] as const;
};

// 1. forced Native failure -> whole tx reverts (sent with a fixed gas limit so the revert is mined on-chain)
{
  const args = await revokeArgs();
  const data = encodeFunctionData({ abi: at("TrustJournal").abi, functionName: "revokeThenFailNative", args } as any);
  const h = await wallet.sendTransaction({ to: d.contracts.TrustJournal as Address, data, gas: 2_000_000n });
  const r = await publicClient.waitForTransactionReceipt({ hash: h });
  const revoked = await publicClient.readContract({ ...at("FleetRegistry"), functionName: "isRevoked", args: [machineId] } as any);
  recordTx(d, "journal demo: revoke + forced Native failure -> whole tx reverts (atomic)", h);
  out.forcedNativeFailure = { evmHash: h, receipt: r.status, machineStillActive: !revoked, explorerUrl: await link(h) };
}
// 2. journaled revocation
{
  const args = await revokeArgs();
  const h = await wallet.writeContract({ ...at("TrustJournal"), functionName: "revokeMachine", args, gas: 2_000_000n } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash: h });
  const revoked = await publicClient.readContract({ ...at("FleetRegistry"), functionName: "isRevoked", args: [machineId] } as any);
  recordTx(d, "journal demo: TrustJournal.revokeMachine -> EVM revocation + Native journal receipt in one tx", h);
  out.journaledRevocation = { evmHash: h, receipt: r.status, revoked, explorerUrl: await link(h) };
}
// 3. read the Native side (CosmWasm smart query)
{
  const q = Buffer.from(JSON.stringify({ latest: { limit: 5 } })).toString("base64");
  const j: any = await (await fetch(`${NET.rest}/cosmwasm/wasm/v1/contract/${(d as any).nativeJournal.contract}/smart/${q}`)).json();
  const journalQor = qoreAddresses({ evm: d.contracts.TrustJournal as string }).cosmos;
  const mine = (j.data?.receipts ?? []).filter((r: any) => r.sender === journalQor);
  out.nativeReceipts = { journalQor1: journalQor, latestFromBront: mine };
}
writeFileSync(repoPath("evidence/journal-demo.json"), json(out));
console.log(json(out));
