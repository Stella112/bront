// ABIs from the Foundry build (contracts/out/*.json) + typed handles to the deployed contracts.
import { readFileSync } from "node:fs";
import { erc20Abi, type Abi, type Address } from "viem";
import { repoPath } from "./chain.js";
import { loadDeployment } from "./deployments.js";

const abiOf = (name: string): Abi =>
  JSON.parse(readFileSync(repoPath(`contracts/out/${name}.sol/${name}.json`), "utf8")).abi as Abi;

export const ABI = {
  ReleaseRegistry: abiOf("ReleaseRegistry"),
  FleetRegistry: abiOf("FleetRegistry"),
  Attestation: abiOf("Attestation"),
  MachineWallet: abiOf("MachineWallet"),
  fUSD: erc20Abi as Abi,
  ClassicalMachineWallet: abiOf("ClassicalMachineWallet"),
  FixChannel: abiOf("FixChannel"),
  HardwareKeyRegistry: abiOf("HardwareKeyRegistry"),
  IncidentFeed: abiOf("IncidentFeed"),
  TrustJournal: abiOf("TrustJournal"),
  RollupTrustCourt: abiOf("RollupTrustCourt"),
};

export type ContractName = keyof typeof ABI;

export function bront() {
  const d = loadDeployment();
  const at = (n: ContractName): { address: Address; abi: Abi } => ({ address: d.contracts[n] as Address, abi: ABI[n] });
  return { d, at };
}
