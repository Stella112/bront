// BRONT relayer HTTP service (node:http). Binds 127.0.0.1 by default.
// POST /intent {action, args, submitIfReverts?} | GET /health | GET /deployment
// PUBLIC requests: Caddy (scripts/vps/Caddyfile.bront) forwards internet traffic with header
// `X-Bront-Public: 1` (set by the proxy, cannot be removed by clients). Those may only submit a
// machine's own signed actions (requestChallenge, submitAttestation, payService), never forced
// reverts, and are rate-limited per client IP. Local callers (agents, control service) are trusted.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadDeployment } from "@bront/scripts";
import { submitIntent, health, IntentError } from "./intents.js";

const PORT = Number(process.env.RELAYER_PORT ?? 8790);
const HOST = process.env.RELAYER_HOST ?? "127.0.0.1";
const MAX_BODY = 256 * 1024; // intents carry ~2.6 KB keys + ~4.6 KB signatures (hex ~2x)
const RATE = { windowMs: 10 * 60_000, max: Number(process.env.PUBLIC_RATE_MAX ?? 30) }; // per IP per 10 min

const hits = new Map<string, number[]>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const arr = (hits.get(ip) ?? []).filter((t) => now - t < RATE.windowMs);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > RATE.max;
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type",
  });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
}

async function readBody(req: IncomingMessage): Promise<any> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw new IntentError(413, { error: "body too large" });
    chunks.push(c as Buffer);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
  } catch {
    throw new IntentError(400, { error: "invalid JSON" });
  }
}

const server = createServer(async (req, res) => {
  const isPublic = req.headers["x-bront-public"] === "1";
  const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
  const url = (req.url ?? "/").replace(/^\/api\/relayer/, "") || "/";
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && url === "/health") return send(res, 200, await health());
    if (req.method === "GET" && url === "/deployment") {
      const d = loadDeployment();
      return send(res, 200, { network: d.network, contracts: d.contracts, deviceClasses: d.deviceClasses, payees: d.payees, keyHashes: d.keyHashes, relayer: d.relayer });
    }
    if (req.method === "POST" && url === "/intent") {
      if (isPublic && rateLimited(ip)) return send(res, 429, { error: "rate limited", retryAfterSec: RATE.windowMs / 1000 });
      return send(res, 200, await submitIntent(await readBody(req), { public: isPublic }));
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    if (e instanceof IntentError) return send(res, e.status, e.body);
    console.error(e);
    send(res, 500, { error: String((e as Error).message).split("\n")[0] });
  }
});

server.listen(PORT, HOST, () => console.log(`BRONT relayer on http://${HOST}:${PORT}  (POST /intent, GET /health)`));
