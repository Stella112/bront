// Create deployments/diana.json from the forge broadcast of contracts/script/Deploy.s.sol.
// The charging-station payee is the relayer mnemonic's index-1 account (so test fUSD stays recoverable).
import { readFileSync } from "node:fs";
import { deriveUnifiedAccount } from "@qorechain/sdk";
import type { Address } from "viem";
import { FUSD, loadEnv, relayerAccount, repoPath, json } from "./lib/chain.js";
import { saveDeployment, type Deployment } from "./lib/deployments.js";
import { loadDemoKeys, publicKeyHashes, ROBOTS, machineId } from "./lib/demo-keys.js";

const run = JSON.parse(readFileSync(repoPath("contracts/broadcast/Deploy.s.sol/9800/run-latest.json"), "utf8"));
const addr = (name: string) => run.transactions.find((t: any) => t.contractName === name).contractAddress as Address;
const relayer = await relayerAccount();
const charger = await deriveUnifiedAccount(loadEnv().RELAYER_MNEMONIC, 1);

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
  },
  params: { challengeBlocks: 600, freshnessSeconds: 3600, dailyCap: "50000000" },
  payees: { chargingStation: charger.evm as Address },
  keyHashes: publicKeyHashes(loadDemoKeys()),
  machines: Object.fromEntries(ROBOTS.map((r) => [r, machineId(r)])),
  txs: run.transactions.map((t: any) => ({ step: `deploy ${t.contractName}`, hash: t.hash })),
};
saveDeployment(d);
console.log(json(d));
