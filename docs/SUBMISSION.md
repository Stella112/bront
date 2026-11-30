# Submission checklist (build prompt §2) — deadline 2 Dec 2026, 23:59 UTC

| Item | Status | Where / who |
|---|---|---|
| Public GitHub repo, MIT licence, README | ✅ | https://github.com/Stella112/bront · [LICENSE](../LICENSE) · [README](../README.md) |
| README credits every QoreChain kit used (only kits in code) | ✅ | README → "QoreChain kits and features used" (`@qorechain/pqc`, `@qorechain/sdk`, `@qorechain/evm`; fest page shows QoreChain SDK + qorechain-pqc **VERIFIED**) |
| Commits made during the fest; QoreChain Build GitHub App installed | ✅ | All commits 30 Nov 2026 onward; app installed by Maris |
| Fest project page | ✅ | https://build.qorechain.io/p/bront-machine-trust-network |
| Cover image 16:9, ≥ 1200×675, ≤ 5 MB | ✅ ready to upload | [docs/cover.png](cover.png) (1600×900, ~369 KB) — **Maris uploads** on the project page |
| Demo video ≤ 3 min | ⏳ | Script: [VIDEO_SCRIPT.md](VIDEO_SCRIPT.md) — **Maris records + uploads** |
| ≥ 1 testnet address (qor1…) + EVM contract addresses | ✅ | `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv`; contracts in README / [DEPLOYMENTS.md](../DEPLOYMENTS.md) — **add to project page** |
| Two QCAIA audit reports linked | ⏳ | Audit #1 running (Maris, phone — PC login blocked by 403); fixes + audit #2 next. Links go in README "Security audits" |
| AI_USAGE.md | ✅ | [AI_USAGE.md](../AI_USAGE.md) |
| README "Built and live on testnet" vs "Future integration" | ✅ | README sections |
| Category requirements: scoped EVM window · pqcVerify · two-stage QCAI audit · Foundry tests | ✅ ✅ ⏳ ✅ | window: DEPLOYMENTS.md · pqcVerify: every signed action · audits pending · `forge test` 51 pass |

**Definition of done (CLAUDE.md §6):**
1. Must-haves on testnet with hashes ✅
2. Every demo refusal is a real revert ✅
3. `forge test` green, packages type-check ✅
4. Two QCAIA reports ⏳
5. README sections ✅
6. AI_USAGE ✅
7. No secrets in git history ✅ (scanned before each push)
