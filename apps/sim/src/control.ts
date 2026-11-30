// Demo control service for the dashboard (node:http, 127.0.0.1:8791). Signing stays server-side:
// the browser never sees a key. One scenario at a time (409 while busy).
//   GET /state | GET /runs/latest | POST /scenario/:n (1-7) | POST /scenario/all
import { createServer, type ServerResponse } from "node:http";
import { RUNNERS, SCENARIOS, type Step } from "./scenarios.js";
import { fleetState } from "./state.js";
import { ensureRelayer } from "./relayer-boot.js";
import { saveRun, latestRun } from "./runs.js";

const PORT = Number(process.env.CONTROL_PORT ?? 8791);
const ORIGIN = process.env.DASHBOARD_ORIGIN ?? "http://localhost:3000";
let busy: { scenarios: number[]; since: string } | undefined;

// /state: one shared in-flight read, cached for a few seconds (many dashboard polls -> one set of RPC reads)
let cache: { at: number; value: unknown } | undefined;
let inflight: Promise<unknown> | undefined;
async function cachedState(): Promise<unknown> {
  if (cache && Date.now() - cache.at < 5_000) return cache.value;
  inflight ??= fleetState()
    .then((v) => ((cache = { at: Date.now(), value: v }), v))
    .finally(() => (inflight = undefined));
  return inflight;
}

const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x));
function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": ORIGIN,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  });
  res.end(ser(body));
}

createServer(async (req, res) => {
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && req.url === "/state") return send(res, 200, { ...((await cachedState()) as object), busy: busy ?? null, scenarios: SCENARIOS });
    if (req.method === "GET" && req.url === "/runs/latest") return send(res, 200, latestRun() ?? null);
    const m = req.method === "POST" && req.url?.match(/^\/scenario\/(all|[1-7])$/);
    if (m) {
      if (busy) return send(res, 409, { error: "a scenario is already running", busy });
      const list = m[1] === "all" ? [1, 2, 3, 4, 5, 6, 7] : [Number(m[1])];
      busy = { scenarios: list, since: new Date().toISOString() };
      const startedAt = busy.since;
      const steps: Step[] = [];
      try {
        await ensureRelayer(BigInt(list.length * 6));
        for (const n of list) steps.push(...(await RUNNERS[n]((l) => console.log(l))));
        return send(res, 200, saveRun("dashboard", list, startedAt, steps));
      } catch (e) {
        const run = steps.length ? saveRun("dashboard", list, startedAt, steps) : null;
        return send(res, 500, { error: String((e as Error).message).split("\n")[0], partial: run });
      } finally {
        busy = undefined;
        cache = undefined; // state changed on-chain
      }
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    console.error(e);
    send(res, 500, { error: String((e as Error).message).split("\n")[0] });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`BRONT demo control on http://127.0.0.1:${PORT} (dashboard origin ${ORIGIN})`));
