// bront-1 trust rules (change order 11.3), applied to a PAY from the BRONT EVM registries — by the gateway before it
// posts a payment, and again by the watchtower for every payment a batch executed (at the batch's height).
// Reads the live v4 contracts (deployments/diana.json); `blockNumber` reads historical state (same chain: the EVM
// block number is the QoreChain height, so a batch's `submittedAt` height is directly usable).
import type { Address, Hex } from "viem";
import { ABI, loadDeployment, publicClient } from "@bront/scripts";

export const REASON = {
  OK: 0,
  NOT_BOUND: 1, // the qledger account is not bound to a BRONT machine (BIND record)
  NO_CREDENTIAL: 2,
  PAYER_REVOKED: 3,
  NO_FRESH_CHECKIN: 4, // no CHECKIN within the freshness window
  PAYER_FIRMWARE: 5, // attested build no longer approved
  PAYER_RECALLED: 6,
  CATEGORY_NOT_ALLOWED: 7,
  OVER_DAILY_CAP: 8,
  PROVIDER_NOT_TRUSTED: 9,
  BAD_NONCE: 10,
  BAD_SIGNATURE: 11,
} as const;
export const REASON_NAME = Object.fromEntries(Object.entries(REASON).map(([k, v]) => [v, k])) as Record<number, string>;

const dep = loadDeployment();
const read = <T = any>(c: keyof typeof ABI, functionName: string, args: unknown[], blockNumber?: bigint) =>
  publicClient.readContract({ address: dep.contracts[c as keyof typeof dep.contracts] as Address, abi: ABI[c], functionName, args, ...(blockNumber ? { blockNumber } : {}) } as any) as Promise<T>;

export interface PayCheck {
  payer: Hex; // BRONT machineId
  provider: Hex;
  category: Hex;
  amount: bigint;
  lastCheckinAt?: number; // unix seconds of the payer's latest CHECKIN on bront-1
  spentToday: bigint; // the payer's rollup spend today before this payment
  now: number; // unix seconds
  blockNumber?: bigint;
}

/** 0 when the payment may be included, otherwise a REASON code (and the provider's MachineWallet reason). */
export async function checkPay(p: PayCheck): Promise<{ code: number; detail?: string }> {
  const b = p.blockNumber;
  const m = await read<any>("FleetRegistry", "getMachine", [p.payer], b);
  if (!m.registered || !(await read<boolean>("FleetRegistry", "hasActiveCredential", [p.payer], b))) return { code: REASON.NO_CREDENTIAL };
  if (m.revoked) return { code: REASON.PAYER_REVOKED };
  const freshness = Number(dep.params.freshnessSeconds);
  if (!p.lastCheckinAt || p.lastCheckinAt + freshness < p.now) return { code: REASON.NO_FRESH_CHECKIN };
  const fw = await read<number>("Attestation", "firmwareVersion", [p.payer], b);
  const man = await read<Hex>("Attestation", "firmwareManifest", [p.payer], b);
  if ((await read<Hex>("ReleaseRegistry", "approvedManifest", [m.deviceClass, fw], b)).toLowerCase() !== man.toLowerCase()) return { code: REASON.PAYER_FIRMWARE };
  if (await read<boolean>("ReleaseRegistry", "isBlockedByRecall", [await read<bigint>("Attestation", "lastReleaseId", [p.payer], b)], b)) return { code: REASON.PAYER_RECALLED };
  if (!(await read<boolean>("MachineWallet", "isCategoryAllowed", [p.payer, p.category], b))) return { code: REASON.CATEGORY_NOT_ALLOWED };
  // same numeric daily cap as the EVM lane's policy for this category (rollup lane currency: QOR, 6 decimals)
  const [cap] = await read<[bigint, bigint, bigint]>("MachineWallet", "categoryPolicy", [p.payer, p.category], b);
  if (p.spentToday + p.amount > cap) return { code: REASON.OVER_DAILY_CAP, detail: `${p.spentToday}+${p.amount}>${cap}` };
  const why = Number(await read<number>("MachineWallet", "providerTrust", [p.provider, p.category], b));
  if (why !== 0) return { code: REASON.PROVIDER_NOT_TRUSTED, detail: `MachineWallet.providerTrust=${why}` };
  return { code: REASON.OK };
}
