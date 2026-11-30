// Small read helpers shared by robots, roles and the attacker.
import type { Address, Hex } from "viem";
import { ABI, loadDeployment, publicClient, type ContractName } from "@bront/scripts";

export const dep = loadDeployment();
export const CHAIN_ID = 9800n;
export const domain = (c: ContractName) => ({ chainId: CHAIN_ID, verifyingContract: dep.contracts[c] as Address });

export const read = <T = any>(c: ContractName, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: dep.contracts[c] as Address, abi: ABI[c], functionName, args } as any) as Promise<T>;

export async function freshNonce(c: ContractName, signerKeyHash: Hex): Promise<bigint> {
  for (let n = BigInt(Date.now()); ; n++) if (!(await read<boolean>(c, "nonceUsed", [signerKeyHash, n]))) return n;
}

export const deadline = async () => (await publicClient.getBlock()).timestamp + 3600n;
export const blockTime = async () => (await publicClient.getBlock()).timestamp;

export async function roleKeyHashes(): Promise<Hex[]> {
  return Promise.all([0n, 1n, 2n].map((i) => read<Hex>("ReleaseRegistry", "roleKeyHash", [i])));
}
