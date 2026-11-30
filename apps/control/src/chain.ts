// Chain reads and signing helpers for the control service (Diana, deployments/diana.json v2).
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { ABI, loadDeployment, publicClient, type ContractName } from "@bront/scripts";

export const dep = loadDeployment();
export const CHAIN_ID = 9800n;
export const domain = (c: ContractName) => ({ chainId: CHAIN_ID, verifyingContract: dep.contracts[c] as Address });
export const classHash = (label: string): Hex => (dep.deviceClasses?.[label] as Hex) ?? keccak256(toBytes(label));

export const read = <T = any>(c: ContractName, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: dep.contracts[c] as Address, abi: ABI[c], functionName, args } as any) as Promise<T>;

export async function freshNonce(c: ContractName, signerKeyHash: Hex): Promise<bigint> {
  for (let n = BigInt(Date.now()); ; n++) if (!(await read<boolean>(c, "nonceUsed", [signerKeyHash, n]))) return n;
}

export const blockTime = async () => (await publicClient.getBlock()).timestamp;
export const deadline = async () => (await blockTime()) + 3600n;

export const fmtV = (v: number) => `v${Math.floor(v / 1e6)}.${Math.floor((v % 1e6) / 1e3)}.${v % 1e3}`;
export const parseV = (s: string) => {
  const [a, b, c] = s.replace(/^v/, "").split(".").map(Number);
  return a * 1_000_000 + (b ?? 0) * 1_000 + (c ?? 0);
};
