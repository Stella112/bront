// Build evidence/claims.json and the generated table in EVIDENCE.md from what BRONT actually recorded:
//   - deployments/diana.json (v3 deploy, Bront Devices ceremony, releases, sealed fixes)
//   - evidence/*-demo.jsonl  (transcripts of scripts/demo/*.sh runs on testnet)
//   - evidence/refusals.json (earlier refusals, v2 contracts — still on-chain history)
// Every claim = { feature, what, evmHash, expect: success | reverted, error? }. `pnpm judge` re-checks each one
// against the live chain (receipt status; revert reason re-derived by eth_call replay at the parent block).
//   node scripts/dist/evidence.js
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { repoPath } from "./lib/chain.js";
import { loadDeployment } from "./lib/deployments.js";

export interface Claim {
  era: string; feature: string; what: string; evmHash: string; expect: "success" | "reverted" | "refused"; error?: string; source: string; explorerUrl?: string;
  lane?: "evm" | "native"; cosmosHash?: string; // native claims: checked by Cosmos tx + abstractaccount_execution_failed event
}
const claims: Claim[] = [];
const seen = new Set<string>();
const add = (c: Claim) => {
  if (!/^0x[0-9a-fA-F]{64}$/.test(c.evmHash) || seen.has(c.evmHash.toLowerCase())) return;
  seen.add(c.evmHash.toLowerCase());
  claims.push(c);
};
const ACTION_FEATURE: Record<string, string> = {
  dispute: "payment", finalize: "payment", resolveDispute: "payment", setVelocity: "policy", unfreeze: "policy", payService: "payment", confirmDelivery: "payment", reclaim: "payment", machineWithdraw: "payment", deposit: "payment",
  submitAttestation: "attestation", requestChallenge: "attestation", recallRelease: "recall", revokeMachine: "fleet",
  registerMachine: "fleet", bindKemKey: "fleet", publishFix: "fix", ackFix: "fix", proposeRelease: "release",
  approveRelease: "release", activateRelease: "release", setPolicy: "policy", withdraw: "classical-control",
};
const featureOf = (s: string) =>
  ACTION_FEATURE[s.trim().split(/\s+/).pop() ?? ""] ?? (/^deploy /i.test(s) ? "deploy"
  : /recall/i.test(s) ? "recall" : /fix|seal/i.test(s) ? "fix" : /ceremony|role|lock/i.test(s) ? "maker" : /propose|approve|activate|release/i.test(s) ? "release"
  : /revoke|register|kem/i.test(s) ? "fleet" : /attest|challenge/i.test(s) ? "attestation" : /pay|job|receipt|reclaim|escrow|deliver/i.test(s) ? "payment"
  : /classical|weak/i.test(s) ? "classical-control" : "other");

// 1) deployment record
const d = loadDeployment();
for (const t of d.txs) {
  // a few recorded steps are deliberate on-chain refusals (e.g. the cross-VM atomicity demo): expect a revert there
  const intendedRevert = /->\s*whole tx reverts/i.test(t.step);
  const named = t.step.match(/->\s*reverts\s+([A-Za-z]+)/); // e.g. trust court refusals: "... -> reverts RuleNotBroken"
  const feature = /trust court/i.test(t.step) ? "trust-court" : /via TrustJournal/i.test(t.step) ? "cross-vm" : /^v6 demo:/i.test(t.step) ? "v6-withdraw" : /^qday drill/i.test(t.step) ? "qday-drill" : featureOf(t.step);
  add({ era: feature === "trust-court" ? "v4" : "v3", feature, what: t.step, evmHash: t.hash, expect: intendedRevert || named ? "reverted" : "success", error: intendedRevert ? "JournalWriteFailed" : named?.[1], source: "deployments/diana.json" });
}

