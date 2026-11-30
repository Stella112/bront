// Client for the local BRONT demo control service (apps/sim/src/control.ts).
export const CONTROL_URL = process.env.NEXT_PUBLIC_CONTROL_URL ?? "http://127.0.0.1:8791";

export interface Step {
  scenario: number;
  title: string;
  expected: { status: "success" | "reverted"; error?: string };
  ok: boolean;
  status?: "success" | "reverted";
  error?: string;
  errorArgs?: unknown[];
  evmHash?: string;
  cosmosHash?: string;
  explorerUrl?: string;
  gasUsed?: string;
  note?: string;
}

export interface Run {
  source: "cli" | "dashboard";
  scenarios: number[];
  startedAt: string;
  finishedAt: string;
  allMatched: boolean;
  steps: Step[];
}

export interface Robot {
  name: string;
  machineId: string;
  registered: boolean;
  revoked: boolean;
  attestedFirmware: string | null;
  installedFirmware: string | null;
  lastAttestationAgeSec: number | null;
  attestationFresh: boolean;
  spentToday: number;
  dailyCap: number;
  balance: number;
  payeeApproved: boolean;
}

export interface Release {
  id: number;
  deviceClass: string;
  version: string;
  approvals: string[];
  revocationVotes: string[];
  status: "approved" | "pending" | "revoked";
}

export interface State {
  network: { name: string; evmChainId: number; explorer: string };
  contracts: Record<string, string>;
  chargingStation: string;
  relayer: { relayer: { qor1: string; evm: string }; balanceQOR: number; window: { live: boolean; remainingTxs: string; remainingBlocks: string } } | null;
  fleet: Robot[];
  releases: Release[];
  lastApproved: string | null;
  busy: { scenarios: number[]; since: string } | null;
  scenarios: Record<string, { title: string; expected: string }>;
}

export async function getState(): Promise<State> {
  const r = await fetch(`${CONTROL_URL}/state`, { cache: "no-store" });
  if (!r.ok) throw new Error(`control service HTTP ${r.status}`);
  return r.json();
}

export async function getLatestRun(): Promise<Run | null> {
  const r = await fetch(`${CONTROL_URL}/runs/latest`, { cache: "no-store" });
  return r.ok ? r.json() : null;
}

export async function runScenario(n: number | "all"): Promise<Run & { error?: string; partial?: Run }> {
  const r = await fetch(`${CONTROL_URL}/scenario/${n}`, { method: "POST" });
  const body = await r.json();
  if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`);
  return body;
}
