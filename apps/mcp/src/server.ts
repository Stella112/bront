#!/usr/bin/env node
// BRONT fleet analyst — a READ-ONLY MCP server for debugging the live fleet (description §6: "MCP server: read-only debugging").
// It holds no keys and has no write tools: every tool only reads the public BRONT endpoints (the same ones the dashboard
// uses) or QoreChain Diana's public EVM RPC. MCP SDK: @modelcontextprotocol/sdk 1.32.2 (node_modules/@modelcontextprotocol/
// sdk/dist/esm/server/mcp.d.ts: McpServer.registerTool; server/stdio.d.ts: StdioServerTransport).
// Use from an MCP client (e.g. Claude Code):  claude mcp add bront -- node apps/mcp/dist/server.js
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createPublicClient, decodeErrorResult, http, parseAbiItem, type Hex } from "viem";
import { BRONT_ERRORS } from "./errors.js";

const ORIGIN = process.env.BRONT_ORIGIN ?? "https://bront.38-49-209-149.sslip.io";
const EVM_RPC = process.env.BRONT_EVM_RPC ?? "https://evm-testnet.qore.host";
const REST = process.env.BRONT_REST ?? "https://api-testnet.qore.host";
const pub = createPublicClient({ transport: http(EVM_RPC) });
const ERR_ABI = BRONT_ERRORS.map((e) => parseAbiItem(e));
const ser = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 1);
const text = (v: unknown) => ({ content: [{ type: "text" as const, text: typeof v === "string" ? v : ser(v) }] });
const get = async (path: string) => {
  const r = await fetch(`${ORIGIN}${path}`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return r.json();
};
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const server = new McpServer({ name: "bront-fleet-analyst", version: "1.0.0" });

server.registerTool("fleet_overview", {
  title: "Fleet overview",
  description: "Machines (registered, revoked, stopped by recall), releases and approvals, recalls and the relayer window, from the live BRONT control service.",
  annotations: RO,
}, async () => {
  const st: any = await get("/api/control/state");
  return text({
    network: st.network, contracts: st.contracts,
    machines: (st.machines ?? []).map((m: any) => ({ label: m.label, kind: m.kind, role: m.role, machineId: m.machineId, status: m.status, revoked: m.revoked, stoppedByRecall: m.stoppedByRecall, kemKeyBound: m.kemKeyBound })),
    releases: (st.releases ?? []).map((r: any) => ({ id: r.id, version: r.version, deviceClass: r.deviceClass, approved: r.approved, recalled: r.recall?.done, approvals: r.approvals?.length })),
    relayerWindow: st.relayer?.window,
  });
});

server.registerTool("machine_passport", {
  title: "Machine passport",
  description: "Everything the chain says about one machine: credential, class, release + approvals, last attestation, recall/revocation, provider category, KEM and passkey binding, pqcKeyStatus, spend per category, last transactions.",
  inputSchema: { machineId: z.string().regex(/^0x[0-9a-fA-F]{64}$/).describe("bytes32 machine id") },
  annotations: RO,
}, async ({ machineId }) => text(await get(`/api/control/passport/${machineId}`)));

server.registerTool("agent_status", {
  title: "VPS machine status",
  description: "Live /status of a VPS machine agent (1 = consumer, 2 = COMPUTE provider): running version and manifest hash, last attestation, payments, escrows, sealed-fix state, rollup state, emulated-TPM quote.",
  inputSchema: { agent: z.number().int().min(1).max(2) },
  annotations: RO,
}, async ({ agent }) => text(await get(`/agents/${agent}/status`)));

server.registerTool("proof_rows", {
  title: "Proof rows",
  description: "Rows of the public /proof page (every claim as a testnet tx, newest first), filterable by feature, result and machine.",
  inputSchema: {
    feature: z.string().optional().describe("maker, release, recall, fleet, attestation, policy, payment, fix, refusal, hardware-key, insurer, cross-vm, rollup"),
    result: z.enum(["success", "reverted"]).optional(),
    machine: z.string().optional().describe("machine id (prefix ok)"),
    limit: z.number().int().min(1).max(200).default(25),
  },
  annotations: RO,
}, async ({ feature, result, machine, limit }) => {
  const d: any = await get("/api/control/proof?limit=1000");
  const rows = (d.rows ?? []).filter((r: any) => (!feature || r.feature === feature) && (!result || r.result === result) &&
    (!machine || String(r.machineId ?? "").toLowerCase().startsWith(machine.toLowerCase())));
  return text({ total: rows.length, rows: rows.slice(0, limit) });
});

server.registerTool("rollup_status", {
  title: "bront-1 rollup",
  description: "bront-1 batches (anchor txs, included and rejected payments with reason codes, check-ins, withdrawals) and the watchtower's signed verdicts.",
  annotations: RO,
}, async () => {
  const [g, w] = await Promise.all([get("/api/control/rollup/state"), get("/api/control/rollup/watch").catch(() => null)]);
  return text({ gateway: g, watchtower: w });
});

server.registerTool("explain_tx", {
  title: "Explain a BRONT transaction",
  description: "Given an EVM tx hash on Diana: status, target, gas, and for a revert the decoded BRONT error (replayed with eth_call at the parent block), plus the Cosmos hash used by explore.qore.network.",
  inputSchema: { evmHash: z.string().regex(/^0x[0-9a-fA-F]{64}$/) },
  annotations: RO,
}, async ({ evmHash }) => {
  const hash = evmHash as Hex;
  const [rc, tx] = await Promise.all([pub.getTransactionReceipt({ hash }), pub.getTransaction({ hash })]);
  let reason: unknown;
  if (rc.status !== "success") {
    try {
      await pub.call({ account: tx.from, to: tx.to!, data: tx.input, value: tx.value, gas: tx.gas, blockNumber: rc.blockNumber - 1n });
      reason = "replay did not revert (state-dependent revert)";
    } catch (e: any) {
      const raw: Hex | undefined = e?.data ?? e?.cause?.data ?? e?.walk?.((x: any) => x?.data)?.data;
      try { const d = decodeErrorResult({ abi: ERR_ABI, data: raw! }); reason = { error: d.errorName, args: d.args }; }
      catch { reason = { raw: raw ?? String(e?.shortMessage ?? e?.message).slice(0, 200) }; }
    }
  }
  const q = encodeURIComponent(`ethereum_tx.ethereumTxHash='${evmHash}'`);
  const cosmos: any = await (await fetch(`${REST}/cosmos/tx/v1beta1/txs?query=${q}&limit=1`)).json().catch(() => ({}));
  const cosmosHash = cosmos.tx_responses?.[0]?.txhash;
  return text({
    status: rc.status, from: tx.from, to: tx.to, block: rc.blockNumber, gasUsed: rc.gasUsed, selector: tx.input.slice(0, 10), revert: reason,
    cosmosHash, explorer: cosmosHash ? `https://explore.qore.network/tx/${cosmosHash}` : undefined,
  });
});

await server.connect(new StdioServerTransport());
