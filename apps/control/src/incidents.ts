// Insurer feed (change order 10.4). The demo insurer and the auditor receive a sealed incident report for every
// recall, revocation, refused payment, fix publication and late fix acknowledgement. Each report is JSON (machine,
// release, event, tx hashes, timing), sealed with QoreSeal (ML-KEM-1024, mode "mlkem") to the insurer's and the
// auditor's PUBLIC KEM keys (deployments/diana.json kemPublicKeys — their secret keys never touch this server),
// served from the vault, and its hash posted on-chain with IncidentFeed.postIncident, signed by the operator's
// ML-DSA-87 key. One report per referenced transaction (the contract refuses duplicates).
// QoreSeal API: @qorechain/qoreseal 0.1.0 dist/envelope-*.d.ts seal() — proven in spikes/s9-qoreseal.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { keccak256, toBytes, toHex, type Hex } from "viem";
import { seal } from "@qorechain/qoreseal";
import { encodePostIncident, INCIDENT_KIND, INCIDENT_SEAL, keyHash, pubHex, sign } from "@bront/pq";
import { loadDemoKeys } from "@bront/scripts";
import { dep, domain, freshNonce, deadline, read } from "./chain.js";
import { intent } from "./relayer-client.js";
import { proofRows, type ProofRow } from "./proof.js";

const keys = loadDemoKeys();
const DATA = new URL("../../data/", import.meta.url);
const VAULT = new URL("vault/", DATA);
const STATE = new URL("incidents.json", DATA);
const PUBLIC = process.env.BRONT_PUBLIC ?? "https://bront.38-49-209-149.sslip.io";
const LATE_ACK_SECONDS = Number(process.env.LATE_ACK_SECONDS ?? 1800);
const PER_RUN = Number(process.env.INCIDENTS_PER_RUN ?? 4); // each post is a real tx: keep the gas bounded

type Kind = keyof typeof INCIDENT_KIND;
interface Posted { refTxHash: Hex; kind: Kind; machineId?: string; envelopeHash: Hex; uri: string; postTx?: string; explorerUrl?: string; at: string; error?: string }
const loadState = (): Record<string, Posted> => (existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {});

/** Which proof rows become incidents. */
function classify(r: ProofRow): Kind | null {
  if (r.kind === "ReleaseRecalled") return "RECALL";
  if (r.kind === "MachineRevokedEvent") return "REVOCATION";
  if (r.result === "reverted" && /payService/.test(r.kind)) return "REFUSED_PAYMENT";
  if (r.kind === "FixPublished") return "FIX_PUBLISHED";
  if (r.kind === "FixAcked") {
    const m = r.detail.match(/\((\d+)s after publish\)/);
    if (m && Number(m[1]) > LATE_ACK_SECONDS) return "LATE_FIX_ACK";
  }
  return null;
}

export function incidentState() {
  return Object.values(loadState()).sort((a, b) => b.at.localeCompare(a.at));
}

let running = false;
/** Post up to PER_RUN new incident reports (oldest first). Safe to call repeatedly. */
export async function processIncidents(): Promise<Posted[]> {
  if (running || !dep.contracts.IncidentFeed || !(dep as any).kemPublicKeys) return [];
  running = true;
  try {
    const state = loadState();
    const recipients = [(dep as any).kemPublicKeys.insurer, (dep as any).kemPublicKeys.auditor].map((h: string) => ({ mlkemPublicKey: toBytes(h as Hex) }));
    const rows = (await proofRows()).filter((r) => classify(r) && !state[r.evmHash]).sort((a, b) => a.block - b.block).slice(0, PER_RUN);
    const out: Posted[] = [];
    for (const r of rows) {
      const kind = classify(r)!;
      const report = {
        schema: "bront-incident-v1", insurer: "demo insurer run by the BRONT team (not a real insurer)",
        event: kind, machineId: r.machineId ?? null, detail: r.detail, reason: r.reason ?? null,
        refTx: { evmHash: r.evmHash, explorerUrl: r.explorerUrl ?? null, block: r.block, at: r.at ? new Date(r.at * 1000).toISOString() : null },
        contracts: { feed: dep.contracts.IncidentFeed, wallet: dep.contracts.MachineWallet, releases: dep.contracts.ReleaseRegistry },
        reportedAt: new Date().toISOString(),
      };
      const envelope = seal({ ...INCIDENT_SEAL, mode: "mlkem", recipients, plaintext: new TextEncoder().encode(JSON.stringify(report)) });
      const envelopeHash = keccak256(envelope);
      const name = `incident-${r.evmHash.slice(2, 14)}.qseal`;
      mkdirSync(VAULT, { recursive: true });
      writeFileSync(new URL(name, VAULT), envelope);
      const uri = `${PUBLIC}/api/control/vault/${name}`;
      const machineId = (r.machineId ?? "0x" + "0".repeat(64)) as Hex;
      const nonce = await freshNonce("IncidentFeed" as any, keyHash(keys.operator));
      const dl = await deadline();
      const msg = encodePostIncident(domain("IncidentFeed" as any), { machineId, kind: INCIDENT_KIND[kind], envelopeHash, refTxHash: r.evmHash, uri, nonce, deadline: dl });
      const res = await intent("postIncident", [machineId, INCIDENT_KIND[kind], envelopeHash, r.evmHash, uri, pubHex(keys.operator), nonce, dl, sign(keys.operator, msg)]);
      const p: Posted = { refTxHash: r.evmHash, kind, machineId: r.machineId, envelopeHash, uri, postTx: res.evmHash, explorerUrl: res.explorerUrl, at: new Date().toISOString(), error: res.status === "success" ? undefined : String(res.error?.name ?? res.error ?? res.status) };
      // a duplicate means it was already posted (e.g. after a restart): record it as done
      if (res.status === "success" || p.error === "DuplicateReport") state[r.evmHash] = p;
      out.push(p);
      writeFileSync(STATE, JSON.stringify(state, null, 2));
    }
    return out;
  } finally {
    running = false;
  }
}

/** Public list for /insurer: every report on-chain (hash, uri, kind, machine, post tx). */
export async function incidentList() {
  const n = Number(await read<bigint>("IncidentFeed" as any, "incidentCount"));
  const local = loadState();
  const out = [];
  for (let i = n - 1; i >= 0 && out.length < 200; i--) {
    const ref = await read<Hex>("IncidentFeed" as any, "refTxs", [BigInt(i)]);
    const inc = await read<any>("IncidentFeed" as any, "getIncident", [ref]);
    const kind = (Object.entries(INCIDENT_KIND).find(([, v]) => v === Number(inc.kind)) ?? ["?"])[0];
    out.push({ refTxHash: ref, kind, machineId: inc.machineId, envelopeHash: inc.envelopeHash, uri: inc.uri, postedAt: Number(inc.postedAt), postExplorerUrl: local[ref]?.explorerUrl ?? null });
  }
  return { feed: dep.contracts.IncidentFeed, insurerKeyHash: await read<Hex>("IncidentFeed" as any, "insurerKeyHash"), incidents: out };
}
