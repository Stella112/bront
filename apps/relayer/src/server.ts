// BRONT relayer HTTP service (node:http). Local demo service: binds 127.0.0.1.
// POST /intent {action, args, submitIfReverts?} | GET /health | GET /deployment
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { loadDeployment } from "@bront/scripts";
import { submitIntent, health, IntentError } from "./intents.js";

const PORT = Number(process.env.RELAYER_PORT ?? 8790);
const HOST = process.env.RELAYER_HOST ?? "127.0.0.1";
const MAX_BODY = 256 * 1024; // intents carry ~2.6 KB keys + ~4.6 KB signatures (hex ~2x)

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
  try {
    if (req.method === "OPTIONS") return send(res, 204, {});
    if (req.method === "GET" && req.url === "/health") return send(res, 200, await health());
    if (req.method === "GET" && req.url === "/deployment") {
      const d = loadDeployment();
      return send(res, 200, { network: d.network, contracts: d.contracts, machines: d.machines, payees: d.payees, keyHashes: d.keyHashes, relayer: d.relayer });
    }
    if (req.method === "POST" && req.url === "/intent") return send(res, 200, await submitIntent(await readBody(req)));
    send(res, 404, { error: "not found" });
  } catch (e) {
    if (e instanceof IntentError) return send(res, e.status, e.body);
    console.error(e);
    send(res, 500, { error: String((e as Error).message).split("\n")[0] });
  }
});

server.listen(PORT, HOST, () => console.log(`BRONT relayer on http://${HOST}:${PORT}  (POST /intent, GET /health)`));
