// What each check is based on. Only "crypto" and "chain" checks count towards a verdict; "reported" is shown but never trusted.
//   crypto   — computed by this code (in the visitor's browser): ML-DSA-87 verify, keccak of a public key, rebuilt signed bytes, roots.
//   chain    — read by this code straight from QoreChain's public endpoints (EVM JSON-RPC, Cosmos REST), not from BRONT's servers.
//   reported — supplied by BRONT's own servers (labels, server timestamps, agent /status). Not verified.
export type Level = "crypto" | "chain" | "reported";

export interface Check {
  label: string;
  level: Level;
  ok: boolean;
  detail?: string;
  /** shown, but not part of the verdict (e.g. a signature check on a tx the chain refused for that very reason) */
  informational?: boolean;
}

export const DIANA = {
  chainId: 9800,
  evmRpc: "https://evm-testnet.qore.host",
  rest: "https://api-testnet.qore.host",
  explorer: "https://explore.qore.network",
} as const;

/** true when every non-informational crypto/chain check passed and there was at least one of each */
export function verdictOf(checks: Check[]): boolean {
  const counted = checks.filter((c) => !c.informational && c.level !== "reported");
  return counted.length > 0 && counted.every((c) => c.ok) && counted.some((c) => c.level === "crypto") && counted.some((c) => c.level === "chain");
}
