// Release bundle + the robot's LOCAL post-quantum check (real ML-DSA-87 via @qorechain/pqc, through @bront/pq).
// The "maker server" that hosts bundles is SIMULATED: a local folder (apps/sim/data/bundles).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import type { Address, Hex } from "viem";
import { encodeApproveRelease, keyHash, verify } from "@bront/pq";

export interface Approval {
  role: number; // 0 maker, 1 auditor, 2 operator
  pubkey: Hex;
  nonce: string;
  deadline: string;
  sig: Hex;
}

export interface Bundle {
  simulated: true;
  chainId: number;
  registry: Address; // ReleaseRegistry the approvals were signed for
  releaseId: string;
  deviceClass: Hex;
  version: number;
  manifestHash: Hex;
  approvals: Approval[];
}

export interface BundleCheck {
  ok: boolean;
  reason?: string;
  validRoles: number[];
}

/**
 * A robot accepts a bundle only if EVERY approval is a valid ML-DSA-87 signature by the on-chain key of the
 * role it claims, over exactly this release, and at least two DISTINCT roles approved.
 */
export function verifyBundle(b: Bundle, roleKeyHashes: readonly Hex[]): BundleCheck {
  const roles = new Set<number>();
  for (const a of b.approvals) {
    if (a.role < 0 || a.role > 2) return { ok: false, reason: `invalid role ${a.role}`, validRoles: [] };
    if (keyHash(hexToBytes(a.pubkey)).toLowerCase() !== roleKeyHashes[a.role].toLowerCase()) {
      return { ok: false, reason: `approval for role ${a.role} is not signed with the registered role key`, validRoles: [...roles] };
    }
    const msg = encodeApproveRelease(
      { chainId: BigInt(b.chainId), verifyingContract: b.registry },
      {
        releaseId: BigInt(b.releaseId),
        deviceClass: b.deviceClass,
        version: b.version,
        manifestHash: b.manifestHash,
        role: a.role,
        nonce: BigInt(a.nonce),
        deadline: BigInt(a.deadline),
      },
    );
    if (!verify(a.pubkey, msg, a.sig)) return { ok: false, reason: `ML-DSA-87 signature of role ${a.role} does not verify`, validRoles: [...roles] };
    roles.add(a.role);
  }
  if (roles.size < 2) return { ok: false, reason: `needs 2 distinct roles, has ${roles.size}`, validRoles: [...roles] };
  return { ok: true, validRoles: [...roles].sort() };
}

function hexToBytes(h: Hex): Uint8Array {
  return Uint8Array.from(Buffer.from(h.slice(2), "hex"));
}

const DIR = new URL("../../data/bundles/", import.meta.url);
export const bundlePath = (b: Pick<Bundle, "version" | "releaseId">) => new URL(`release-${b.releaseId}-v${b.version}.json`, DIR);

export function saveBundle(b: Bundle) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(bundlePath(b), JSON.stringify(b, null, 2));
}

export function loadBundle(releaseId: string, version: number): Bundle | undefined {
  const p = bundlePath({ releaseId, version });
  return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Bundle) : undefined;
}
