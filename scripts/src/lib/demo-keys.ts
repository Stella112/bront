// Demo ML-DSA-87 keys (maker, auditor, operator, 3 SIMULATED robots, attacker).
// Seeds live ONLY in keys/demo-keys.json (git-ignored). Never printed, never committed.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { keyFromSeed, keyHash, type PQKey } from "@bront/pq";
import { keccak256, toBytes, type Hex } from "viem";
import { repoPath } from "./chain.js";

export const ROLE_NAMES = ["maker", "auditor", "operator"] as const;
export const ROBOTS = ["robot-1", "robot-2", "robot-3"] as const;
export type KeyName = (typeof ROLE_NAMES)[number] | (typeof ROBOTS)[number] | "attacker";
const ALL: KeyName[] = [...ROLE_NAMES, ...ROBOTS, "attacker"];

const FILE = repoPath("keys/demo-keys.json");

export const machineId = (name: string): Hex => keccak256(toBytes(name));
export const DEVICE_CLASS: Hex = keccak256(toBytes("robot-class/charging-v1"));

/** Create missing seeds; returns true if the file changed. */
export function ensureDemoKeys(): boolean {
  mkdirSync(repoPath("keys/"), { recursive: true });
  const seeds: Record<string, string> = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")).seeds : {};
  let changed = false;
  for (const n of ALL) {
    if (!seeds[n]) {
      seeds[n] = "0x" + randomBytes(32).toString("hex");
      changed = true;
    }
  }
  if (changed) {
    writeFileSync(FILE, JSON.stringify({ warning: "DEMO SECRET SEEDS — git-ignored, never share", seeds }, null, 2), { mode: 0o600 });
  }
  return changed;
}

/** Bront Devices role keys (change order 10.2): one file per role, keys/maker/<role>.seed (git-ignored, mode 600),
 *  created by scripts/maker/ceremony. They override the older demo-keys.json role seeds when present. */
export const roleSeedFile = (role: (typeof ROLE_NAMES)[number]) => repoPath(`keys/maker/${role}.seed`);

export function loadDemoKeys(): Record<KeyName, PQKey> {
  if (!existsSync(FILE)) throw new Error("keys/demo-keys.json missing: run scripts/dist/keys.js");
  const { seeds } = JSON.parse(readFileSync(FILE, "utf8"));
  const out = {} as Record<KeyName, PQKey>;
  for (const n of ALL) out[n] = keyFromSeed(toBytes(seeds[n] as Hex));
  for (const r of ROLE_NAMES) {
    const f = roleSeedFile(r);
    if (existsSync(f)) out[r] = keyFromSeed(toBytes(readFileSync(f, "utf8").trim() as Hex));
  }
  return out;
}

export const publicKeyHashes = (keys: Record<KeyName, PQKey>) =>
  Object.fromEntries(ALL.map((n) => [n, keyHash(keys[n])])) as Record<KeyName, Hex>;
