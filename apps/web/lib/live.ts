"use client";
// Small polling hook for BRONT's live feeds (same-origin /api/control, which the VPS serves from chain reads).
// Every number the app pages show comes from these feeds or straight from the chain; nothing is made up.
import { useEffect, useState } from "react";
import { api, CONTROL } from "./api";

export function useFeed<T = any>(path: string | null, ms = 20_000): { data: T | null; err: string | null; at: number | null } {
  const [data, setData] = useState<T | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => {
    if (!path) return;
    let live = true;
    let busy = false; // per effect run, so a re-run (React dev double-invoke) never skips its first load
    const load = async () => {
      if (busy) return;
      busy = true;
      try {
        const d = await api<T>(`${CONTROL}${path}`);
        if (live) { setData(d); setErr(null); setAt(Date.now()); }
      } catch (e) {
        if (live) setErr((e as Error).message);
      } finally { busy = false; }
    };
    load();
    const t = setInterval(load, ms);
    return () => { live = false; clearInterval(t); };
  }, [path, ms]);
  return { data, err, at };
}

export interface ProofRow {
  block: number; at: number; evmHash: string; explorerUrl?: string; feature: string; kind: string;
  result: "success" | "reverted"; reason?: string; machineId?: string; detail: string;
}

export const fusd = (n: number | undefined | null, d = 2) => (n == null || Number.isNaN(n) ? "—" : `${n.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 })} fUSD`);
export const ago = (unixSec?: number | null) => {
  if (!unixSec) return "—";
  const s = Math.max(0, Math.floor(Date.now() / 1000 - unixSec));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};
export const isActive = (m: any) => m?.registered && !m?.revoked && m?.status === "registered";
