// Create deployments/diana.json from the forge broadcast of contracts/script/Deploy.s.sol (v2).
// Machines are NOT listed here: the VPS agents and phones register themselves through the control service.
// The service-provider payee is the relayer mnemonic's index-1 account (so test fUSD stays recoverable).
import { readFileSync } from "node:fs";
import { deriveUnifiedAccount } from "@qorechain/sdk";
import { keccak256, toBytes, type Address } from "viem";
import { FUSD, loadEnv, relayerAccount, repoPath, json } from "./lib/chain.js";
import { saveDeployment, type Deployment } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { keyHash } from "@bront/pq";

const run = JSON.parse(readFileSync(repoPath("contracts/broadcast/Deploy.s.sol/9800/run-latest.json"), "utf8"));
const addr = (name: string) => run.transactions.find((t: any) => t.contractName === name).contractAddress as Address;
const relayer = await relayerAccount();
const provider = await deriveUnifiedAccount(loadEnv().RELAYER_MNEMONIC, 1);
const keys = loadDemoKeys();

const d: Deployment = {
  network: "qorechain-diana",
  evmChainId: 9800,
  relayer: { qor1: relayer.cosmos, evm: relayer.evm as Address },
  contracts: {
    ReleaseRegistry: addr("ReleaseRegistry"),
    FleetRegistry: addr("FleetRegistry"),
    Attestation: addr("Attestation"),
    MachineWallet: addr("MachineWallet"),
    fUSD: FUSD,
    ClassicalMachineWallet: addr("ClassicalMachineWallet"),
  },
  deviceClasses: {
    "bront-edge-node": keccak256(toBytes("bront-edge-node")),
    "bront-phone-web": keccak256(toBytes("bront-phone-web")),
  },
  params: { challengeBlocks: 600, freshnessSeconds: 1800, dailyCap: "1000000" }, // 1 fUSD/day per machine
  payees: { chargingStation: provider.evm as Address }, // "service provider" (name kept for compatibility)
  keyHashes: { maker: keyHash(keys.maker), auditor: keyHash(keys.auditor), operator: keyHash(keys.operator), attacker: keyHash(keys.attacker) },
  machines: {},
  txs: run.transactions.map((t: any) => ({ step: `deploy ${t.contractName}`, hash: t.hash })),
};
saveDeployment(d);
console.log(json(d));
