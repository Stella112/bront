// HTTP client for the BRONT relayer (apps/relayer). The control service acts ONLY through it (single sender).
import type { Hex } from "viem";

export const RELAYER_URL = process.env.RELAYER_URL ?? "http://127.0.0.1:8790";

export interface RelayerResult {
  action: string;
  status: "success" | "reverted";
  evmHash: Hex;
  cosmosHash?: string;
  explorerUrl?: string;
  gasUsed: string;
  blockNumber: string;
  error?: { name: string; args: unknown[] };
  returnValue?: Record<string, string>;
}

const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));

/** Submit an intent. `force` = submitIfReverts: get a REAL on-chain revert instead of a simulation refusal. */
export async function intent(action: string, args: unknown[], force = false): Promise<RelayerResult> {
  const r = await fetch(`${RELAYER_URL}/intent`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: ser({ action, args, submitIfReverts: force }),
  });
  const body = await r.json();
  if (r.status !== 200) throw new Error(`relayer HTTP ${r.status} for ${action}: ${ser(body)}`);
  return body as RelayerResult;
}

export async function relayerHealth(): Promise<any | undefined> {
  try {
    const r = await fetch(`${RELAYER_URL}/health`, { signal: AbortSignal.timeout(3000) });
    return r.ok ? await r.json() : undefined;
  } catch {
    return undefined;
  }
}