// 2) demo transcripts: walk every JSON result for objects that carry a tx hash and an outcome
function walk(o: any, label: string, source: string) {
  if (!o || typeof o !== "object") return;
  if (Array.isArray(o)) { o.forEach((x) => walk(x, label, source)); return; }
  const hash = o.evmHash ?? o.receiptTx;
  if (typeof hash === "string") {
    const reverted = o.status === "reverted" || o.receipt === "reverted" || (o.ok === false && o.error);
    const success = o.status === "success" || o.receipt === "success" || o.ok === true || (o.receiptTx && o.receiptOk);
    const what = [label, o.title ?? o.action ?? o.step ?? (o.receiptTx ? "provider receipt (confirmDelivery) releases escrow" : "")].filter(Boolean).join(" — ");
    if (reverted) add({ era: "v3", feature: featureOf(what + " " + (o.action ?? "")), what, evmHash: hash, expect: "reverted", error: o.error?.name ?? (typeof o.error === "string" ? o.error : undefined), source, explorerUrl: o.explorerUrl ?? o.receiptExplorer });
    else if (success) add({ era: "v3", feature: featureOf(what + " " + (o.action ?? "")), what, evmHash: hash, expect: "success", source, explorerUrl: o.explorerUrl ?? o.receiptExplorer });
  }
  for (const [k, v] of Object.entries(o)) if (k !== "txs" || Array.isArray(v)) walk(v, label, source);
}
const evDir = repoPath("evidence/");
for (const f of readdirSync(evDir).filter((f) => f.endsWith("-demo.jsonl")).sort()) {
  for (const line of readFileSync(new URL(f, evDir), "utf8").split("\n").filter(Boolean)) {
    const e = JSON.parse(line);
    walk(e.result, `${f.replace("-demo.jsonl", "")} demo, step ${e.step}`, `evidence/${f}`);
  }
}
{
  const jf = new URL("journal-demo.json", evDir);
  if (existsSync(jf)) {
    const j = JSON.parse(readFileSync(jf, "utf8"));
    for (const [k, v] of Object.entries(j) as [string, any][]) {
      if (!v?.evmHash) continue;
      const what = k === "forcedNativeFailure" ? "cross-VM journal: revoke + forced Native failure -> whole EVM tx reverted, machine still active"
        : k === "journaledRevocation" ? "cross-VM journal: EVM revocation + Native journal receipt in one tx" : "cross-VM journal demo: register a throwaway demo machine";
      add({ era: "v4", feature: "cross-vm", what, evmHash: v.evmHash, expect: v.receipt === "reverted" ? "reverted" : "success", error: v.receipt === "reverted" ? "JournalWriteFailed" : undefined, source: "evidence/journal-demo.json", explorerUrl: v.explorerUrl });
    }
  }
}
{
  // insurer feed (10.4): every IncidentPosted event = an operator-signed (ML-DSA-87) sealed report on IncidentFeed
  const f = new URL("insurer-incidents.json", evDir);
  if (existsSync(f)) for (const r of JSON.parse(readFileSync(f, "utf8")).incidents ?? [])
    add({ era: "v4", feature: "insurer", what: `insurer feed: ${r.detail}`, evmHash: r.evmHash, expect: "success", source: "evidence/insurer-incidents.json", explorerUrl: r.explorerUrl });
}
for (const f of readdirSync(evDir).filter((f) => /^fix-.*\.json$/.test(f))) {
  const e = JSON.parse(readFileSync(new URL(f, evDir), "utf8"));
  for (const t of e.txs ?? []) add({ era: "v3", feature: "fix", what: `sealed fix ${e.recalled.version} -> ${e.fixed.version}: ${t.step}`, evmHash: t.hash, expect: "success", source: `evidence/${f}`, explorerUrl: t.explorer });
}

// 2b) native-lane claims (spending rules): Cosmos tx hashes, no EVM receipt
for (const [file, feature] of [["spending-rules.json", "spending-rules"], ["rollup.json", "rollup"], ["phone-kem.json", "kem-registry"]] as const) {
  const f = repoPath(`evidence/${file}`);
  if (!existsSync(f)) continue;
  for (const c of JSON.parse(readFileSync(f, "utf8")).claims) {
    if (!c.cosmosHash || seen.has(c.cosmosHash)) continue;
    seen.add(c.cosmosHash);
    claims.push({ era: "v4", feature, what: c.what, evmHash: "", cosmosHash: c.cosmosHash, lane: "native", expect: c.expect, error: c.reason, source: `evidence/${file}`, explorerUrl: `https://explore.qore.network/tx/${c.cosmosHash}` });
  }
}

// 3) earlier refusals (v2 contracts)
const ref = repoPath("evidence/refusals.json");
if (existsSync(ref)) for (const r of JSON.parse(readFileSync(ref, "utf8"))) {
  add({ era: "v2", feature: "refusal", what: r.name, evmHash: r.evmHash, expect: "reverted", error: r.expectedError, source: "evidence/refusals.json", explorerUrl: r.cosmosHash ? `https://explore.qore.network/tx/${r.cosmosHash}` : undefined });
}

writeFileSync(repoPath("evidence/claims.json"), JSON.stringify(claims, null, 2) + "\n");

// 4) EVIDENCE.md generated section
const md = readFileSync(repoPath("EVIDENCE.md"), "utf8");
const START = "<!-- claims:start (generated by node scripts/dist/evidence.js; do not edit by hand) -->";
const END = "<!-- claims:end -->";
const table = [
  START,
  "",
  `### Every claimed transaction (${claims.length} rows; \`pnpm judge\` re-checks each against the live chain)`,
  "",
  "| # | era | feature | what it proves | expected | EVM tx | source |",
  "|---|---|---|---|---|---|---|",
  ...claims.map((c, i) => {
    const h = c.lane === "native" ? c.cosmosHash! : c.evmHash;
    const exp = c.expect === "success" ? "success" : c.expect === "refused" ? `native refusal: ${c.error ?? ""}` : `revert ${c.error ?? ""}`;
    return `| ${i + 1} | ${c.era} | ${c.feature} | ${c.what.replace(/\|/g, "/")} | ${exp} | ${c.explorerUrl ? `[${h.slice(0, 12)}…](${c.explorerUrl})` : `\`${h.slice(0, 12)}…\``} | ${c.source} |`;
  }),
  "",
  END,
].join("\n");
const out = md.includes(START) ? md.slice(0, md.indexOf(START)) + table + md.slice(md.indexOf(END) + END.length) : md.trimEnd() + "\n\n## Claims ledger (v3)\n\n" + table + "\n";
writeFileSync(repoPath("EVIDENCE.md"), out);
console.log(`${claims.length} claims (${claims.filter((c) => c.expect === "reverted").length} refusals) -> evidence/claims.json + EVIDENCE.md`);
