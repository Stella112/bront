// Create deployments/diana.json from the forge broadcast of contracts/script/Deploy.s.sol (v3: recall, providers + escrow, FixChannel).
// The previous record is kept as deployments/diana-v2.json (history).
// Machines are NOT listed here: the VPS agents and phones register themselves through the control service.
// v3 pays provider MACHINES (registered, attested), not addresses.
import { readFileSync, existsSync, copyFileSync } from "node:fs";
import { keccak256, toBytes, type Address } from "viem";
import { FUSD, relayerAccount, repoPath, json } from "./lib/chain.js";
import { saveDeployment, type Deployment } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { keyHash } from "@bront/pq";

const run = JSON.parse(readFileSync(repoPath("contracts/broadcast/Deploy.s.sol/9800/run-latest.json"), "utf8"));
const addr = (name: string) => run.transactions.find((t: any) => t.contractName === name).contractAddress as Address;
const relayer = await relayerAccount();
const keys = loadDemoKeys();
if (existsSync(repoPath("deployments/diana.json")) && !existsSync(repoPath("deployments/diana-v2.json"))) {
  copyFileSync(repoPath("deployments/diana.json"), repoPath("deployments/diana-v2.json"));
}

const d: Deployment = {
  network: "qorechain-diana",
  evmChainId: 9800,
  version: "v3",
  relayer: { qor1: relayer.cosmos, evm: relayer.evm as Address },
  contracts: {
    ReleaseRegistry: addr("ReleaseRegistry"),
    FleetRegistry: addr("FleetRegistry"),
    Attestation: addr("Attestation"),
    MachineWallet: addr("MachineWallet"),
    fUSD: FUSD,
    ClassicalMachineWallet: addr("ClassicalMachineWallet"),
    FixChannel: addr("FixChannel"),
  },
  deviceClasses: {
    "bront-edge-node": keccak256(toBytes("bront-edge-node")),
    "bront-phone-web": keccak256(toBytes("bront-phone-web")),
  },
  // must equal contracts/script/Deploy.s.sol; dailyCap = 1 fUSD/day per machine
  params: { challengeBlocks: 600, freshnessSeconds: 1800, dailyCap: "1000000", receiptWindowBlocks: 150 },
  categories: Object.fromEntries(["COMPUTE", "CHARGING", "MAPS", "REPAIR"].map((c) => [c, keccak256(toBytes(c))])),
  keyHashes: { maker: keyHash(keys.maker), auditor: keyHash(keys.auditor), operator: keyHash(keys.operator), attacker: keyHash(keys.attacker) },
  machines: {},
  txs: run.transactions.map((t: any) => ({ step: `deploy ${t.contractName}`, hash: t.hash })),
};
saveDeployment(d);
console.log(json(d));
