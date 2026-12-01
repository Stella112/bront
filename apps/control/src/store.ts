// Local registry of machines known to the control service (apps/control/data/machines.json, git-ignored).
// On-chain state is the source of truth; this file only remembers labels and pending registration requests.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import type { Hex } from "viem";

export interface MachineRecord {
  machineId: Hex;
  label: string;
  kind: "agent" | "phone";
  /** v3: consumer machines pay; provider machines sell a service category (e.g. COMPUTE) and sign receipts */
  role?: "consumer" | "provider";
  category?: string; // provider category label, e.g. COMPUTE
  deviceClass: string; // label, e.g. bront-edge-node
  keyHash: Hex;
  pubkey: Hex; // public data
  popSig: Hex; // public data (proof of possession)
  status: "pending" | "registered" | "failed";
  createdAt: string;
  shortCode: string; // shown on the phone + dashboard to match the QR
  txs: { step: string; evmHash?: string; explorerUrl?: string; status?: string; error?: string }[];
}

const DIR = new URL("../../data/", import.meta.url);
const FILE = new URL("machines.json", DIR);

export function loadMachines(): MachineRecord[] {
  return existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : [];
}

export function saveMachines(list: MachineRecord[]) {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(FILE, JSON.stringify(list, null, 2));
}

export function upsertMachine(rec: MachineRecord) {
  const list = loadMachines();
  const i = list.findIndex((m) => m.machineId.toLowerCase() === rec.machineId.toLowerCase());
  if (i >= 0) list[i] = rec;
  else list.push(rec);
  saveMachines(list);
}

export function findMachine(id: string): MachineRecord | undefined {
  return loadMachines().find((m) => m.machineId.toLowerCase() === id.toLowerCase());
}

const RUNS = new URL("demo-runs.json", DIR);
export function appendRun(run: unknown) {
  mkdirSync(DIR, { recursive: true });
  const list: unknown[] = existsSync(RUNS) ? JSON.parse(readFileSync(RUNS, "utf8")) : [];
  list.unshift(run);
  writeFileSync(RUNS, JSON.stringify(list.slice(0, 50), (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
}
export const recentRuns = (): unknown[] => (existsSync(RUNS) ? JSON.parse(readFileSync(RUNS, "utf8")) : []);
