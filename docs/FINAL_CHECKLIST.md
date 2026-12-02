# BRONT — final submission checklist and judge guide (2 Dec 2026)

**One idea:** a machine must prove it is authorized before it can move money. BRONT makes that authorization enforceable with post-quantum (ML-DSA-87) signatures checked on QoreChain.

## Judge guide (5 minutes, no wallet needed)

1. Open **https://bront-orpin.vercel.app/dashboard**, the control centre: live machines, balances, payments and refusals per hour, releases, recalls and rollup settlement. The sidebar has Fleet, Services, Security, Rollup, Industries, Maker, Insurer, Proof, Verify and the Security Lab.
2. **Security Lab (/lab), test BRONT in 3 clicks:** close the *Connect QoreX* window ("Browse without a wallet") or connect QoreX, then: a healthy machine pays, hacked software is blocked, a stolen key empties a deliberately weak wallet but not BRONT's. Each answer appears under its button with a *see the proof* link.
3. **Watch a real recall, fix and recovery** (on /security and in the Lab): the flagship lifecycle, replayed from transactions recorded on 1 Dec 2026. It runs: recall (2-of-3) → payments refused `ReleaseRecalled` → sealed fix → the machine installs it itself → health proof on the new version → payments resume → sealed insurer reports.
4. **The machines, right now:** two live machines on a VPS that pay each other every 15 minutes. Each card shows why it may or may not pay, and its evidence level (software measurement, no hardware root of trust).
5. **Verify without trusting us:** open **/verify**, press *Verify* on any /proof row, or *Re-run all batches* on /rollup. Your browser checks the ML-DSA-87 signatures, registered keys, refusal reasons and rollup roots directly against QoreChain.
6. Check everything yourself: `pnpm install && pnpm build && pnpm judge` re-checks every claimed transaction against the live chain. [EVIDENCE.md](../EVIDENCE.md) lists them; [docs/AUDIT.md](AUDIT.md) has the audit and the `pqcVerify` map; [LIMITS.md](../LIMITS.md) has the honest limits.

## Test results (run 2 Dec 2026, on the deployed v6 contracts)

| Suite | Command | Result |
|---|---|---|
| Foundry (unit + scenario, mock `0x0A01`) | `cd contracts && forge test --no-match-path 'test/live/*'` | **192/192 pass** (20 suites, 0 failed, 0 skipped) |
| Relayer | `pnpm -C apps/relayer test` | 7/7 pass |
| Rollup | `pnpm -C apps/rollup test` | 3/3 pass |
| Agent | `pnpm -C apps/agent test` | 5/5 pass |
| Web (type check + build) | `pnpm -C apps/web build` | clean |
| In-browser verifier (live Diana, incl. tamper cases) | `pnpm -C packages/verify build && pnpm -C packages/verify test` | **27/27 pass** |
| Live chain judge | `pnpm judge` | **271/271 PASS** (252 claims, every feature) |

These are new runs, not historical results. The judge re-reads each recorded transaction from Diana; it does not send new ones.

## Done in this build
- [x] All must-haves and change orders on Diana, each with tx hashes (DEPLOYMENTS.md, EVIDENCE.md).
- [x] MachineWallet v6 (operator co-signed withdrawals) deployed and used by both VPS machines.
- [x] Q-Day drill: an attacker with only an account's classical ECDSA key tried 8 routes and got 0 (EVIDENCE.md, *Q-Day drill*).
- [x] QCAI Stage 1 and Stage 2 reports in `docs/audit/`, mapped in `docs/AUDIT.md` (FAQ layout); extra rounds on v5 and on the live v6 (65/100, MEDIUM, 5 findings, none exploitable, each answered).
- [x] Docs match the v6 build; the stale "QoreX can't sign EVM" line is corrected.
- [x] App restructure: a sidebar control centre (/dashboard, /fleet, /services, /security, /industries) built from live chain data; the guided tests moved to the Security Lab (/lab); the industry workspaces label what is not built.
- [x] Dashboard: guided test, recall replay, Connect QoreX, outcome labels that distinguish cancel / wallet refusal / chain refusal / BRONT revert.

## Needs Maris before 23:59 UTC
- [ ] **Real QoreX test**: open the dashboard in the QoreX app's browser (or with the extension). Connect, then press *Pay 0.001 QOR* and *Try the hack*. Screenshot the results. The local check used a stand-in wallet only.
- [ ] **Passkey payment from a real phone** at `/machine` (built and unit-tested; no device transaction yet).
- [ ] **Project page on build.qorechain.io**: replace the old "seven scenarios, three simulated robots" text (paste-ready text below). Put the line "Audit: docs/AUDIT.md" in *How it's made*, and confirm the addresses show MachineWallet v6 `0x242F1Ee6dd0dA625405B13328C53B4B704b9Df84`.
- [ ] **Register the Q-Day drill account** if the fest still runs the drill: EVM `0xCA65737F892c7616401FFA144Fb0dc18B5637402`, native `qor1efjhxluf93mpvsqllg2ylvxurz6kxaqzfuxnx6`. Give the address only, never a key. Run `node scripts/dist/qday-drill.js setup` first to renew its window.
- [ ] **Video (≤ 3 min)**: make the recall-to-recovery replay the centrepiece (docs/VIDEO_SCRIPT.md), with a tx hash on screen for every step.

## Paste-ready project description (short)

> **BRONT — Machine Trust Network.** Robots, chargers and servers run for years on software signed with keys a quantum computer could forge. BRONT makes a machine prove it is authorized before it can move money. A release is installable only after 2 of 3 roles (maker, auditor, operator) approve it with ML-DSA-87. A machine must answer a fresh on-chain challenge about the exact software it runs. Every payment passes six checks: credential, fresh attestation, approved release, not recalled, not revoked, within its spending policy. Escrow is released only by the provider's signed receipt. When a release is recalled, every affected machine stops paying at once. The maker ships a fix sealed with ML-KEM-1024 that only trusted machines can open; they install it, re-attest and resume by themselves, and the insurer gets sealed incident reports. All signatures are checked on QoreChain Diana with the pqcVerify precompile, which fails closed. It runs live: two real machines on a VPS paying each other every 15 minutes, a phone machine page, a bront-1 payments rollup with a watchtower and trust court, a cross-VM journal, and QoreX wallet connect. Every claim maps to a testnet transaction (`pnpm judge`: 271/271 PASS). Honest limits: the EVM transaction itself is classically signed, there is no hardware root of trust, one person holds the three demo role keys, and it is testnet only (LIMITS.md).

## Open limitations (summary; details in LIMITS.md)
- A revoked machine's remaining balance cannot be withdrawn (a recovery path is designed, not built).
- The EVM and rollup lanes each enforce their own daily cap.
- On the rollup, trust rules are gateway-enforced; direct inbox posts are flagged by the watchtower and slashable for supported rules, not reversed.
- One person holds the maker, auditor and operator demo keys; there is no hardware root of trust, and passkeys may sync between devices.
