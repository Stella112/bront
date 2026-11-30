# How AI was used to build BRONT

BRONT was built in about two days for the QoreChain Developer Fest by one person (Maris, GitHub `Stella112`) working with **Claude Code** (Anthropic) as the engineer. This file explains the workflow, what the AI produced, what Maris did, and where the AI got things wrong or caught problems. The full step-by-step evidence trail is in [BUILD_LOG.md](BUILD_LOG.md) (commands, outputs and results for every task) and [DEPLOYMENTS.md](DEPLOYMENTS.md) (every on-chain transaction).

## Workflow

1. **One written source of truth.** Maris wrote a build prompt: role, hard rules, product spec, architecture, the QoreChain facts to verify, phases, tests, definition of done and reporting format. Its rules, spec and plan sections were copied verbatim into [CLAUDE.md](CLAUDE.md), so every AI session obeys the same rules. Key rules:
   - no invented package names, ABIs or addresses;
   - verify before building;
   - scope lock;
   - anything simulated is labelled;
   - testnet only, secrets never printed;
   - tests before claims;
   - small honest commits;
   - plan before each phase.
2. **Research before code.** The AI read the fest kits, rules and prize pages and the QoreChain docs (precompiles, EVM windows, PQ signing, faucet, contract auditor). Every difference from the prompt went into [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md). Examples: the TS package is `@qorechain/pqc`, not `qorechain-pqc`; every EVM tx needs a registered ML-DSA key and an open window; the audit is a dashboard tool, not a CLI.
3. **Phase 0 spikes against the live testnet** before any product code. The AI checked each assumption with real calls and logged the outputs:
   - S1: local ML-DSA-87
   - S2: `pqcVerify` from a contract
   - S3: key registration with proof of possession
   - S4: precompile inside a scoped window
   - S5: qor1↔0x mapping
   - S6: fUSD conversion
   - S8: byte-identical TS/Solidity encoding
4. **Plan mode for every phase** (P1 contracts → P2 deploy → P3 relayer → P4 simulator → P5 dashboard → P6 audits → P7 docs). The AI proposed each plan, including any change from the original design and the reason, and Maris approved it before any code was written.
5. **Tests before claims.** Every "it works" in the log is backed by a quoted test result or a tx hash. Every demo refusal is a real reverted transaction, not a UI message.

## What the AI generated

- **Solidity:** `PQAuth`, `ReleaseRegistry`, `FleetRegistry`, `Attestation`, `MachineWallet`, the deploy script, and 51 Foundry tests (unit, fuzz, end-to-end, TS/Solidity encoding parity) plus live tests against Diana.
- **TypeScript:** `packages/pq` (encoders, ML-DSA keys), `scripts/` (account, window, deploy, setup), `apps/relayer` (intent API), `apps/sim` (simulated robots, attacker, the 7 scenarios, control service), `apps/web` (Next.js dashboard), and node:test suites.
- **On-chain work**, all with generated demo keys and never a personal wallet: key registration, windows, deployment, setup, and the demo runs.
- **Documentation:** README, this file, BUILD_LOG, DEPLOYMENTS, OPEN_QUESTIONS, the video script and the cover brief.

## What Maris did

- Defined the product, the scope and the rules (the build prompt), and chose the category and demo story.
- Approved every phase plan and every change of direction.
- Funded the generated demo account from the faucet; created the GitHub repo access, installed the QoreChain Build GitHub App, and created the fest project page.
- Ran the QCAI audits in the QoreChain dashboard (sign-in required).
- Records the demo video and submits the project.
- Asked that commits carry only Maris's identity, with no AI co-author lines. AI use is disclosed here instead.

## Where the AI was wrong, or caught a problem (and how it was found)

| Issue | How it surfaced | Fix |
|---|---|---|
| 21 of 48 tests failed at first | `forge test` | `vm.expectRevert` hit the typehash getter calls inside helpers. Added local typehash constants, plus a test that they equal the contracts'. |
| Mixed-case address literals | Compiler checksum errors | Used `address(uint160(0x0A01))`; took the checksum from the compiler. |
| **Secret hygiene slip:** loading `.env` in bash split the 24-word demo mnemonic and printed **one word** in an error | Seen in the AI's own command output | Nothing was broadcast or committed. Logged openly in BUILD_LOG. Variables are now passed quoted and `.env` is never sourced. (Testnet demo key only.) |
| Dashboard state took 48 s | Measured in the browser | Parallel reads, a shared cached read, no overlapping polls: 0.1–11 s. |
| The explorer shows reverted EVM txs as "success" | Checking a refusal on explore.qore.network | Documented. The dashboard shows the EVM receipt status and decoded error; the README explains the `ethereumTxFailed` event. |
| A forced revert is charged 50% of its gas limit | Gas used was exactly 450,000 of 900,000 | Documented; kept the forced gas limit modest. |
| `MsgConvertCoin` missing from the SDK registry, and first try out of gas | On-chain error | Encoded it from the cosmos/evm v0.6.0 proto (the chain's build dependency); retried with more gas. |
| `@qorechain/evm`'s `pqcKeyStatus` type lists 3 return values; the chain returns 4 | Raw `eth_call` decode | Decoded 4 values ourselves; logged as a kit-documentation difference. |

## What is real and what is simulated

**Real:** contracts on Diana, ML-DSA-87 keys and signatures, on-chain `pqcVerify` checks, the scoped EVM window, fUSD payments, and every tx hash in DEPLOYMENTS.md.

**Simulated:** the robots, the bundle server (a local folder) and firmware "installs". The demo keys for maker, auditor and operator are generated locally.
