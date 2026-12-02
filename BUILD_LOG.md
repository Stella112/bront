# BRONT build log

Append-only. Each entry: what, files, commands, results, real vs simulated.

## 2026-11-30 — P0 prep: kits + docs review
- Read build.qorechain.io/kits, /rules, /prizes and docs.qorechain.io (precompiles, EVM development, window reference, PQ signing, faucet, contract auditor, MCP).
- Findings recorded in OPEN_QUESTIONS.md (Q1–Q6). Key: TS package is `@qorechain/pqc`; every EVM tx needs a registered ML-DSA key + open window; QCAI audit = dashboard AI Audit.
- Files: CLAUDE.md, OPEN_QUESTIONS.md. Nothing on-chain yet.

## 2026-11-30 — P0.1 repo skeleton
- git init (branch main); LICENSE (MIT), .gitignore, .env.example, package.json, pnpm-workspace.yaml, folders per section 4.
- Tools: Foundry installed via official foundryup → `forge Version: 1.10.1` (7c15a1d, 2026-11-26). Node v26.4.0, pnpm 10.34.6. `forge init contracts --no-commit` → forge-std v1.17.0.
- foundry.toml: solc 0.8.24, evm_version "paris" (conservative; docs don't state the fork), fs read access to ../test-vectors.

## 2026-11-30 — P0.2 Spike S1 (PASS) — real, local
- `pnpm add @qorechain/pqc@0.2.3 @qorechain/sdk@0.14.0 @qorechain/evm@0.14.0 viem` in spikes/ (viem 2.58.8).
- `node spikes/s1-mldsa.mjs` → scheme ml-dsa-87, pk 2592 B, sk 4896 B, sig 4627 B, verifyGood true, verifyTampered false, deterministic true. **S1 PASS**.

## 2026-11-30 — P0.3 SDK route for key registration + window (found, not yet run)
- No `qorechaind` needed. From installed types:
  - @qorechain/sdk: `deriveUnifiedAccount(mnemonic, i)` (HD m/44'/60'/0'/0/i, eth_secp256k1 + deterministic ML-DSA-87), `EthNativeSigner(account, { signMode: "classical" | "hybrid", rest })`, `buildRegisterPqcKeyMsg`, `signProofOfPossession`, `fetchPqcStatus`.
  - @qorechain/evm/window: `openEvmWindowMessage({ sender, blocks, maxTxs, maxValue, allowedTargets })` → `/qorechain.pqc.v1.MsgOpenEVMWindow`, `evmWindowStatus`, `classifyEvmWindowRejection`.
  - Registration is signed classical (bootstrap-exempt); window must be signed hybrid.

## 2026-11-30 — P0.4 Spike S5 (PASS) + relayer demo account — real, local
- `node spikes/s5-relayer-account.mjs` generated a 24-word demo mnemonic into .env (git-ignored, not printed).
- Relayer/deployer: qor1 `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` = 0x `0xF0484a75c2159AC693883C6d28866CEA9CD5EC50` (same 20 bytes `f0484a75…ec50`). SDK `qoreAddresses` and @qorechain/evm `toEvmAddress`/`toQorAddress` all round-trip. **S5 PASS**.

## 2026-11-30 — P0.4 Spike S8 (PASS) — real, local
- `node spikes/s8-vector.mjs` writes test-vectors/s8-encoding.json (ApproveRelease, 320-byte message, public TEST seed 0x42×32).
- `forge test --match-contract S8EncodingTest -vv` → `[PASS] test_S8_encodingMatchesTsVector() (gas: 411998)`. Solidity abi.encode == viem encodeAbiParameters byte for byte. **S8 PASS**.

## 2026-11-30 — Spikes S2 (read part), S3 ABI, S6 token — real, testnet eth_call (block 11021927)
- `curl api-testnet.qore.host/cosmos/evm/vm/v1/params` → active_static_precompiles 0x…0901, 0x…0C01, 0x…0a01, 0x…0a02.
- `eth_chainId` → 0x2648 (9800). `/qorechain/pqc/v1/evm_limits` → tx_max_gas 30000000, precompile_input_max_bytes 16384.
- `node spikes/s2-precompile-read.mjs`:
  - pqcVerify (0x…0a01) with S8 vector: good → 0x…01 (true), tampered → 0x…00 (false). Also via @qorechain/evm `pqcVerify` helper. ABI input 7,744 B → formula gas 86,952. estimateGas for a direct tx to the precompile = 315,080 (most is calldata cost for ~7.7 KB).
  - pqcKeyStatus (0x…0a02) for the unregistered relayer: 160-byte return = `(bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)` → (false, 0, 0x, false). Docs' 4-value ABI confirmed; SDK comment saying 3 values is outdated.
  - fUSD 0x97143B771D34ddb9130b807b135Ae675A5a963CA: 1,798 B code, name "Fest USD", symbol fUSD, decimals 6, totalSupply 1e15.
- Still to do with funds: S2 tx through a deployed PQProbe, S3 registration, S4 scoped window, S6 bank→ERC-20 conversion.

## 2026-11-30 — S7 (audit method) — from docs, not yet run
- QCAI audit = dashboard "AI Audit" (https://dashboard.qorechain.io/audit), docs /dashboard/contract-auditor. Paste source, Run Security Audit, report at /audits/<id>, toggle public. First audit per UTC day free. Needs Maris signed in.

## 2026-11-30 — Funded spikes (S3, S2, S4, S6) — real, Diana testnet
Maris funded the relayer from the faucet: 100 QOR + 1000 fUSD, 0.5 fETH, 0.02 fBTC (bank coins). Account #22465.
Helpers: spikes/chain.mjs (EthNativeSigner + cosmjs StargateClient 0.39.0 as broadcaster), spikes/window.mjs.
- **S3 PASS** `node spikes/s3-register.mjs`: MsgRegisterPQCKeyV2 with proof of possession, classical-signed → tx FDB4419E…FAAFE (h 11022446, code 0). REST: registered, algorithmId 1, possessionProven true. Precompile 0x0a02: same, pubkey 2592 B equals local key.
- **S2 PASS** `node spikes/window.mjs 600 10 3000000` (tx 373AFC9E…6393) → `node spikes/s2-probe-tx.mjs deploy` → PQProbe 0xd592a9d54fad6540f4103ecf11896c8755ec58bb (evm_version paris works) → `node spikes/s2-probe-tx.mjs call …`: valid sig tx success (gas 274,800; precompile call ≈110,630 gas measured inside the contract), tampered tx reverted on-chain (0x680957…cd9b). Contract-side pqcKeyStatus decode works.
- **S4 PASS** `node spikes/window.mjs 300 5 2000000 0xd592…58bb` (tx 91A446FC…F8FD, allowedTargets = [PQProbe]): contract → 0x0A01 works inside the scoped window (valid success 0xa43ef0…, tampered reverted 0x821091…). `node spikes/s4-negative.mjs`: tx to fUSD refused at broadcast ("does not list … as an allowed recipient"). Note: @qorechain/evm classifyEvmWindowRejection labels this "exhausted", though the cause is scope.
- **S6 PASS** `node spikes/s6-convert-fusd.mjs`: MsgConvertCoin (cosmos.evm.erc20.v1, proto from cosmos/evm v0.6.0 — the chain's build dep) is not in @qorechain/sdk's registry; registered a minimal encoder. First try with gas 300k failed out of gas (tx 1E5AC240…DD6C, fee spent); retry with gas 1M → tx 833BC02B…A222, gas 443,509; fUSD ERC-20 balanceOf 0 → 1,000,000,000. **Decision: use real fUSD; no BrontTestUSD.**
- S7 (audit method) is documented (dashboard AI Audit); runs in P6.
- Relayer balance after spikes: 99,451,602 uqor.
- All spike work is real on-chain; nothing simulated in Phase 0.
- **All Phase 0 spikes S1–S8 pass.** Remaining P0 exit item: push (needs Maris's GitHub repo).

## 2026-11-30 — P0 exit: pushed
- Maris asked for no Claude co-author/contributor in git. The two local, unpushed commits had a `Co-Authored-By: Claude` trailer; removed it with `git filter-branch --msg-filter` before the first push (author unchanged: Stella112). No pushed history was rewritten.
- Secret scan of full history before push: relayer mnemonic 0 hits, relayer key 0 hits; literal `grep -i private` hits are identifiers/doc text only (privateKeyToAccount, "private": true).
- `gh repo create Stella112/bront --public --source . --push` → https://github.com/Stella112/bront (main).
- QoreChain Build GitHub App: installed from build.qorechain.io "My space"; needs Maris signed in (pending).
- **Phase 0 exit criteria met** (all spikes pass and logged; first commit pushed).

## 2026-11-30 — P1 Contracts (forge test green) — real code, mocked precompile in unit tests
- Plan approved (plan mode). Files: contracts/src/{PQAuth,ReleaseRegistry,FleetRegistry,Attestation,MachineWallet}.sol, src/interfaces/IERC20.sol; tests in contracts/test/ (BrontBase utils with MockPQCVerify + MockERC20, one file per contract, EndToEnd, Typehash, EncodingParity, live/LivePrecompile); packages/pq (TS encoders + ML-DSA keys + vector generator); test-vectors/actions.json.
- foundry.toml: `via_ir = true` (stack too deep with many calldata params).
- Design changes vs build prompt §4 (smallest needed, documented in code):
  - Role keys set via `registerRoleKey(role, pubkey, popSig)` + `lockRoles()` (PoP needs the full key) instead of `setRoles(hashes)`.
  - `registerMachine` takes the full machine public key (PoP needs it); only the hash is stored.
  - Release activation is a separate `activateRelease(id)` that needs 2 distinct role approvals (`NoQuorum`); revocation needs 2-of-3 revocation signatures.
- Debug note: first run had 21 failures — test helpers called typehash getters before the target call, so `vm.expectRevert` hit the getter. Fixed by local typehash constants in BrontBase + a TypehashTest asserting they equal the contracts'.
- `forge test` → `Ran 10 test suites: 51 tests passed, 0 failed, 1 skipped (52 total)` (skip = live test without BRONT_LIVE).
- `forge test --match-contract EndToEnd -vv` → `[PASS] test_demoScenarios() (gas: 3554836)` — all 7 demo scenarios.
- `pnpm -C packages/pq exec tsc -p tsconfig.json` clean (TypeScript 7.0.2); `node packages/pq/dist/vectors.js` → 9 action vectors with real ML-DSA-87 signatures (public test seeds), verified locally; `EncodingParity` → `[PASS] test_allActionsMatchTs()`.
- LIVE: `BRONT_LIVE=1 forge test --match-path "test/live/*" -vv` → `[PASS] test_live_realMlDsaSignatureOnDiana()` — real PayService message + real ML-DSA-87 sig verified true by Diana's precompile via deployed PQProbe; tampered → false.
- Gas report saved: contracts/gas-report.txt (mock precompile; header notes real ML-DSA cost).
- Real vs simulated: contracts and signatures real; unit tests mock the precompile (labelled); live test uses the real precompile.

## 2026-11-30 — Fest page + GitHub App (done by Maris)
- QoreChain Build GitHub App installed on @Stella112 (read-only code + metadata; "All repositories").
- Project page live: https://build.qorechain.io/p/bront-machine-trust-network (category Post-Quantum dApp). Kits shown VERIFIED by the fest: QoreChain SDK, qorechain-pqc.

## 2026-11-30 — P2 Deploy to Diana — real, on-chain
- Plan approved (plan mode). New: contracts/script/Deploy.s.sol; scripts/ package `@bront/scripts` (TS: lib/chain.ts, demo-keys.ts, deployments.ts, contracts.ts, explorer.ts; keys.ts, window.ts, init-deployment.ts, setup.ts); deployments/diana.json; contracts/test/live/LiveDeployment.t.sol. foundry.toml fs read access to ../deployments.
- `node scripts/dist/keys.js` → 7 demo ML-DSA-87 keys (maker, auditor, operator, robot-1..3 simulated, attacker); seeds only in git-ignored keys/demo-keys.json; key hashes in DEPLOYMENTS.md.
- `node scripts/dist/window.js open 900 8 4000000` (unscoped, for contract creation) → Cosmos tx DADDED7E…7AF2.
- `forge script script/Deploy.s.sol --rpc-url diana --broadcast` → "ONCHAIN EXECUTION COMPLETE & SUCCESSFUL", 4 contracts in block 11025042 (addresses + hashes in DEPLOYMENTS.md).
- **Incident (secret hygiene):** a first attempt sourced .env in bash (`set -a; . ../.env`); the unquoted 24-word mnemonic was split and bash printed ONE word as "command not found" in the session output. Nothing was broadcast (window usedTxs 0), nothing written to git or sent to any service other than this session log. Risk judged low (1 of 24 words, testnet demo key); fixed by passing the variable quoted: `RELAYER_MNEMONIC="$(sed -n 's/^RELAYER_MNEMONIC=//p' ../.env)" forge script …`. Never source .env again.
- `node scripts/dist/window.js scoped 17280 200 30000000` → Cosmos tx D6BF2285…CC94, allowedTargets = 4 BRONT contracts + fUSD.
- `node scripts/dist/setup.js` → 14 txs, all success: registerRoleKey ×3 (real ML-DSA-87 PoP, ~265k gas each), lockRoles, registerMachine ×3 (maker credential + machine PoP = 2 real pqcVerify, ~573–590k gas), setPolicy ×3 (operator-signed, ~347k), fUSD approve exact 300 fUSD, deposit 100 fUSD ×3. Read-back: rolesLocked true, role/machine key hashes match, payee approved, each robot 100 fUSD, wallet holds 300 fUSD.
- Explorer: explore.qore.network shows the contracts and txs only on its **Testnet** switch and only by **Cosmos** tx hash (EVM 0x hash → "invalid byte 'x'"/"not found"). Mapped every EVM hash via REST `ethereum_tx.ethereumTxHash` search (scripts/src/lib/explorer.ts). Example registerMachine robot-1 page: success, block 11,025,146, 590,070 gas, "Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature", window tx #5.
- Tests: `BRONT_LIVE=1 forge test --match-path "test/live/*" -vv` → 3 passed (real ML-DSA verify; roles locked with registered keys; robots registered + funded). `forge test` → 51 passed, 3 skipped (live without flag). `tsc` clean (scripts, packages/pq).
- Relayer balance after P2: 98,465,842 uqor.
- Real vs simulated: contracts, keys, signatures and txs are real; robots are simulated identities (no hardware).
- **P2 exit criteria met.**

## 2026-11-30 — P3 Relayer — real, on-chain
- Plan approved (plan mode). New package apps/relayer (`@bront/relayer`, node:http, no framework): src/intents.ts (allowlist of 10 actions → one contract each; ABI-driven arg coercion + validation; simulate → send; `submitIfReverts` sends with fixed 900k gas for a real on-chain revert; custom-error decoding across all BRONT ABIs; single-sender queue; window guard, never auto-opens; jsonl log in apps/relayer/data/ (git-ignored)), src/server.ts (POST /intent, GET /health, GET /deployment; 127.0.0.1:8790; 256 KB body cap), src/cli.ts (builds ML-DSA-87-signed intents with demo keys), test/intents.test.ts. scripts/src/window.ts gains `renew [minBlocks] [minTxs]`; scripts lib now exports ABIs.
- Change vs plan: `--tamper` alters the **deadline by +1 s after signing** (instead of the releaseId) — invalidates the signature without tripping an earlier check, so the revert is exactly `InvalidPQSignature`.
- `tsc` clean (relayer, scripts, pq). `node --test dist/test/*.test.js` → 5 pass (Node 26 needs the glob, not the dir).
- `node scripts/dist/window.js renew` → `renewed: false, window still healthy` (186 txs, 16,630 blocks left).
- Live (hashes in DEPLOYMENTS.md): propose relayer-selftest 1.0.0 → success (releaseId 0); `cli.js approve 0 maker` → success (real ML-DSA verify on-chain); `cli.js approve 0 auditor --tamper` → **reverted, InvalidPQSignature**, tx 0xbcedbeb3…47e9; `--tamper --no-force` → HTTP 422 refused at simulation, nothing sent.
- Findings: (1) explorer shows reverted EVM txs as Cosmos "Status success"; the failure is the `ethereumTxFailed: execution reverted` event (verified via REST `/cosmos/tx/v1beta1/txs/{hash}`); (2) a reverted tx was charged exactly 50% of its gas limit (450,000 / 900,000) — likely cosmos/evm's minimum gas charge; keep FORCED_GAS modest.
- **P3 exit criteria met** (signed intent from CLI lands on-chain; tampered one refused on-chain with a tx hash).

## 2026-11-30 — P4 Fleet simulator: all 7 demo scenarios from one command — real txs, simulated robots
- Plan approved (plan mode). New package apps/sim (`@bront/sim`): src/bundle.ts (release bundle; robot's LOCAL ML-DSA-87 check via @bront/pq → @qorechain/pqc: role key hash = on-chain role hash, ≥2 distinct roles, every signature valid over encodeApproveRelease; bundle server SIMULATED = local folder), src/robot.ts (SIMULATED robot: install = local verify + on-chain isApproved, then a local JSON "firmware"; attest; buyCharging), src/roles.ts, src/attacker.ts (classical key + own ML-DSA key, not the maker's), src/relayer-client.ts, src/chain.ts, src/demo.ts (7 scenarios, outcome assertions, re-runnable version/amount selection, relayer auto-start, window guard ≥40 txs). test/bundle.test.ts. Root package.json: build/demo/test scripts.
- `tsc` clean; `node --test` → sim 5 pass (real ML-DSA-87, fresh keys), relayer 5 pass. `pnpm test` (root) green. `forge test` → 51 passed, 3 skipped.
- `node apps/sim/dist/src/demo.js` on Diana → **ALL 7 SCENARIOS MATCHED — 26 steps, 6 real on-chain refusals**, exit 0. Versions exactly v1.3.0 / v1.4.0 / v1.1.0 (first run). Refusals: NoQuorum(0), InvalidPQSignature, VersionRollback(1003000, 1001000), ChallengeUsed, MachineRevoked, OverDailyCap(30000000, 25000000, 50000000). Robots 1–3 verified the bundle locally (roles [0,1,2]) before install. Charging station +30 fUSD.
- Spot check via REST `/cosmos/tx/v1beta1/txs/{hash}`: #2 activate (355B8EC7…) and #7 (24D7FCB4…) → cosmos code 0 + `ethereumTxFailed: execution reverted`.
- Record: docs/demo-run-diana.json (committed copy of the run); per-step hashes in DEPLOYMENTS.md. Runtime state apps/sim/data/ is git-ignored.
- State changes (permanent, intended): v1.3.0 approved for robot-class/charging-v1; robot-3 revoked; robot-1 spent 30 fUSD today. Re-runs bump versions (v1.4/v1.5/v1.2…) and pick a robot with cap headroom.
- Relayer balance after the run: 97,691,846 uqor; window ~157 txs left.
- **P4 exit criteria met** (all 7 demo scenarios run from one command with tx hashes printed).

## 2026-11-30 — P5 Dashboard — every scenario run from the UI on Diana
- Plan approved (plan mode). apps/sim refactor: src/scenarios.ts (7 independent, state-aware scenario functions shared by CLI and UI), src/state.ts (fleet + releases + relayer from chain), src/control.ts (demo control service, node:http 127.0.0.1:8791, CORS = dashboard origin, busy-lock 409, GET /state cached 5 s with one shared in-flight read, POST /scenario/:n|all, GET /runs/latest), src/runs.ts, src/relayer-boot.ts; src/demo.ts now loops the shared scenarios. New apps/web: Next.js 16.4.6 + React 19.3.1 (pinned), App Router, one client page (fleet, releases with M/A/O approval chips, 7 scenario buttons + run-all, results with EVM receipt status + decoded error, explorer links by Cosmos hash with the Testnet/ethereumTxFailed note, SIMULATED banner). The browser never holds keys; signing stays in the control service. .claude/launch.json (bront-web). Root scripts: build, relayer, control, web.
- `next build` → compiled, TypeScript OK, static page. `tsc` clean (sim, web). `node --test` sim 5 pass.
- Fixes found while testing in the browser pane: (1) page crashed on the older P4 run file (no `source/scenarios`) → normalise; (2) GET /state took 47.9 s (≈30 sequential RPC reads + stacked polls) → parallel reads, shared cached read, no overlapping polls → 10.7 s cold / 0.11 s cached; (3) fleet table clipped → wider column; (4) header said "relayer offline" while loading → "loading chain state…".
- **Exit test:** clicked each scenario button 1–7 in the built-in browser against Diana: all 7 dashboard runs `allMatched: true` (S1 68 s; v1.4 approved by 3 roles, robots 1–2 verified/installed/attested, revoked robot-3 skipped; S2 NoQuorum(0) + InvalidPQSignature; S3 VersionRollback(1004000, 1002000); S4 ChallengeUsed; S5 MachineRevoked; S6 robot-1 paid 15 fUSD; S7 OverDailyCap(45000000, 10000000, 50000000)). Hashes in DEPLOYMENTS.md; records docs/dashboard-runs-diana.json; screenshots docs/screenshots/.
- CLI after refactor: `node apps/sim/dist/src/demo.js` → ALL 7 SCENARIOS MATCHED (24 steps, 6 refusals, exit 0; v1.5/v1.6/v1.3).
- Small change after that run (not re-run on-chain, to save window/QOR): scenario 7 now prefers the robot scenario 6 just used, so "run all" tells one story (the CLI run above used robot-2 for 6 and robot-1 for 7 — both correct, just two robots). `tsc` + unit tests green.
- P6 prep: audits/flat/BRONT-all.flat.sol (`forge flatten src/MachineWallet.sol`: IERC20, PQAuth, ReleaseRegistry, FleetRegistry, Attestation, MachineWallet in one file) for the dashboard AI Audit.
- Relayer 96.52 QOR; window 123 txs left.
- **P5 exit criteria met** (every scenario runs from the UI against testnet).

## 2026-11-30 — P7 Submission pack (in parallel with P6 audit #1, which Maris runs)
- P6 status: dashboard.qorechain.io sign-in fails from this PC — `auth.qorechain.io/login` → HTTP 403 (curl from this machine too; egress country NL, likely a VPN/WAF block). Built-in browser shows the same 403. Maris can log in on the phone and runs audit #1 there; source is in the public repo (audits/flat/BRONT-all.flat.sol, 25,635 B via raw.githubusercontent.com).
- Plan approved (plan mode). Files: README.md (problem, how it works, precise PQ vs classical statement, Mermaid architecture, demo table generated from docs/demo-run-diana.json, explorer-reading note, Built-and-live vs Future, addresses, how to run, tests/evidence, audits placeholders, kits used = only imported kits, credits incl. RedZone as prior art, MIT), AI_USAGE.md (workflow, AI vs Maris, mistakes caught), docs/VIDEO_SCRIPT.md (≤3 min shot list), docs/COVER_BRIEF.md, docs/cover/cover.html → docs/cover.png (1600×900, 369 KB, headless Edge `--screenshot`), docs/SUBMISSION.md (checklist).
- Checks: kits listed = imports found by grep (`@qorechain/pqc`, `@qorechain/sdk`, `@qorechain/evm`); every 64-hex hash and 0x address in README found in DEPLOYMENTS.md / docs/demo-run-diana.json / deployments/diana.json.

## 2026-11-30 — Change order 1: contracts v2, VPS agents live (Steps 0–2)
- Change order 1 (CLAUDE.md §8) added verbatim to CLAUDE.md. Plan approved; Maris chose VPS 38.49.209.149 (hbar-vps), dashboard on the VPS (Caddy + sslip.io HTTPS), delete apps/sim after the real flow works, 15-min agent cadence.
- **Contracts v2** (commit ad4d3cc): `ReleaseRegistry.approvedManifest`; `Attestation` signs/checks `(version, manifestHash, challenge)`; `MachineWallet.payService` carries the RUNNING `(version, manifestHash)` → `FirmwareMismatch` if it differs from the attested build; `ClassicalMachineWallet` (deliberately weak control). Fail-closed tests for a precompile answering false / reverting / empty. `forge test` → 61 passed, 3 skipped (live); encoding parity green with real ML-DSA-87 vectors.
- **Redeploy v2** (commit db34211): ReleaseRegistry 0x0a6271fC…b248, FleetRegistry 0x8F599D8F…A8e9, Attestation 0x47E993e2…09C9, MachineWallet 0xA2Fc5a07…8252, ClassicalMachineWallet 0xD85E7522…4cBD; roles registered with PoP + locked; weak wallet funded 5 fUSD; scoped window (400 txs) now includes the weak wallet. v1 record kept in deployments/diana-v1.json.
- **Relayer hardening:** public requests (Caddy sets `X-Bront-Public: 1`) may only submit `requestChallenge/submitAttestation/payService`, never forced, rate-limited per IP; local-only `approve`/`deposit` (funding) and `withdraw` (weak control). Tests 6 pass.
- **apps/agent:** one process = one machine; ML-DSA-87 seed generated ON the VPS (`agent.js init`, env file mode 600); manifestHash = keccak256 over its own dist/ files; registers via control; 15-min loop attest → pay 0.01 fUSD; `GET /status` public, demo endpoints local only.
- **apps/control:** maker/auditor/operator keys server-side; registration queue (PoP verified locally before any gas; agents auto-approved when local; phones pending + admin token from the internet); 2-of-3 release approval; revoke; demo refusals (attacker push, rollback, replay from public calldata, classical vs BRONT, agent overspend/pay-now); rate limits + one action at a time.
- **VPS deploy** (`scripts/vps/deploy.sh`, tar over ssh): pnpm install --frozen-lockfile + builds on the VPS; systemd bront-relayer, bront-control, bront-agent@agent-1/2 (Restart=always), bront-window-renew.timer (5 h); one Caddy site block appended after backup + `caddy validate` (ufw untouched: the VPS hosts other projects). All services bind 127.0.0.1. Result: `active active active active active`.
- Public: https://bront.38-49-209-149.sslip.io/agents/1/status → 200 JSON (valid TLS); POST from the internet → 403.
- **Live on Diana:** both agents (manifest 0xc5c6dcc0…2b36, v1.0.0) registered by the maker credential, funded 5 fUSD; first cycle with the build NOT yet approved → `submitAttestation` reverted **FirmwareNotApproved** (agent-1 0xaddf4746…, agent-2 0x80580afe…), `payService` reverted **AttestationStale**. Then `bront-edge-node v1.0.0` approved 2-of-3 for exactly that manifest (Cosmos 72C33CD0…, 0922534B…, F241C31B…, E500E831…) → attestation success + payment success on both agents (Cosmos 21FA40D0… agent-1, 36537A52… agent-2). Loop now unattended.

## 2026-11-30 — Step 3 phone machine page + Step 5 dashboard v2 (live on the VPS)
- apps/web: `/machine` (phone page: ML-DSA-87 key generated in the browser with @qorechain/pqc via @bront/pq, stored in localStorage, testnet only; QR + short code; registration request with proof of possession; Attest + Pay buttons sign in the browser and go through the public relayer) and `/` (dashboard v2: real machines, live agent build/approval state, pending registrations with maker approve, revoke, releases per class, classical-vs-BRONT panel, refusal buttons, admin token kept in the browser). Deps pinned: @bront/pq workspace, qrcode 1.5.4, viem 2.58.8.
- Relayer: public callers may force on-chain refusals only for a machine's own actions, within a global budget (PUBLIC_FORCED_PER_HOUR=20) — needed so a revoked phone's payment is refused ON-CHAIN. Relayer tests 7 pass.
- Deployed with `scripts/vps/deploy.sh --web`: 6 services active (relayer, control, agent-1, agent-2, renew timer, web). Public: https://bront.38-49-209-149.sslip.io/ (dashboard), /machine, /agents/1|2/status — all 200.
- Phone firmware = deployed web build: `bront-phone-web v1.0.0`, manifest 0xc70b6537…85c4 (keccak of version + Next BUILD_ID; honest label "web build, not hardware") approved 2-of-3 (Cosmos A1540174…, 008C58C3…, 1AD79ACA…, D24F7F96…).
- **End-to-end phone test** (built-in browser, mobile viewport 375×812): key generated in the browser → registration request (PoP verified server-side) → maker approval (registerMachine + operator policy + 1 fUSD) → attest web build: success → pay 0.01 fUSD: success → operator revokes (Cosmos FA550213…) → pay again: **reverted MachineRevoked on-chain**. Screenshot docs/screenshots/phone-revoked-payment-refused.jpg. Dashboard screenshot docs/screenshots/dashboard-v2-live.jpg.
- Still to do on Maris's real phone (and QoreX dApp browser) for the video.

## 2026-11-30 — Simulator removed; judge kit, docs, CI, CBOM, spending-rules spike (Steps 5–8)
- **apps/sim deleted** (change order 8.1) once the real flow worked; v1 simulated-robot records moved to docs/history (labelled). Lockfile regenerated; `deploy.sh` removes a stale `apps/sim` on the VPS (a leftover dir had broken `pnpm install --frozen-lockfile`).
- **Agents verify their own release locally:** fetch the approveRelease txs for their (class, version, manifest) from chain logs + calldata, re-encode, verify each ML-DSA-87 signature with @qorechain/pqc and the signer's role key hash; shown in /status. Release note compiled into the build so an update is a real new manifest. Not yet running on the VPS (deployed with the killer demo after the 2 h unattended window).
- **`pnpm judge`** (scripts/src/judge.ts): 21/21 PASS against the live chain — 6 contracts deployed, roles locked with published key hashes, pqcVerify live (valid 1 / tampered 0), window live + scoped to exactly 6 targets, both VPS agents registered + fresh on an approved build, and 10 refusals in evidence/refusals.json each `receipt=reverted` with the reason **re-derived by eth_call replay at the parent block** (FirmwareNotApproved, AttestationStale, MachineRevoked ×2, NoQuorum, InvalidPQSignature ×2, VersionRollback, OverDailyCap, ChallengeUsed).
- `pnpm demo` against the PUBLIC control API: all refusal demos as expected after one fix (replay picked a revoked phone's attestation → MachineRevoked; now targets the newest attestation of an active machine → ChallengeUsed).
- Docs: EVIDENCE.md, MESSAGE_FORMAT.md (typehashes computed from packages/pq; PayService vector = 416 bytes, measured), THREAT_MODEL.md, LIMITS.md. README rewritten for real machines ("Try it in 5 minutes", CI badge, CBOM table). AI_USAGE.md + VIDEO_SCRIPT.md + SUBMISSION.md refreshed. audits/flat/BRONT-all.flat.sol regenerated for v2.
- **CI** (.github/workflows/ci.yml): first run green — forge build + test; pnpm install, all TS builds incl. `next build`; relayer node tests.
- **QoreScan CBOM:** `npx @qorechain/qorescan@0.1.0 scan --network testnet --address qor17pyy… --solidity contracts/src --tls bront.38-49-209-149.sslip.io:443 --out evidence/cbom.json` → CycloneDX 1.6, 24 components (ML-DSA-87; TLS 1.3 X25519MLKEM768; classical secp256k1 + web-PKI certs flagged).
- **Spike 8.5-3 (spending rules):** documented in OPEN_QUESTIONS Q8 — rules bind linked authenticators via MsgExecuteEVM, not the relayer's root EVM key; not built.

## 2026-11-30 — Killer demo (change order 8.4) + approved update path — real, on-chain
- Maris: "Run it now" (accepting that the agents' 2 h unattended clock restarts).
- First attempt: SSH to the VPS timed out before anything shipped (VPS untouched; agents stayed on v1.0.0). Second attempt `bash scripts/demo/unapproved-update.sh 1.1.0`:
  - v1.1.0 (release note changed → real new build, manifest 0x08be69a1…49e7) deployed WITHOUT approval.
  - agent-1: submitAttestation **reverted FirmwareNotApproved** (0x348a8391…), payService **reverted FirmwareMismatch** (0x2e883b70…); agent-2: 0xe5fe0e39… / 0xa34049c0… (same errors).
  - maker + auditor approved v1.1.0 2-of-3 (Cosmos 94CCDFE8…, 610C2D93…, 4646153F…, AF018736…).
  - The script's final polling loop failed on another SSH timeout; checked via the public HTTPS status instead: both agents **resumed by themselves** at their 22:18 cycle — attest + pay success (agent-1 0x970607cc… / 0x5767e6d9…, agent-2 0x5e78512d… / 0x07c0c974…).
- Bug found: local release verification failed "Missing or invalid parameters" — Diana's RPC rejects eth_getLogs ranges > ~10k blocks (tested: 5k/10k ok, 20k/60k error). Fixed in agent + control (9,000-block chunks).
- **Reproducible builds checked:** locally built v1.1.0 dist hashed to exactly the VPS manifest 0x08be69a1…49e7. So v1.2.0 (the fix) was **approved before deploy**: manifest 0x0b272770…eec0 approved 2-of-3 (Cosmos 6D7AD195…, 84474B5A…, 9CEF67DB…, 7F93AEE7…), then deployed → both agents attested + paid on the first cycle (zero downtime); agent-2 `localReleaseVerification.ok=true` ("2-of-3 ML-DSA-87 approvals verified locally with @qorechain/pqc", maker+auditor, release 4). agent-1's first local check still errored once at start-up; it retries each cycle (to confirm).
- deploy.sh / demo script: SSH connect timeout + 4 attempts per connection.
- evidence/refusals.json +4 (FirmwareNotApproved ×2, FirmwareMismatch ×2). `pnpm judge` → **25/25 PASS** (FirmwareMismatch re-derived by replay).
- Agents restarted 22:21 UTC on v1.2.0; the 2 h unattended window now ends ≈ 00:21 UTC.

## 2026-12-01 — Step A: contracts v3 (change orders 9.1 recall, 9.2 providers + escrow, 9.3 fix channel)
- Did: ReleaseRegistry.recallRelease (2-of-3, reason/severity must match, severity 2 raises a per-class recall floor, RecalledForever); FleetRegistry kinds (Consumer/Provider + service category inside the maker credential) and bindKemKey (ML-KEM-1024 key, 1568 B, bound by the machine's ML-DSA signature); Attestation stores lastReleaseId and refuses recalled releases / versions at or below the floor; MachineWallet v3: payService(machineId, providerId, category, …) with a 6th check (recall) and two-sided provider trust (reason codes 1-6), escrow + confirmDelivery receipt + reclaim after RECEIPT_WINDOW blocks, category policies, cap counts escrow, machine-signed withdraw for provider earnings; new FixChannel (publishFix 2-of-3, ackFix, fixStats).
- packages/pq: encoders for RegisterMachine v3, SetPolicy(categories), PayService v3, RecallRelease, BindKemKey, ConfirmDelivery, Reclaim, Withdraw, PublishFix, AckFix; paymentIdOf, fixIdOf; 16 vectors with real ML-DSA-87 signatures.
- Files: contracts/src/{ReleaseRegistry,FleetRegistry,Attestation,MachineWallet,FixChannel}.sol, contracts/script/Deploy.s.sol, contracts/test/* (new Recall, Escrow, FixChannel suites), packages/pq/src/{encode,vectors}.ts, test-vectors/actions.json, contracts/gas-report.txt.
- Commands: `forge test` → 15 suites, 115 passed, 0 failed, 3 skipped (live). `BRONT_LIVE=1 forge test --match-path test/live/LivePrecompile.t.sol` → PASS (real 0x0A01 verifies the regenerated v3 PayService vector).
- Real vs simulated: unit tests use the mock pqcVerify (labelled); the live test uses the real precompile. Nothing deployed yet (Step B).
- Not done: apps (agent, control, relayer, web, scripts) still speak the v2 ABI and will not type-check until Step B ports them.

## 2026-12-01 — Step B: v3 on Diana, Bront Devices (10.2)
- Did: deployed v3 (ReleaseRegistry 0xF8b2…bD04, FleetRegistry 0x0Eb8…f81a, Attestation 0xb4eE…79A9, MachineWallet 0x7dA3…ed5D, FixChannel 0x9799…35F5, weak control 0x6eA2…F368). Bront Devices key ceremony (scripts/maker/ceremony.ts): three separate ML-DSA-87 role key files (keys/maker/*.seed, git-ignored), each registered with proof of possession, roles locked. Release pipeline (scripts/maker/release.ts): build → manifest hash → tarball → propose → maker+auditor approve → activate → docs/releases/<v>.md. Bront Node 2.0.0 approved before deploy. Relayer, control, agent, phone page ported to v3 (consumer/provider kinds, escrow, categories).
- Proof: DEPLOYMENTS.md "v3 contracts" section (all tx hashes); agents started 2.0.0 with the approved manifest 0xef48…cb3d.
- Honest: one person (Maris) holds all three Bront Devices role keys in this demo; the README says so.

## 2026-12-01 — Step C: 9.2 machine-to-machine on the VPS
- Did: agent-1 = consumer, agent-2 = COMPUTE provider. Consumer pays into escrow, POSTs a payload, provider computes SHA-256 and signs confirmDelivery(resultHash); consumer checks the hash and the on-chain receipt; reclaim after the receipt window. Phone can buy the same job (control /job forwards to the local provider).
- Proof (scripts/demo/provider.sh, evidence/provider-demo.jsonl): (a) escrow + receipt 0xc544a4bd…; (c) provider killed, reclaim Cosmos 5BBDA67B…; (b) operator revoked agent-2 (173FBDA2…), next payment reverted ProviderNotTrusted(3) (0x5d41bf04…). An organic refusal also happened at start-up: agent-1 paid before agent-2 had attested → ProviderNotTrusted.
- agent-2 re-provisioned with a new key (0x480b94…) since revocation is permanent.

## 2026-12-01 — Step D: 9.1 recall (merged with 8.4)
- Proof (scripts/demo/recall.sh, evidence/recall-demo.jsonl): maker+auditor recalled 2.0.0 (severity 2); agent-1's payment with a FRESH attestation reverted ReleaseRecalled (0x22a311fd…); agent-2's attestation of 2.0.0 reverted ReleaseRecalled (0xf76a3d42…); 2.1.0 approved 2-of-3 before deploy; both agents re-attested and resumed paying with no manual step (job receiptOk=true).

## 2026-12-01 — Step E (part 1): 9.3 sealed fix channel
- Spike S9 (spikes/s9-qoreseal.mjs): PASS. @qorechain/qoreseal 0.1.0 seals to raw ML-KEM-1024 keys (mode "mlkem"); recipients open, outsider gets NOT_A_RECIPIENT, tampering gets DECRYPTION_FAILED. A machine account (demo HD index 9) funded 1 QOR (FAF665C3…), registered its ML-DSA key (classical bootstrap, 3A3BCF52…) and an ML-KEM-1024 key with MsgRegisterKEMKey (hybrid, 550369D4…, 268,160 gas); fetchKemKey reads it back identical.
- Did: agent 2.1.0 derives its KEM key + its own native account from AGENT_MNEMONIC (generated on the VPS), asks the operator for 1 test QOR once, registers PQC + KEM keys, bindKemKey on FleetRegistry; fix watcher verifies envelope hash (on-chain), maker ML-DSA-87 signature, opens with its KEM key, checks the bundle manifest against the approved release BEFORE install, switches apps/agent/dist symlink, restarts, re-attests, ackFix. scripts/maker/publish-fix.ts seals the approved tarball to on-chain recipients + auditor and publishes 2-of-3. TS tests (apps/agent/test/fix.test.ts) 5/5: non-recipient cannot open, tampered envelope refused, non-maker signature refused, manifest mismatch refused before install.
- Proof so far: agent-2 KEM bootstrap on-chain (fund E054EB20…, PQC D7251D5E…, MsgRegisterKEMKey A2C62993…, bindKemKey 0x69625e8c…).
- Bug found + fixed: agent-1's funding failed with "account sequence mismatch" — the relayer's single account signs EVM txs (relayer) and native sends (control) concurrently. Control now retries on a sequence mismatch.

## 2026-12-01 — Step F: 10.1 proof page, /maker, judge over every claim
- Did: control builds /proof from v3 chain events (chunked, incremental, cached block times + Cosmos hashes) plus the relayer's on-chain refusals; /maker shows Bront Devices keys, products, releases, recalls, sealed fixes and advisories (recall reason text published by the maker). scripts/evidence.ts generates evidence/claims.json and the EVIDENCE.md claims table; pnpm judge re-checks every claim (receipt + revert reason by eth_call replay).
- Proof: `node scripts/dist/judge.js` → 66/67 PASS; all 52 claims pass (v3 deploy 6/6, maker 4/4, release 9/9, payment 6/6, fleet 2/2, recall 8/8, attestation 2/2, classical control 1/1, v2 refusals 14/14). The one FAIL: agent-1's KEM key not bound yet (retry on its next cycle).

## 2026-12-01 — Step E (part 2): 9.3 sealed fix loop on testnet — done, with two honest incidents
- Both VPS agents bootstrapped their KEM identity on-chain (agent-1 after a retry: its first funding hit the relayer's account-sequence race, fixed in control).
- Incident 1 (my error): I started scripts/demo/sealed-fix.sh with a recall reason that described a vulnerability that does not exist ("compute job payload size not bounded before hashing" — payloads are already capped at 4 KB). I stopped the task, but TaskStop only ended the shell's output: its child processes kept running and recalled Bront Node 2.1.0 with that text, approved 2.1.1 (whose build contains the same text) and published a sealed fix 2.1.0 -> 2.1.1. The reason's hash is on-chain, so Bront Devices published a correction next to it on /maker and in docs/releases/2.1.1.md. 2.1.1 was never deployed.
- Incident 2 (consequence, and a real safety result): my second run overlapped the first and rebuilt the 2.1.1 tarball after the first run had approved the original build but before it sealed it. Both agents downloaded the envelope, verified its on-chain hash and the maker's ML-DSA-87 signature, opened it with their ML-KEM-1024 keys — and REFUSED to install because the bundle's manifest (0x70bdcce8…) did not equal the approved one (0x3dfe10d6…). The pre-install check worked in production. Lesson: never run two release/demo scripts at once; verify the tarball's manifest before sealing (done for 2.1.2).
- Clean run: Bront Node 2.1.2 (honest note: recall drill, no known vulnerability) released 2-of-3 (release #3), tarball manifest verified locally = approved 0xcf0838fb…, sealed fix 2.1.0 -> 2.1.2 published 2-of-3 (maker 0x06485899…, auditor 0x26a13296…) to 2 recipients + auditor. On their next cycle, with no human on the VPS, both agents verified, opened, installed (symlink switch), restarted, attested 2.1.2, ackFix'd (agent-1 Cosmos 2B3776C8…, agent-2 DC589FD4…) and payments resumed (job receipt 0x547d20d9…). fixStats: 2/2 acked, recall->publish 952 s, median publish->install 792 s.
- Proof: `node scripts/dist/evidence.js` -> 112 claims; `node scripts/dist/judge.js` -> 127/127 PASS.
- Not done: the phone's "try to open" attempt needs Maris's phone (revoke it from the dashboard, then tap "Try to open the latest sealed fix").

## 2026-12-01 — Decision: bront-1 rollup moved to Future (Maris)
- Spike R1 showed Diana requires a 10,000 QOR rollup stake + 1,000 QOR submitter bond; the relayer holds ~79 QOR. Maris chose to move the rollup to Future rather than request a grant. README "Future integration", IDEAS.md and OPEN_QUESTIONS Q10 updated. No rollup code, nothing claimed.


## 2026-12-01 — P6 audit #1 (QCAI) triaged and fixed
- Report: audits/QCAI-audit-1-2026-12-01.pdf (score 72/100, 5 findings). Triage in audits/README.md: HIGH registerRoleKey access control = false positive (admin-only + PoP + one-time + lockRoles, tested); MEDIUM _popcount overflow = false positive (uint8 mask, ≤ 8); MEDIUM approveRelease front-running = not exploitable (signature binds every field + single-use nonce); INFO IERC20 = intentional minimal interface; LOW fixStats unbounded loop = REAL.
- Fix: FixChannel bounds recipientCount (1..256, InvalidRecipientCount) and acks (AllRecipientsAcked). 3 new tests; worst case 256 acks → fixStats ≈ 300k gas. `forge test`: 118 passed, 0 failed.
- On-chain: FixChannel v3.1 deployed 0x53723a248c30deC69d53f996BD167bDA02D719F9 (tx 0x0cf3780f…), scoped window reopened with it, VPS redeployed; agents rebuilt to the identical approved 2.1.2 manifest 0xcf0838fb… and resumed (attest ok, KEM bound, job receipt ok). v3.0 kept as history in /proof.
- Proof: `node scripts/dist/judge.js` → 128/128 PASS (113 claims).
- Next: Maris runs QCAI audit #2 on the regenerated audits/flat/BRONT-all.flat.sol.

## 2026-12-01 — P6 audit #2 (QCAI) — P6 done
- Report: audits/QCAI-audit-2-2026-12-01.pdf (72/100, risk HIGH → MEDIUM). All 5 findings re-checked against the source (audits/README.md): cited lines are an event declaration (HIGH), a uint32 comparison (MEDIUM), an atomic single-tx approval (MEDIUM), the already-bounded fixStats (LOW, cited line does not exist), and the intentional minimal IERC20 (INFO). No code changes.
- Both reports committed and linked from README "Security audits"; fixes referenced in commit 094568d.

## 2026-12-01 — Matching the description (Maris's decision): v4 features on Diana
- v4 contracts (deployed): MachineWallet v4 0x147c2EDF… (per-category daily cap + per-payment max, approved providers, single-use expiring operator override, passkey payments), HardwareKeyRegistry 0x88E13d44… (passkey bound by the machine's ML-DSA-87 key; OpenZeppelin 5.6.1 WebAuthn/P256 — Diana has no RIP-7212 precompile, probed), IncidentFeed 0xAc69B213… (demo insurer registered with PoP), TrustJournal 0x14BD04FE… (cross-VM journal via the allowlisted qday-receipts contract; Diana's CosmWasm code upload is closed). evm_version → cancun after probing MCOPY/PUSH0/TLOAD. 151 Foundry tests pass.
- Proof on testnet: OverPerTxMax refusal + single-use operator override (agent-1); 4 sealed incident reports posted and opened with the insurer key (outsider: NOT_A_RECIPIENT); passport /m/<id> with pqcKeyStatus (0x0A02); native spending rule on the relayer's funding key — funding via MsgExecuteEVM, natively refused over-limit and off-allowlist calls; cross-VM journal — forced Native failure reverted the whole EVM tx (machine stayed active), journaled revocation wrote Native receipt #99 with TrustJournal as sender.
- Judge: 150/150 PASS (132 claims incl. 5 native spending-rule txs).
- Waiting on Maris: rollup funding (operator qor10gtmklrulmm6l06gwt7fq4d4r0pve5a4a7ut0e 12,500 QOR; watchtower qor14wj2nevs466hck60uwwjs8agpkza5ryszw5qka 20 QOR), Vercel login, phone passkey on a real device, QCAI audit #3 on the v4 flat file.

## 2026-12-01/02 — bront-1 rollup (change order 11) live
- Maris funded the demo operator (12,500 QOR). `bront-1` created (optimistic via profile custom, qledger-v1, based sequencing, 10,000 QOR stake) + bonded (1,000 QOR). R3: deposit, PAY, CHECKIN record (no balance change), withdrawal, batch 0 anchored with ML-DSA-87, settlement receipt valid on all 6 checks (forged: not valid). R4: withdrawal #0 paid after the window (23EDE0F4…). R5: fraud proof against the real batch 1 decided locally as the chain does (real root: no fraud; one bit off: fraud) — local to keep the bond.
- Built: apps/rollup gateway (trust rules from the v4 EVM registries before posting, rejected list with reason codes, batches every 10 min, withdrawals after finality), independent watchtower (re-executes from chain data, verifies BIND/CHECKIN with keys from registration calldata, trust rules per PAY at the batch height, ML-DSA-87-signed verdicts, challengeBatch on a wrong root), agent 2.3.0 (own qledger account from its own seed, ML-DSA-87 BIND + CHECKIN, 3 rollup payments per cycle, provider withdrawal), /rollup page, rollup lane in /proof, ROLLUP.md.
- Bug found and fixed: the first JSON BIND/CHECKIN records (hex key + signature, ~15 KB) exceeded qledger-v1's 6,144-byte post limit; switched to compact binary records (4,695 / 4,743 bytes) with the public key read from the machine's registration calldata.
- Proof: batch 1 (8 entries) anchored; watchtower verdict root OK, 2 binds + 2 check-ins verified, 3/3 payments pass; the gateway rejected an unbound account's PAY (NOT_BOUND); judge 172/172 PASS (154 claims incl. 18 rollup txs). TS tests: rollup 3/3.
- Not done: rollup trust court (11.4); the provider's earnings withdrawal is paid only after its batch is final.

## 2 Dec — Dashboard on Vercel (description §7)
- **Did:** deployed `apps/web` to Vercel as a remote build: https://bront-orpin.vercel.app. `next.config.ts` rewrites `/api/*` and `/agents/*` to `BRONT_ORIGIN=https://bront.38-49-209-149.sslip.io` (the VPS stays the origin for the machines, relayer, control and rollup).
- **Secrets:** the upload was a staging copy of git-tracked files only (`apps/web`, `packages/pq`, workspace manifests and lockfile); no `.env`, `keys/` or `data/`. Vercel project root is `apps/web`. `.vercel/` is git-ignored.
- **Checked:** `/`, `/proof`, `/rollup`, `/maker`, `/insurer`, `/machine`, `/api/control/state`, `/api/control/proof`, `/agents/1|2/status`, `/api/relayer/health` all return 200 with live data. `/rollup` shows batch 2 anchored (`E39DFF6D…`).
- **Files:** README (Try it → Vercel URL), docs/DESCRIPTION_CORRECTIONS.md (§7 done), .gitignore, apps/web/.gitignore.
- Real vs simulated: nothing simulated; this is only hosting.

## 2 Dec 00:00–05:00 UTC — matching description v2 exactly (Maris: "i want it exactly"; scope: all of it; wallet: try-the-attack + add network)
- **Wallet connect + try the attack** (dashboard, `apps/web/app/wallet.tsx`): `@qorechain/evm` 0.14.0 (EIP-6963 discovery, `addQoreChainNetwork`, `switchChain`, `getEvmWalletClient`). The visitor's classical key sends a forged operator `setPolicy` for agent-1. Checked with eth_call on the live MachineWallet: `InvalidPQSignature` (0x7fd2fae9). A wallet without a PQC key / EVM window is refused at admission (`classifyEvmWindowRejection`), shown honestly with no tx hash. Role PUBLIC keys are published in `apps/web/public/public-keys.json` (each checked against its on-chain key hash).
- **Bront Node 2.4.0** through the maker pipeline (release #6: propose `0xe21779a0…`, maker `0xcad864ac…`, auditor `0x09e927ac…`, activate `0x6e0f0135…`). Deployed. The VPS build hashes to the approved manifest `0x745612b3…`; both agents attest and pay again.
- **Emulated TPM** (software, labelled): swtpm 0.7.3 + tpm2-tools 5.6 on the VPS (Ubuntu packages), one instance per agent (`bront-swtpm@`). State is under `/var/lib/swtpm/` because Ubuntu's AppArmor profile allows only that path; AppArmor was not changed. After each on-chain attestation the agent quotes PCR16 = SHA-256(0^32‖manifest), with the attestation tx hash as the nonce. `node scripts/dist/tpm-verify.js`: 12/12 PASS (signature, quote type, nonce, PCR digest, PCR = build, nonce tx = this machine's submitAttestation).
- **Rollup machine exit**: agent `POST /demo/rollup-exit` (0.5 QOR of agent-1's unused balance), posted `D94DF464…`. It is paid once the batch is final.
- **Phone in the native KEM registry**: `/machine` step 3b creates a native account in the browser, gets 1 test QOR once (control `/fund-native`, now public for maker-approved PHONE machines only, total capped), registers its PQC key (PoP) and sends `MsgRegisterKEMKey`, broadcast via the public REST API. Proven with a fresh phone machine `0xb05db3db…` opened in the built-in browser and approved by the maker: fund `66E2849F…`, PoP `73615AE7…`, MsgRegisterKEMKey `79D82E49…` (all code 0), plus bindKemKey on the EVM lane.
- **Read-only MCP server** (`apps/mcp`, `@modelcontextprotocol/sdk` 1.32.2): 6 read-only tools (fleet_overview, machine_passport, agent_status, proof_rows, rollup_status, explain_tx). Tested over a real MCP stdio client: `explain_tx` decoded a live revert `OverPerTxMax(260000, 250000)` from the chain.
- **Rollup trust court** (11.4): `RollupTrustCourt` deployed `0xA8b52D78…437C` (tx `0x4bda4a2b…`); window opened unscoped for the deploy, then re-scoped to include it. 10 Foundry tests (161 total, green). `node scripts/dist/court-demo.js`: 11/11 steps matched, with every tx in evidence/court-demo.json:
  - the real gateway submitter committed bront-1 batch 1, and a challenge of a clean payment reverted `RuleNotBroken`;
  - the deliberately bad TEST batch (labelled; a commitment only, not an x/rdk batch) was slashed `0x6c7ddea3…`;
  - a double slash reverted `AlreadySlashed`, and a moved proof reverted `InvalidProof`.
- **Vercel**: `BRONT_ORIGIN` is now a project env var, so git-triggered builds proxy correctly. An earlier git-triggered build without it had broken `/api` for a while.
- **Evidence/judge**: evidence.ts reads "-> reverts X" as an expected named revert; phone-kem.json and the rollup exit were added. `pnpm judge`: **194/194 PASS** (175 claims).
- **Docs**: README (built-and-live, future, addresses, how to run, MCP), ROLLUP.md (trust court), LIMITS.md and THREAT_MODEL.md updated for v4, DESCRIPTION_CORRECTIONS rewritten. Fixed a false README line: the live phone passkey test is **pending**, not "done on camera". audits/flat/BRONT-all.flat.sol regenerated (11 contracts incl. RollupTrustCourt, 257 KB) for QCAI audit #3.
- Real vs simulated/emulated: the TPM is EMULATED (software, labelled). The trust-court TEST batch is deliberately bad and labelled. Everything else is real testnet.

## 2026-12-02 — Limitations fixed (Maris's decision): MachineWallet v5 + relay-self
- **Contract (MachineWallet v5, deployed `0xb247445D…78f2`):** delivery receipts are held for a 120-block dispute window; the payer disputes with its own ML-DSA-87 key; the operator resolves (refund or pay); otherwise anyone `finalize`s. Velocity freeze: over the per-machine hourly payment limit (default 30, operator-settable) the payment is not made and the machine is frozen (the tx succeeds so the freeze persists; a revert could not record it); a frozen machine cannot pay or withdraw; the operator unfreezes. "Freeze after X refusals" is impossible on-chain (reverts roll back state) and is documented as such. Per-payment cap already existed (v4 `OverPerTxMax`).
- **Tests:** `forge test` 185/185 (24 new in WalletV5.t.sol; parity vectors and typehashes extended); relayer tests 7/7. Live-chain suites not re-run.
- **Off-chain:** encoders + vectors, relayer actions, `relay-self` (own PQC key + own window; Diana admits EVM txs only that way), agent 2.5.0 (auto-dispute of a wrong receipt, finalize after the window, freeze in /status) approved 2-of-3 as release 7, control endpoints, `scripts/demo/v5.sh`, `scripts/src/sign-intent.ts`.
- **On-chain proof:** full v5 demo on Diana with the real VPS machines (EVIDENCE.md § MachineWallet v5): wrong receipt held → auto-dispute → refund; honest receipt finalized; freeze, `MachineFrozen` refusal, unfreeze; operator-signed intent submitted by a second account (relay-self). `pnpm judge` 213/213 PASS (194 claims).
- **Found on the way:** the native spending rule's allowlist names the v4 wallet, so the chain refused the rule-bound key's deposit into v5; machines were funded directly (LIMITS.md). The judge expected status "released" only; updated for the v5 "receipt held" state.
- **Docs-only items:** independent auditor (role keys locked; a copy of the key would not be independent), TPM framing (passkey is the hardware path; TPM 2.0 does not sign ML-DSA), rollup tx hashes beside the gas figure.
- Real vs simulated: the wrong result is a deliberate, labelled demo flag on agent-2; everything else is live.

## 2 Dec 2026 — Dashboard in plain language
- What: rewrote the dashboard front page (apps/web/app/page.tsx, page.module.css) for non-technical visitors: one-sentence pitch, 3-step "how it works", one card per live machine with a plain checklist (approved software, recent health proof, not recalled, within today's limit) and an "Allowed to pay / Not allowed to pay" verdict, "Try it yourself" buttons with a story and the expected outcome, results shown as "Blocked by the chain because <plain reason>" with a "See the transaction" link, and a glossary. Older revoked machine records are summarised in one line. Every technical panel (relayer window, QoreX wallet panels, raw machine table with revoke, pending approvals, releases, classical vs BRONT, raw EVM receipts, admin token) is kept unchanged under "For technical judges".
- Plain reasons map only error names that exist in contracts/src/*.sol.
- Checked: pnpm -C apps/web build (no type errors); local preview against live VPS data at desktop and 375 px (no horizontal scroll); pressed "Someone installs an old version": reverted VersionRollback on Diana, tx 6F5FE3F41247B9B06272850774B47992D3C5BAA1E95406347A293169281A21FE, shown as "Blocked by the chain because you cannot go back to an older software version".
- Real vs simulated: no change; nothing simulated added.

## 2 Dec 2026 — QCAI audit #3 (MachineWallet v5)
- Committed audits/QCAI-audit-3-v5-2026-12-02.pdf (72/100, HIGH, 5 findings) and a verdict per finding in audits/README.md. All 5 checked against the code: 1 by-design (ML-DSA-87 operator signature instead of msg.sender), 2 false positives (0.8 checked math; `_call` checks the return value), 1 not exploitable (front-running a signed payment), 1 accepted (operator-signed loop bounded by calldata). No code change.
- Command: `forge test --no-match-path 'test/live/*' --match-test 'NonOperator|policyNeedsOperator|overrideSignedByNonOperator|policyLengthMismatch|resolveByNonOperator'` → 6 passed, 0 failed.

## 2 Dec 2026 — Description gaps closed: journaled recall + fix, insurer feed in the judge
- New `scripts/src/journal-recall-demo.ts`: on a demo device class no machine runs (`bront-journal-demo`), two releases approved 2-of-3, then a 2-of-3 recall and a 2-of-3 sealed-fix publication through TrustJournal. Each completing vote wrote the EVM action and a Native-lane journal entry in one tx (entries 115, 116, read back by CosmWasm smart query). Tx hashes in DEPLOYMENTS.md; evidence/journal-recall-fix.json.
- `evidence/insurer-incidents.json`: the 15 IncidentPosted events (plus the insurer registration) from IncidentFeed, read through /proof; `scripts/src/evidence.ts` now adds them as claims, and tags "via TrustJournal" steps as cross-vm.
- Control: the maker page labels the demo class ("Cross-VM journal demo class (no machine runs it)") and shows the recall reason text.
- `node scripts/dist/evidence.js` → 221 claims; `pnpm judge` → 240/240 PASS (cross-vm 4/4, insurer 15/15).
- Real vs simulated: all txs real on Diana; the demo class and its bundles are labelled demo, no machine runs them.

## 2 Dec 2026 — MachineWallet v6: a stolen machine key cannot withdraw (Maris: "Yes, build v6")
- Contract: `withdraw` now takes `operatorPubkey, operatorSig` and checks both ML-DSA-87 signatures over the same Withdraw message (machine key hash and operator role key hash; nonce used for both). Nothing else changed. Files: contracts/src/MachineWallet.sol, test/WalletV6.t.sol (7 tests), test/utils/BrontBase.sol, test/Escrow.t.sol, script/DeployV6.s.sol, apps/relayer/test/intents.test.ts.
- Tests: `forge test --no-match-path 'test/live/*'` → 192 passed, 0 failed. Relayer tests 7/7.
- Deployed v6 `0x242F1Ee6…df84` (tx `0xc5b2ef37…c7e1`), reopened the scoped window with v6 as a target, deployed to the VPS (agents restarted at 11:00 UTC), reprovisioned through the control service (spending-rule refusal → direct funding, as for v5; agent-1 5 fUSD, phone 1 fUSD, funded once). agent-1's first payment on v6: `0x73e49889…`.
- On-chain proof (`scripts/src/v6-demo.ts`, throwaway demo machine): v5 stolen-key withdraw succeeded `0xb447d4ff…`; v6 refused `InvalidPQSignature` `0xba1fb977…` and `WrongKeyHash` `0x368dd031…`; both signatures `0x107f2397…`.
- Not done: no QCAI audit of v6. Real vs simulated: all real on Diana; the demo machine is a labelled throwaway.

## 2 Dec 2026 — Fix pass + new design (landing page and simpler dashboard)
- Fix pass: all 7 dashboard demos re-run on v6, each as expected (evidence/dashboard-v6-demo.jsonl). Spending rule re-linked to v6 and rule-bound funding works again (link 2349F0D0…, approve 6A4BF360…, deposit 8B4D3D69…; evidence/spending-rules.json, DEPLOYMENTS.md, LIMITS.md). Phone page button 2 label now says it is refused with HardwareKeyRequired once a passkey is bound. Flattened v6 source for the next QCAI audit: audits/flat/MachineWallet-v6.flat.sol.
- Design (Maris asked for the faunarobotics.com layout with BRONT wording): new landing page at `/` (apps/web/app/page.tsx) and a separate, simpler dashboard at `/dashboard` (apps/web/app/dashboard/page.tsx), sharing apps/web/app/ui/ (theme CSS, nav and footer, shapes, Figtree font). Layout and style follow the reference (cream background, pill nav, bento tiles, coloured shapes); the logo, artwork and code are our own, and no Fauna text, images or code are copied. Live numbers come from /api/control/state and /proof. All technical panels stay under "For technical judges" on /dashboard.
- Checked: `pnpm -C apps/web build` (no type errors); local preview against live VPS data at desktop and 375 px (no horizontal scroll; fixed a clipped nav button and overlapping hero chips on mobile). `node scripts/dist/evidence.js` → 244 claims; `pnpm judge` → 263/263 PASS.
- Real vs simulated: nothing simulated added.

## 2 Dec 2026 — Dashboard as a guided 3-step test (Maris: "I don't know what to do")
- /dashboard now opens with "Test BRONT in 3 clicks": 1 a healthy machine pays, 2 hacked software is pushed, 3 a stolen key attacks a normal wallet and BRONT's. One button per step; the plain answer and "see the proof" links appear under the button that was pressed. Then the live machines (a phone that never checked in shows "Waiting" with a link to /machine instead of red crosses), 4 optional attacks with inline answers, the glossary, and the unchanged technical panels. Files: apps/web/app/dashboard/page.tsx, apps/web/app/ui/bront.module.css.
- Checked: web build clean; pressed step 2 in the local preview against live testnet: refused on-chain (NoQuorum, then InvalidPQSignature), shown as "BRONT blocked the hacker, as it should"; 375 px with no horizontal scroll.
- Real vs simulated: no change.

## 2 Dec 2026 — Q-Day drill (Maris: "try breaking bront and show proof")
- New scripts/src/qday-drill.ts. Setup: a drill account set up like the relayer (3 test QOR, ML-DSA-87 key registered, hybrid-signed EVM window scoped to the BRONT contracts and fUSD), a drill machine on the demo class, all 0.05 fUSD deposited for it in MachineWallet v6. Attack: only the drill account's secp256k1 key, 8 routes (EVIDENCE.md, Q-Day drill).
- Result: every route failed. A1–A3 reverted on-chain (WrongKeyHash, InvalidPQSignature, ERC20InsufficientBalance). A4 was refused by the EVM window (target not listed). A5–A8 were refused by QoreChain's pqc module: once an account registers a PQC key, native txs need the hybrid signature, and key replacement needs it too. Attacker balances: 0 QOR, 0 fUSD. Machine balance unchanged (0.05 fUSD). The attacker burned 0.253125 QOR of the drill account's gas on the reverted calls.
- `node scripts/dist/evidence.js` -> 251 claims; `pnpm judge` -> 270/270 PASS (qday-drill 7/7).
- Not done: registering the drill account with the fest's Q-Day Drill (needs Maris; the registration page is not known here). The drill account's window lasts 17,280 blocks; reopen it before any external drill (`qday-drill.js setup` renews it when low).
- Real vs simulated: all real on Diana; the drill machine is a labelled demo-class machine.

## 2 Dec 2026 — "Connect QoreX" on the dashboard (Maris: people need a connect-wallet to test, like other QoreChain dApps)
- New apps/web/app/ui/qorex.tsx: a Connect window, offered once on the first visit and from the nav button. If QoreX is not detected it shows "Install QoreX" with the official store links (docs.qorechain.io/qorex/browser-extension and /qorex/getting-started: Chrome/Brave/Edge, Firefox, Safari, iPhone, Android). If it is detected, it shows "Connect QoreX" (window.qorex.native enable/getKey). "Browse without a wallet" closes it.
- Once connected, a "Your wallet" card shows the qor1 address, test QOR balance and PQC key status read from chain, with two real actions: pay Node 2 0.001 test QOR (native lane, QoreX adds ML-DSA-87), and try to hack BRONT from the wallet (forged setPolicy on MachineWallet, refused before execution or reverted InvalidPQSignature). These reuse the logic of the existing technical wallet panel, which stays under "For technical judges".
- Checked: web build clean. Local preview: the install window shows when QoreX is absent. With a stand-in window.qorex injected in the test tab only (no code change; it declines every signature), Connect shows the card with the address's live balance (2.574 QOR) and its registered PQC key, and Pay shows "You declined in QoreX." Not checked with the real QoreX app (needs Maris's phone or extension).
- Real vs simulated: nothing simulated in the product; the stand-in was only for this local check.

## 2 Dec 2026 — Final review (Maris's "final product audit and polishing plan")
- Audits in the fest FAQ layout: dated PDFs in docs/audit/ (QCAI Stage 1, Stage 2, extra round on MachineWallet v5). docs/AUDIT.md maps every Stage 1 finding (fixed / regression test / false positive) and lists every pqcVerify call site, what it protects and which tests cover it. MachineWallet v6 is not audited yet (flattened source at audits/flat/MachineWallet-v6.flat.sol); this is stated in the README and docs/AUDIT.md.
- Docs reconciled with v6: the README address header now says v6. The stale "QoreX can't sign EVM transactions" line is corrected: QoreX signs eth_sendTransaction, and those EVM txs are classically signed. Added a passkey caveat (it can sync between devices, so it is a second factor) and an audit pointer.
- LIMITS.md "Added 2 Dec 2026": a revoked machine's balance is stuck (recovery path designed, not built; no contract change); EVM and rollup caps are separate; contract-enforced vs gateway-enforced rules; passkeys; evidence levels; the 4 QoreX outcomes.
- Web: the dashboard Try the hack result now separates 4 outcomes (cancelled by you / wallet authorization required / not accepted by QoreChain before execution / BRONT blocked it on-chain); only the last counts as BRONT's refusal. New "Watch a real recall, fix and recovery" replay (apps/web/app/ui/replay.tsx), labelled historical evidence from 1 Dec txs, with nothing re-run. Loading states replace "relayer offline" while loading. Machine cards show their evidence level. Toned-down claims on the landing page and the glossary.
- New docs/FINAL_CHECKLIST.md: judge guide, test table, needs-Maris list, paste-ready description, open limitations.
- Tests (all run today): `forge test --no-match-path 'test/live/*'` -> 192 passed, 0 failed (20 suites); relayer 7/7; rollup 3/3; agent 5/5; `pnpm -C apps/web build` clean; `pnpm judge` -> 270/270 PASS (251 claims).
- Not done: QCAI on v6, a real QoreX wallet test (the local check used an injected stand-in that declines every signature; that is not a wallet test), a passkey payment from a real phone, the project-page text, the video.
- Real vs simulated: no new on-chain txs; nothing simulated added.

## 2 Dec 2026 — QCAI on MachineWallet v6 (audit #4, run by Maris)
- Report: 65/100, risk MEDIUM, 5 findings (contract name "bront4", 16:51). Filed as docs/audit/2026-12-02-QCAI-MachineWallet-v6.pdf and audits/QCAI-audit-4-v6-2026-12-02.pdf.
- Triage against contracts/src/MachineWallet.sol: (1) missing access control, HIGH: false positive by design (ML-DSA-87 operator signature, not msg.sender; deposit is open on purpose); (2) velocity overflow: false positive (checked 0.8 arithmetic, hourly counter); (3) race condition: not exploitable (sequential EVM, single-use nonce, PaymentExists); (4) unbounded loop in setPolicy: accepted, low risk (operator-signed calldata, caller pays gas), same as audit #3; (5) ERC-20: intentional. No code change, no redeploy.
- Proof: `forge test --match-test 'NonOperator|policyNeedsOperator|overLimitPaymentFreezes|policyLengthMismatch|stolenMachineKeyAlone|operatorAloneCannot'` -> 9 passed, 0 failed. Full suite earlier today: 192/192.
- Files: docs/AUDIT.md, audits/README.md, README.md, docs/FINAL_CHECKLIST.md, the two PDFs.

## 2 Dec 2026 — In-browser independent verification (Maris: visitors verify evidence themselves, client-side)
- New package `packages/verify` (browser-safe; viem, @bront/pq, @qorechain/rdk). It never calls BRONT's servers.
  - `verifyEvmTx`: reads the tx and receipt from Diana's EVM RPC, decodes the calldata with the contract ABIs (`src/abi.ts`, generated from contracts/out by `scripts/gen-abi.py`), and rebuilds each signed message with the @bront/pq encoders (domain = chain 9800 + tx.to). It reads the expected key hash from the contract at the block before the tx (role key, machine key via FleetRegistry, payment payer/provider), checks keccak256(pubkey), and verifies ML-DSA-87 locally. For a refusal it replays the tx at the parent block and decodes the named error. 26 signed functions are covered, including both signatures on registerMachine, withdraw v6 and payServiceWithOverride.
  - `replayRollup`: reads the bront-1 inbox once from x/rdk REST, checks each batch's entries against the chain's inbox accumulator, re-executes with qledger-v1 from its own ledger copy, and compares the state and withdrawals roots. It also verifies the BIND/CHECKIN ML-DSA-87 signatures, with machine keys taken from registerMachine calldata. The inbox fetch is adapted from @qorechain/rdk 0.9.0 `fetchQledgerEntries`, which re-reads the full history for every batch. `verifyReceipt`: RDK buildSettlementReceipt + verifySettlementReceipt with a client. `verifyVerdict`: watchtower ML-DSA-87 verdict signature against a key hash pinned in source.
  - Every check is labelled crypto (computed locally), chain (read from QoreChain) or reported (BRONT server, not counted).
- Web: new `/verify?tx=`. *Verify* on every /proof row (full-width panel). *Check it yourself* links on dashboard outcomes and the recall replay, passports and /maker. A `/rollup` section to re-run all batches, verify a receipt and verify the latest 10 verdicts. A "What your browser cannot check yet" box. Files: packages/verify/*, apps/web/app/ui/verify.tsx, app/verify/page.tsx, app/proof, app/rollup, app/m/[id], app/maker, app/dashboard, app/ui/replay.tsx, apps/web/package.json + vercel.json, scripts/vps/deploy.sh.
- Tests: `pnpm -C packages/verify test` -> 19 passed, 0 failed (live Diana).
  - Real records verify: payment, 2-signature registration, provider receipt, role key, refusal OverPerTxMax, Q-Day drill WrongKeyHash, 4 rollup batches, a receipt, a verdict.
  - Tampering fails: a flipped signature byte, changed amount, version and manifest, a swapped public key, the wrong signing contract, changed state and withdrawals roots, a changed receipt root and signature, a changed verdict or root, a different watchtower key.
- Browser check (local preview against live Diana):
  - /verify verified a payment and a 2-signature registration, and a /proof refusal showed InvalidPQSignature re-derived. Chain reads went to evm-testnet.qore.host (10 requests), not /api/control.
  - /rollup re-ran 68/68 batches in the browser (roots and accumulators match, 127 check-ins with valid signatures); receipt for batch 1 valid; latest 10 verdicts verified.
  - At 375 px: no horizontal scroll on /verify, /dashboard, /rollup and /maker. Verify links: 11 on /dashboard, 68 on /maker, 20 on a passport.
- `pnpm -C apps/web build` clean. No contract changes, no new transactions. Limits in LIMITS.md ("In-browser verification").

## 2 Dec 2026 — Restructure: operational control centre + Security Lab + industry workspaces (Maris: "BRONT is the product, the Lab proves it")
- App shell (`apps/web/app/ui/shell.tsx` + `shell.module.css`): sidebar in the cream and orange brand (Operate / Ecosystem / Trust), a top bar with live chain time and relayer window, content up to 1440 px, and an overlay menu under 900 px. Old page variables are mapped onto the brand, so /proof, /maker, /rollup, /insurer, /verify and /m/[id] are wrapped without being rewritten. `apps/web/lib/live.ts`: a polling hook over `/api/control/*`.
- `/lab` (Security Lab): the former dashboard moved with `git mv`, with every test, attack, the Connect QoreX modal (also `?connect=1`), the recall replay and the admin actions unchanged.
- New `/dashboard` overview: 8 KPIs (machines trusted to pay, trusted providers, fUSD held, spent vs caps, payments and refusals in 24 h, recalls, rollup batches with the watchtower verdict). It has a payments/refusals-per-hour SVG chart from on-chain events (two-colour palette checked with the dataviz validator: all PASS; hover, legend, table view), machine cards with spend-vs-cap bars, the latest compute job, an activity feed with verify links, and release, rollup and relayer panels.
- New `/fleet`, `/services` (on-chain categories COMPUTE/CHARGING/MAPS/REPAIR with their trusted providers; categories with none say "not built yet"; the latest machine-to-machine job; escrow activity) and `/security` (recall replay, refusals by reason with verify links, recalled releases, revoked machines, Q-Day drill A1–A3 with verify links, insurer and audit links).
- New `/industries`: 6 workspaces (robotics, AI & compute, manufacturing, EV & charging, agriculture & energy, cybersecurity & insurance). Each has the problem, the BRONT functions that apply, links to what is live on testnet, and a "not built yet" list. Only own shapes; no stock images or third-party logos.
- Landing nav and footer link the control centre, Security Lab and Industries; `/machine` has a back link. README "Try it in 5 minutes" and the FINAL_CHECKLIST judge guide are updated.
- Real vs labelled: all numbers come from `/api/control/state|proof|rollup/*` (chain reads by the VPS) and show "—" when missing. The agents' own reports are marked "reported (not verified)". Physical robots, chargers, PLCs and insurers are stated as not connected.
- Checks: `pnpm -C apps/web build` clean (15 routes). Preview against live data at 1440 px: every page renders real numbers (e.g. 94 payments and 10 refusals in 24 h, 69 rollup batches, watchtower #68 roots match). Lab step 2 ran on testnet and was blocked on-chain as before. No contract, API or agent changes; no new transactions besides that Lab run.

## 2 Dec 2026 — Closing the in-browser verification limits (Maris: "do this or fix them asap")
- **Watchtower key on-chain.** `scripts/src/register-watchtower.ts` registered the verdict key in FleetRegistry (class `bront-watchtower`, maker credential + proof of possession): tx `0x63477097d4877141ed22d3fc90014bd4351a3611145fc6763bcd7cc9fde5e244`, block 11157735. `packages/verify/src/rollup.ts` reads the key from that registration's calldata, checks keccak equals the stored key hash, checks the class and that it is not revoked, and checks that the key BRONT's server reports is the same one.
- **Native-lane hybrid signatures** (`packages/verify/src/native.ts`): raw tx from CometBFT RPC, a sha256 check against the tx hash, the PQCHybridSignature extension, sign bytes rebuilt per @qorechain/sdk 0.14.0 `hybridSignBytes` (v2, else v1), and the ML-DSA-87 signature verified against the signer's x/pqc key. EVM wrapper txs are reported as classically signed.
- **Passkeys** (`packages/verify/src/passkey.ts`): every OZ 5.6 `WebAuthn.verify` condition re-run with WebCrypto P-256, using the hardware key read from MachineWallet at that block.
- **Rollup payment rules re-applied** with historical `eth_call` at each payment's height (latest 10 batches by default, all on request). Unreadable state is reported as "not checkable", never as passing. Batch 0 holds the R3 spike transfer, made before binding existed, so it is honestly reported as NOT_BOUND.
- **Older contracts:** MachineWallet v2–v5 ABIs built from git (`packages/verify/legacy/`). Calls are decoded, refusals are replayed with the reason decoded, and fUSD ERC-20 calls are labelled. Signatures on legacy calls are not re-checked (labelled).
- **Speed:** JSON-RPC batching, parallel tx search, headers and accumulators. The full re-run went from 62 s to about 43 s, with the first batch at about 11 s.
- **Web:** `/verify` accepts native (Cosmos) hashes; the /proof Verify button works for native-lane rows; "What your browser cannot check" is rewritten.
- **CI:** the passkey test runs offline; the live verifier tests run on every push (continue-on-error, because they depend on the public testnet).
- **Checks:** `pnpm judge` **271/271 PASS** (252 claims, including the watchtower key registration). `pnpm -C packages/verify test`: 27 tests (evm, native, passkey and rollup). The first run gave 26/27: batch 0's NOT_BOUND line, which is real; the test now asserts exactly that one flagged payment, and rollup is 9/9 on the rerun. `pnpm -C apps/web build` is clean. Preview: /verify verifies the native anchor 4D80E7DD… (hybrid v2) and confirms the v2 refusal AttestationStale. Deployed to the VPS (`deploy.sh --web --no-agent-restart`, all services active).
- **Real vs simulated:** all checks are against live Diana. Sealed envelopes stay opaque to non-recipients, by design.

## 2 Dec 2026 — Demo video (2:42), rendered from code
- **Voice:** `en-US-AndrewMultilingualNeural` via edge-tts (`video/tts.py`), 12 narrated scenes (`video/narration.json`), word timings drive the animation and the captions.
- **Real footage:**
  - `video/capture.mjs` screenshots QoreChain's own explorer (explore.qore.network, testnet) for 22 cited transactions, with the Events panel open. All 11 refusals show `ethereumTxFailed: execution reverted`; none of the successes do. The bront-1 anchor shows "quantum-safe · verified on-chain · ML-DSA-87".
  - It also captures the live app pages: dashboard, verify, insurer, phone page and others.
- **Honesty note, also in docs/VIDEO_SCRIPT.md:** the explorer lists a refused EVM call with Cosmos status `success` plus the `ethereumTxFailed` event. The video highlights that event, and the named reason comes from BRONT's in-browser decoder.
- **Motion graphics:** `video/stage.html`, a seekable 1920×1080 composition, rendered at 30 fps with headless Chrome (`video/render.mjs`) and encoded with x264 at CRF 18.
- **Audio:** `video/mix.py` lays the voice at each scene start over a synthesized pad that ducks under the voice, plus whooshes on cuts, loudness-normalized to -15 LUFS.
- **Order of scenes:** problem → BRONT → trust gate → Q-Day test (weak wallet drained vs BRONT refused; drill 8 routes, 0 worked) → live machines (in the first 60 s); then 2-of-3 releases and refusals, unapproved build, recall, sealed fix, two-sided trust, the bront-1 rollup (watchtower, trust court, cross-VM journal, phone passkey, insurer), judge 271/271 and in-browser verify, close.
- **Labels on screen:** Bront Devices is a demo manufacturer; the weak wallet is a deliberate control; the insurer is a demo; the VPS TPM is emulated; testnet only.
- **Output:** `video/out/bront-demo.mp4` (git-ignored, about 38 MB, 1080p30, AAC).

## 2 Dec 2026 — full project description
- Wrote docs/DESCRIPTION.md (every contract, address, feature, proof, limit) from README/EVIDENCE/FINAL_CHECKLIST; marked docs/SUBMISSION.md as superseded; README test count 161 -> 192 (matches FINAL_CHECKLIST forge run). Docs only, no code or chain changes.

## 2 Dec 2026: cover image in the web brand
- docs/cover/cover.html redrawn in the cream and orange web palette and shapes (gate mark, maker/auditor/operator, agents, phone, refused classical key); rendered to docs/cover.png (1920x1080) with video/shot-cover.mjs. Stats on it: judge 271/271, forge 192/192, 2 VPS machines.

## 2 Dec 2026, 22:10 UTC: final polish
- Checked: CI green on the last 3 pushes; no secrets or key files tracked; all README relative links resolve; all README URLs answer (except the explorer `<Cosmos hash>` placeholder); all 13 pages and the control APIs return 200 on Vercel and the VPS; both agents attested within 6 min; no console errors on /dashboard; landing page has no horizontal scroll at 375 px.
- Fixed: the shared `.btns` style (a 260 px grid meant for big buttons) stacked the nav links and filter chips vertically on /proof, /maker, /rollup, /verify, /insurer and /m/<id>. It is now a wrapping row; filter chips are pill buttons with the orange active state; intro text is left-aligned (apps/web/app/page.module.css).
- README: the contract list and the "How BRONT works" table now name MachineWallet v6 (the live wallet) instead of v4. docs/DESCRIPTION.md: rollup batch count updated to 89 (dashboard, 21:57 UTC).

- 22:20 UTC: README and docs/DESCRIPTION.md link the demo video https://youtu.be/Sm48TufDlX4 (tracking parameter dropped).
