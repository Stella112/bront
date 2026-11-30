// `pnpm demo` — trigger BRONT's refusal demos against the LIVE control service and print each on-chain result.
// Every refusal is a real reverted transaction on Diana (not a UI message).
// Usage: node scripts/dist/demo.js [baseUrl]
//   baseUrl defaults to the public deployment https://bront.38-49-209-149.sslip.io/api/control
//   (on the VPS itself: http://127.0.0.1:8791 — no rate limit there)
const BASE = (process.argv[2] ?? "https://bront.38-49-209-149.sslip.io/api/control").replace(/\/$/, "");
const DEMOS = ["agent-pay-now", "attacker-push", "rollback", "replay", "agent-overspend", "classical"];

let allOk = true;
for (const d of DEMOS) {
  const r = await fetch(`${BASE}/demo/${d}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  const b: any = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.log(`\n${d}: HTTP ${r.status} ${b.error ?? ""}`);
    allOk = false;
    continue;
  }
  console.log(`\n${b.name} — ${b.allMatched ? "as expected" : "UNEXPECTED"}`);
  for (const s of b.steps ?? []) {
    const res = s.note ? s.note : s.status === "success" ? "success" : `REVERTED ${s.error ?? "?"}${s.errorArgs?.length ? `(${s.errorArgs.join(", ")})` : ""}`;
    console.log(`  ${s.ok === false ? "✗" : "✓"} ${s.title}\n      → ${res}${s.explorerUrl ? `  ${s.explorerUrl} (explorer: Testnet)` : ""}`);
  }
  allOk &&= !!b.allMatched;
}
console.log(`\n${allOk ? "ALL DEMOS AS EXPECTED" : "SOME DEMOS DID NOT MATCH"}`);
process.exitCode = allOk ? 0 : 1;
