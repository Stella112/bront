// Run records (apps/sim/data/runs, git-ignored) shared by CLI and control service.
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import type { Step } from "./scenarios.js";

const DIR = new URL("../../data/runs/", import.meta.url);
const LATEST = new URL("../latest-run.json", DIR);
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);

export interface Run {
  simulated: string;
  network: "qorechain-diana";
  evmChainId: 9800;
  source: "cli" | "dashboard";
  scenarios: number[];
  startedAt: string;
  finishedAt: string;
  explorerNote: string;
  allMatched: boolean;
  steps: Step[];
}

export function saveRun(source: Run["source"], scenarios: number[], startedAt: string, steps: Step[]): Run {
  const run: Run = {
    simulated: "robots, bundle server and installs are simulated; signatures, checks and txs are real",
    network: "qorechain-diana", evmChainId: 9800, source, scenarios, startedAt, finishedAt: new Date().toISOString(),
    explorerNote: "explore.qore.network (network switch: Testnet). Reverted EVM calls show Cosmos 'success'; see event ethereumTxFailed.",
    allMatched: steps.every((s) => s.ok), steps,
  };
  mkdirSync(DIR, { recursive: true });
  writeFileSync(new URL(`${startedAt.replace(/[:.]/g, "-")}-${source}.json`, DIR), ser(run));
  writeFileSync(LATEST, ser(run));
  return run;
}

export const latestRun = (): Run | undefined => (existsSync(LATEST) ? JSON.parse(readFileSync(LATEST, "utf8")) : undefined);
