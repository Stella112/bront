# Submission checklist (build prompt §2 + change orders 1–4) — deadline 2 Dec 2026, 23:59 UTC

> **Superseded (2 Dec, late):** some rows below predate later work (passkey, insurer feed, cross-VM journal and the bront-1 rollup were all built afterwards). The current full description is [DESCRIPTION.md](DESCRIPTION.md); the live status is in [FINAL_CHECKLIST.md](FINAL_CHECKLIST.md) and the README.

| Item | Status | Where / who |
|---|---|---|
| Public GitHub repo, MIT licence, README | ✅ | https://github.com/Stella112/bront |
| README credits only kits really in the code | ✅ | README → kits (`@qorechain/pqc`, `@qorechain/sdk`, `@qorechain/evm`); fest page shows QoreChain SDK + qorechain-pqc VERIFIED |
| Commits during the fest; QoreChain Build GitHub App installed | ✅ | Maris installed the app |
| Fest project page | ✅ | https://build.qorechain.io/p/bront-machine-trust-network |
| Cover image 16:9 ≥ 1200×675 ≤ 5 MB | ✅ ready | [docs/cover.png](cover.png) — **Maris uploads** |
| Demo video ≤ 3 min | ⏳ | Script: [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md) — **Maris records** |
| Testnet address (qor1…) + EVM contract addresses | ✅ | README "Addresses" — **update the project page to the v3 addresses** |
| Two QCAI audit reports linked | ✅ | [audits/README.md](../audits/README.md): audit #1 (72/100, HIGH) → 1 real finding fixed + FixChannel v3.1 → audit #2 (72/100, MEDIUM) |
| AI_USAGE.md | ✅ | [AI_USAGE.md](../AI_USAGE.md) |
| "Built and live on testnet" vs "Future integration" | ✅ | README |
| Category: scoped window · pqcVerify · 2-stage audit · Foundry tests | ✅ ✅ ✅ ✅ | [EVIDENCE.md](../EVIDENCE.md) |
| Change order: real VPS machines (2h+ unattended) | ✅ | v3 agents running since the 2.1.2 self-install, 1 Dec ~12:56 UTC; judge checks freshness |
| Change order: phone page, revoke → on-chain refusal | ✅ | screenshot docs/screenshots/phone-revoked-payment-refused.jpg; redo live on Maris's phone for the video |
| Change order: killer demo (unapproved update) | ✅ | v1.1.0 refused (FirmwareNotApproved + FirmwareMismatch), approved 2-of-3, agents resumed by themselves; v1.2.0 approved before deploy (EVIDENCE.md) |
| Change order: classical control contract, judge kit, EVIDENCE, THREAT_MODEL, LIMITS, MESSAGE_FORMAT, CI | ✅ | `pnpm judge` 127/127 PASS (112 claimed txs) · CI green |
| Change order (if time): QoreScan CBOM | ✅ | evidence/cbom.json + README summary |
| Change order (if time): native spending rules spike | ✅ spiked, not built | OPEN_QUESTIONS Q8 (rules bind linked authenticators via MsgExecuteEVM, not the relayer root key) |
| 9.1 fleet recall | ✅ | recall.sh on testnet; `ReleaseRecalled` refusals; agents resumed on a newer approved release |
| 9.2 providers + escrow (machine-to-machine) | ✅ | provider.sh on testnet: receipt release, reclaim, `ProviderNotTrusted` |
| 9.3 sealed fix channel | ✅ (phone part ⏳) | KEM keys in the native registry; agents installed 2.1.2 by themselves + ackFix; **phone open attempt: Maris on camera** |
| 10.1 proof page + judge over every claim | ✅ | /proof, EVIDENCE.md claims ledger |
| 10.2 Bront Devices (ceremony, release pipeline, /maker, onboarding) | ✅ | /maker; README custody note |
| 10.3 passkey, 10.4 insurer, 10.5 cross-VM, Tier B | ✂ cut (pre-approved) | README Future |
| 11 bront-1 rollup | ✂ Future (Maris, 1 Dec) | OPEN_QUESTIONS Q10, IDEAS.md |

