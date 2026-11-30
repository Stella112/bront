// deployments/diana.json — machine-readable record for relayer, simulator and dashboard.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import type { Address } from "viem";
import { repoPath } from "./chain.js";

export interface Deployment {
  network: "qorechain-diana";
  evmChainId: 9800;
  relayer: { qor1: string; evm: Address };
  contracts: { ReleaseRegistry: Address; FleetRegistry: Address; Attestation: Address; MachineWallet: Address; fUSD: Address; ClassicalMachineWallet?: Address };
  deviceClasses?: Record<string, string>; // label -> keccak256(label)
  params: { challengeBlocks: number; freshnessSeconds: number; dailyCap: string };
  payees: { chargingStation: Address };
  keyHashes: Record<string, string>;
  machines: Record<string, string>; // name -> machineId
  txs: { step: string; hash: string; cosmosHash?: string }[]; // hash = EVM tx hash; cosmosHash = explorer hash
}

const FILE = repoPath("deployments/diana.json");

export const loadDeployment = (): Deployment => {
  if (!existsSync(FILE)) throw new Error("deployments/diana.json missing: deploy first");
  return JSON.parse(readFileSync(FILE, "utf8"));
};

export const saveDeployment = (d: Deployment) => {
  mkdirSync(repoPath("deployments/"), { recursive: true });
  writeFileSync(FILE, JSON.stringify(d, null, 2) + "\n");
};

export const recordTx = (d: Deployment, step: string, hash: string) => {
  d.txs.push({ step, hash });
  saveDeployment(d);
  console.log(`  ✓ ${step}: ${hash}`);
};
