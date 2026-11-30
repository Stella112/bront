# Submission checklist (build prompt §2 + change order 1) — deadline 2 Dec 2026, 23:59 UTC

| Item | Status | Where / who |
|---|---|---|
| Public GitHub repo, MIT licence, README | ✅ | https://github.com/Stella112/bront |
| README credits only kits really in the code | ✅ | README → kits (`@qorechain/pqc`, `@qorechain/sdk`, `@qorechain/evm`); fest page shows QoreChain SDK + qorechain-pqc VERIFIED |
| Commits during the fest; QoreChain Build GitHub App installed | ✅ | Maris installed the app |
| Fest project page | ✅ | https://build.qorechain.io/p/bront-machine-trust-network |
| Cover image 16:9 ≥ 1200×675 ≤ 5 MB | ✅ ready | [docs/cover.png](cover.png) — **Maris uploads** |
| Demo video ≤ 3 min | ⏳ | Script: [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md) — **Maris records** |
| Testnet address (qor1…) + EVM contract addresses | ✅ | README "Addresses" — **add to the project page** (v2 addresses) |
| Two QCAI audit reports linked | ⏳ | Audit file (v2): [audits/flat/BRONT-all.flat.sol](../audits/flat/BRONT-all.flat.sol) — **Maris runs** (phone; PC login is blocked by 403) |
| AI_USAGE.md | ✅ | [AI_USAGE.md](../AI_USAGE.md) |
| "Built and live on testnet" vs "Future integration" | ✅ | README |
| Category: scoped window · pqcVerify · 2-stage audit · Foundry tests | ✅ ✅ ⏳ ✅ | [EVIDENCE.md](../EVIDENCE.md) |
| Change order: real VPS machines (2h+ unattended) | ⏳ running | agents restarted 30 Nov 22:21 UTC on v1.2.0 (killer demo); check after 00:21 UTC |
| Change order: phone page, revoke → on-chain refusal | ✅ | screenshot docs/screenshots/phone-revoked-payment-refused.jpg; redo live on Maris's phone for the video |
| Change order: killer demo (unapproved update) | ✅ | v1.1.0 refused (FirmwareNotApproved + FirmwareMismatch), approved 2-of-3, agents resumed by themselves; v1.2.0 approved before deploy (EVIDENCE.md) |
| Change order: classical control contract, judge kit, EVIDENCE, THREAT_MODEL, LIMITS, MESSAGE_FORMAT, CI | ✅ | `pnpm judge` 25/25 PASS · CI green |
| Change order (if time): QoreScan CBOM | ✅ | evidence/cbom.json + README summary |
| Change order (if time): native spending rules spike | ✅ spiked, not built | OPEN_QUESTIONS Q8 (rules bind linked authenticators via MsgExecuteEVM, not the relayer root key) |
