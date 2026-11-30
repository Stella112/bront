// Same-origin APIs on the VPS (Caddy routes /api/control and /api/relayer to the 127.0.0.1 services).
export const CONTROL = process.env.NEXT_PUBLIC_CONTROL_URL ?? "/api/control";
export const RELAYER = process.env.NEXT_PUBLIC_RELAYER_URL ?? "/api/relayer";
export const EXPLORER = "https://explore.qore.network";

export interface Step {
  title: string;
  expected?: { status: string; error?: string };
  ok?: boolean;
  status?: string;
  error?: string;
  errorArgs?: unknown[];
  evmHash?: string;
  cosmosHash?: string;
  explorerUrl?: string;
  note?: string;
}
export interface Run { name: string; startedAt: string; finishedAt: string; allMatched: boolean; steps: Step[] }

export function adminToken(): string {
  try {
    return localStorage.getItem("bront-admin-token") ?? "";
  } catch {
    return "";
  }
}

export async function api<T = any>(path: string, init: RequestInit & { admin?: boolean } = {}): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (init.admin) headers["x-admin-token"] = adminToken();
  const r = await fetch(path, { ...init, headers: { ...headers, ...(init.headers as any) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error ? (typeof body.error === "string" ? body.error : body.error.name) : `HTTP ${r.status}`);
  return body as T;
}

export const short = (h?: string, n = 8) => (h ? `${h.slice(0, n)}…${h.slice(-6)}` : "—");
export const age = (sec: number | null | undefined) =>
  sec == null ? "never" : sec < 60 ? `${sec}s ago` : sec < 3600 ? `${Math.floor(sec / 60)}m ago` : `${Math.floor(sec / 3600)}h ago`;
