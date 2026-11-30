// Maker / auditor / operator acting with their demo ML-DSA-87 keys (real signatures; demo identities).
import type { Hex } from "viem";
import { encodeApproveRelease, encodeRevokeMachine, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { intent, type RelayerResult } from "./relayer-client.js";
import { domain, freshNonce, deadline } from "./chain.js";
import type { Approval } from "./bundle.js";

export const ROLE_ID = { maker: 0, auditor: 1, operator: 2 } as const;
export type RoleName = keyof typeof ROLE_ID;

export interface ReleaseInfo {
  releaseId: bigint;
  deviceClass: Hex;
  version: number;
  manifestHash: Hex;
}

/** Sign an approval for a release (used for the bundle AND the on-chain intent — the same bytes). */
export async function signApproval(key: PQKey, role: number, rel: ReleaseInfo): Promise<Approval> {
  const nonce = await freshNonce("ReleaseRegistry", keyHash(key));
  const dl = await deadline();
  const msg = encodeApproveRelease(domain("ReleaseRegistry"), { ...rel, role, nonce, deadline: dl });
  return { role, pubkey: pubHex(key), nonce: nonce.toString(), deadline: dl.toString(), sig: sign(key, msg) };
}

export const approveIntent = (rel: ReleaseInfo, a: Approval, force = false): Promise<RelayerResult> =>
  intent("approveRelease", [rel.releaseId, a.role, a.pubkey, a.nonce, a.deadline, a.sig], force);

export async function revokeMachine(operator: PQKey, machineId: Hex): Promise<RelayerResult> {
  const nonce = await freshNonce("FleetRegistry", keyHash(operator));
  const dl = await deadline();
  const msg = encodeRevokeMachine(domain("FleetRegistry"), { machineId, nonce, deadline: dl });
  return intent("revokeMachine", [machineId, pubHex(operator), nonce, dl, sign(operator, msg)]);
}
