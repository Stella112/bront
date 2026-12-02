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
4. **Plan mode for every phase** (P1 contracts → P2 deploy → P3 relayer → P4 machines → P5 dashboard → P6 audits → P7 docs). The AI proposed each plan, including any change from the original design and the reason, and Maris approved it before any code was written.
5. **Change order mid-build.** After v1 worked with simulated robots, Maris issued *change order 1* (CLAUDE.md §8): no simulator, real machines on a VPS, a phone machine page, an unapproved-update demo, a classical control contract, a judge kit, docs and CI. The AI asked the four decisions it could not make alone (which VPS, where to host, when to delete the simulator, agent cadence), then:
   - redesigned the contracts (v2) so attestation and payment bind to the **manifest hash of the software actually running**;
   - redeployed;
   - deployed the agents with systemd and Caddy on a **shared** VPS without touching other projects (no ufw; one validated Caddy block);
   - deleted the simulator once the real flow worked.
6. **Tests before claims.** Every "it works" in the log is backed by a quoted test result or a tx hash. Every demo refusal is a real reverted transaction, not a UI message.

## What the AI generated

- **Solidity:** `PQAuth`, `ReleaseRegistry` (incl. recall), `FleetRegistry` (kinds, KEM binding), `Attestation`, `MachineWallet` (providers, escrow), `FixChannel`, the deploy script, and 115 Foundry tests (unit, fuzz, end-to-end, TS/Solidity encoding parity) plus live tests against Diana.
- **v3 tooling:** Bront Devices ceremony + release pipeline + sealed-fix publisher (`scripts/src/maker`), QoreSeal machine KEM identity and fix installer (`apps/agent/src/fix.ts`), `/proof` + `/maker` pages, the claims ledger (`scripts/src/evidence.ts`).
- **TypeScript:**
  - `packages/pq`: encoders, ML-DSA keys
  - `scripts/`: account, window, deploy, setup, **judge kit**
  - `apps/relayer`: intent API with a public allowlist
  - `apps/agent`: VPS machine agents
  - `apps/control`: role actions, registration queue, refusal demos
  - `apps/web`: Next.js dashboard and the phone page with in-browser ML-DSA-87
  - node:test suites
  - The v1 simulator (`apps/sim`) was built, then deleted by change order 1.
- **Ops:** `scripts/vps/deploy.sh`, systemd units, the window-renewal timer, the Caddy site block, GitHub Actions CI.
- **On-chain work**, all with generated demo keys and never a personal wallet: key registration, windows, deployment, setup, and the demo runs.
- **Documentation:** README, this file, BUILD_LOG, DEPLOYMENTS, OPEN_QUESTIONS, the video script and the cover brief.
- **Demo video (2:56), built as code** (`video/`):
  - Claude Code wrote the narration, and voiced it with edge-tts (`en-US-AndrewMultilingualNeural`).
  - It captured real QoreChain explorer pages for 22 cited transactions and the live app pages with headless Chrome.
  - It built the motion graphics as a seekable HTML stage, rendered it frame by frame, and synthesized and mixed the audio (ffmpeg).
  - Every explorer frame in the video is a real screenshot; [docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md) maps each scene to its transactions.

## What Maris did

- Defined the product, the scope and the rules (the build prompt), and chose the category and demo story.
- Approved every phase plan and every change of direction.
- Funded the generated demo account from the faucet; created the GitHub repo access, installed the QoreChain Build GitHub App, and created the fest project page.
- Issued change orders 1–4 (real machines, product features, Bront Devices + proof rule, rollup) and chose the VPS, the hosting, the agent cadence, the pre-approved cuts and moving the rollup to Future.
- Ran the QCAI audits in the QoreChain dashboard (sign-in required).
- Reviews the demo video and submits the project.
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
| A revoked phone's payment would only be refused at the relayer's simulation, not on-chain | Design review of the public relayer | Public callers may force on-chain refusals for a machine's own actions only, within a capped hourly budget. |
| The replay demo replayed a *revoked* machine's attestation (refused `MachineRevoked`, not `ChallengeUsed`) | The demo's own outcome check | Replay now targets the newest attestation of an active machine. |
| VPS deploy failed: a stale `apps/sim` (tar never deletes) broke `pnpm install --frozen-lockfile` | Deploy output | `deploy.sh` removes it. |
| The killer demo needs a real code change, since a version bump alone keeps the same manifest hash | Reasoning about `manifestHash = hash(dist/)` | A release note compiled into the agent build. |
| Self-reported claims could drift from the chain | Rule "tests before claims" | `pnpm judge` re-derives every refusal reason by `eth_call` replay at the parent block. |
| Native funding and EVM txs from the relayer's one account raced ("account sequence mismatch") | agent-1's KEM funding request failed on testnet | Control retries on a sequence mismatch. |
| **The AI wrote a recall reason describing a vulnerability that does not exist** (job payloads were already capped at 4 KB) | The AI noticed it right after starting the demo | It stopped the task, but stopping ended only the shell's output: child processes kept running and put the text's hash on-chain. A correction is published on /maker and in docs/releases/2.1.1.md; logged in BUILD_LOG. |
| Two overlapping demo runs rebuilt a release bundle between approval and sealing | Both VPS machines **refused to install** the sealed bundle (manifest ≠ approved) | The safety check worked as designed. Rule adopted: one release script at a time, and the tarball's manifest is verified before sealing. |
| The rollup (change order 11) looked buildable from other entries | Spike R1 read the live RDK params: 10,000 QOR stake + 1,000 QOR bond | Stopped and asked Maris; moved to Future, nothing claimed. |

## What is real and what is simulated

**Real:** contracts on Diana, ML-DSA-87 keys and signatures, on-chain `pqcVerify` checks, the scoped EVM window, fUSD payments, and every tx hash in DEPLOYMENTS.md.

**Real:** the two VPS machine agents and their software attestation, and the phone's in-browser ML-DSA-87 key.

**Labelled limits:**
- The phone's "firmware" is its web build hash.
- There's no hardware root of trust.
- One person (Maris) holds all three Bront Devices role key files (Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company).

See [LIMITS.md](LIMITS.md). Nothing in the current build is simulated. The v1 simulated robots are kept only as history in [docs/history](docs/history).
