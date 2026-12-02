// deployments/diana.json — machine-readable record for relayer, simulator and dashboard.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import type { Address } from "viem";
import { repoPath } from "./chain.js";

export interface Deployment {
  network: "qorechain-diana";
  evmChainId: 9800;
  relayer: { qor1: string; evm: Address };
  version?: string; // "v3" from change orders 2-4
  kemPublicKeys?: { insurer: string; auditor: string }; // ML-KEM-1024 PUBLIC keys incident reports are sealed to
  previous?: Record<string, string>; // superseded contracts kept as on-chain history (e.g. FixChannel_v3_0)
  deployBlock?: number; // first block of this deployment (proof feed scans from here)
  contracts: {
    ReleaseRegistry: Address; FleetRegistry: Address; Attestation: Address; MachineWallet: Address; fUSD: Address;
    ClassicalMachineWallet?: Address; FixChannel?: Address; HardwareKeyRegistry?: Address; IncidentFeed?: Address; TrustJournal?: Address; RollupTrustCourt?: Address;
  };
  maker?: { name: string; label: string; custody: string; roles: Record<string, { keyHash: string; registerTx?: string }> };
  deviceClasses?: Record<string, string>; // label -> keccak256(label)
  params: { challengeBlocks: number; freshnessSeconds: number; dailyCap: string; receiptWindowBlocks?: number; disputeWindowBlocks?: number; maxPaymentsPerHour?: number };
  categories?: Record<string, string>; // label -> keccak256(label), e.g. COMPUTE
  payees?: { chargingStation: Address }; // v1/v2 only (v3 pays provider MACHINES)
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
