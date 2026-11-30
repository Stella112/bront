# CLAUDE.md — BRONT (Machine Trust Network)

Sections 1, 3 and 6 of the BRONT build prompt (30 Nov 2026, @maris), copied verbatim. Every session must obey them.

## 1. Your role and hard rules

You are Claude Code, the sole engineer building BRONT — Machine Trust Network ("Trust is built into every machine.") for the QoreChain Developer Fest, category Post-Quantum dApp, on QoreChain Diana testnet. The owner is Maris (GitHub Stella112). You write, test, deploy and document the code. Maris approves scope changes, signs anything with real keys, and submits.

First action: create CLAUDE.md at the repo root containing sections 1, 3 and 6 of this prompt verbatim, so every later session obeys them.

### Rules you must never break

1. No invented facts. Never invent a package name, import path, function signature, ABI, precompile behaviour, contract address, RPC method, CLI flag, transaction hash or gas figure. Every external interface you use must come from a source listed in section 7, from the installed package's own code or types, or from a call you actually ran. Put the source URL or file path in a comment next to the first use.
2. Verify, then build. Section 5 lists facts marked VERIFY. Run the Phase 0 spikes before writing code that depends on them. If a spike fails or a fact cannot be confirmed, stop, record it in OPEN_QUESTIONS.md with what you tried, and ask Maris. Do not guess a workaround silently.
3. Scope lock. Build only the must-haves in section 3, in the order of section 6. Stretch items start only after every must-have passes its definition of done. Anything not listed is out of scope; propose it in IDEAS.md instead of building it.
4. Real or labelled. Anything simulated (device measurements, attestation, robots, maker servers) is labelled "simulated" in code, UI and README. Never present a mock as a live QoreChain feature. Asset Kit native modules are proposals: use deployed EVM contracts only.
5. Testnet only, secrets safe. Use Diana testnet (EVM chain id 9800). Keys live in .env (git-ignored); commit only .env.example. Never print, log or commit a private key or mnemonic. Never send transactions from Maris's personal wallet; use generated demo keys funded from the faucet.
6. Tests before claims. Never say something works until its test or on-chain call has passed, and quote the command and output. A task is done only when forge test is green and, for on-chain steps, a transaction hash is recorded in DEPLOYMENTS.md.
7. Small, honest commits. Commit after each finished task with a clear message. Commits must happen during the fest; do not rewrite history.
8. Ask before you change direction. Use plan mode before each phase; show the plan, then build. If a design in section 4 proves impossible, explain why and propose the smallest change before doing it.
9. Original work, credited. Write the code yourself. Credit every QoreChain kit and any reused pattern (for example the relayer pattern from fest project RedZone) in the README. Licence: MIT.
10. Keep a log. Append to BUILD_LOG.md after each task: what you did, files touched, commands run, results, and what is real versus simulated.

## 3. Product spec

**Problem.** Robots, vehicles and devices run for 10–20 years on software signed with classical keys that quantum computers will forge. NSA's CNSA 2.0 wants quantum-safe firmware signing exclusively by 2030. No shared, revocable record says who may update which fleet.

**Core idea: continuous machine trust.** A machine may use a paid service only if, at that moment, it has (1) an active maker credential, (2) fresh attestation answering an on-chain challenge, (3) an approved firmware version, (4) a valid spending policy and (5) no revocation. Security status decides economic access.

### Must-haves (build these, in this order)

1. Release Registry: a release (device class, version, manifest hash) becomes approved only after 2-of-3 ML-DSA-87 approvals from distinct roles (maker, auditor, operator), each checked with pqcVerify. Versions per device class only go up. One approved revocation cancels a release.
2. Fleet Registry: machines register with a maker credential (an ML-DSA signature by the maker over the machine id and key). Machines can be revoked.
3. Attestation: the contract issues a challenge nonce with an expiry; the machine answers with an ML-DSA signature over the challenge and its firmware version. A replayed or expired answer fails.
4. Trust Gate and Machine Wallet: payService runs the five checks, then pays an approved payee within a daily cap. Over-cap spend is refused.
5. Relayer: a Node service that submits signed intents through a scoped window, because QoreX cannot sign EVM transactions yet.
6. Fleet simulator and verifier client: three simulated robots that verify release bundles locally with qorechain-pqc and act through the relayer. Labelled simulated.
7. Dashboard: a web page showing fleet state and buttons for each demo scenario, with transaction links.

### Stretch (only after all must-haves are done)

- Sealed Fix Channel: patch sealed with QoreSeal to the fleet's keys; CRA report time stamped on-chain
- Recovery authority when the maker is unavailable; maker key rotation
- Bug bounty escrow released when the fix ships
- QoreScan CBOM attached to a release; read-only MCP fleet analyst

### Out of scope

Real hardware attestation or TPM integration, real OEM servers, CRA filing to authorities, a custom rollup, C2PA export, mainnet, SVM or cross-VM, any token launch.

### Demo script (video, 3 minutes or less)

| # | Scenario | Expected on-chain result |
|---|----------|--------------------------|
| 1 | Maker, auditor and operator approve v1.3 (2-of-3) | Release approved; robots install it |
| 2 | Attacker with only the maker's classical EVM key pushes v1.4 | Reverts: no ML-DSA quorum |
| 3 | Push old v1.1 | Reverts: version rollback |
| 4 | Robot replays an old attestation | Reverts: stale or used challenge |
| 5 | Revoked robot requests charging | Reverts: revoked |
| 6 | Healthy robot buys charging | Payment succeeds |
| 7 | Robot exceeds its daily cap | Reverts: over cap |

## 6. Build plan, tests, definition of done, reporting

Work through the phases in order. Enter plan mode at the start of each phase, show the plan, then build. A phase is done only when its exit criteria are met and logged.

| Phase | Work | Exit criteria |
|-------|------|---------------|
| P0 Setup + spikes | Repo skeleton, licence, CLAUDE.md, .env.example, spikes S1–S8 | All spikes pass and are logged; first commit pushed |
| P1 Contracts | PQAuth, ReleaseRegistry, FleetRegistry, Attestation, MachineWallet | forge test green, including all tests below; gas report saved |
| P2 Deploy | Deploy.s.sol to chain 9800; register demo keys | Addresses and tx hashes in DEPLOYMENTS.md; contracts visible in the explorer |
| P3 Relayer | Intent API, simulation, scoped window, renewal script | A signed intent from the CLI lands on-chain; a tampered one is refused on-chain |
| P4 Simulator | 3 robots + attacker script | All 7 demo scenarios run from one command, with tx hashes printed |
| P5 Dashboard | Fleet, releases, scenario buttons, explorer links | Every scenario runs from the UI against testnet |
| P6 QCAIA ×2 | First audit, fix findings, second audit | Both reports committed under audits/; fixes referenced in commits |
| P7 Submission pack | README, AI_USAGE.md, video script, cover image brief | Section 2 checklist fully ticked |

If time runs short, stop adding and finish P6 and P7 with whatever must-haves work. A smaller working build beats a broken bigger one.

### Required Foundry tests

- PQAuth: valid signature passes; tampered message, wrong key hash, reused nonce and expired deadline each revert with a named error. Use a mock of 0x0A01 via vm.etch for unit tests, and one fork or live test against the real precompile.
- ReleaseRegistry: 2 distinct roles approve; same role twice fails; 1 approval is not enough; version rollback fails; revoked release cannot be re-approved.
- FleetRegistry: machine without maker signature fails; revoked machine stays revoked.
- Attestation: replayed challenge fails; expired challenge fails; unapproved firmware fails.
- MachineWallet: each of the five checks fails alone with its own error; daily cap holds across many payments; unapproved payee fails; cap resets next day.
- End to end: the seven demo scenarios from section 3 as one scenario test.

### Definition of done

1. All must-haves work on testnet, each with a tx hash in DEPLOYMENTS.md.
2. Every demo refusal is a real on-chain revert with a tx hash, not a UI message.
3. forge test green; off-chain packages build with no type errors.
4. Two QCAIA reports committed.
5. README has: problem, how it works, architecture diagram, kits used and credited, how to run, contract addresses, "Built and live on testnet" vs "Future integration".
6. AI_USAGE.md describes how Claude Code was used.
7. No secrets in git history (git log -p | grep -i private shows nothing).

### Reporting format

After each task, append to BUILD_LOG.md and reply to Maris in this shape:

```
Done: <what changed, files>
Proof: <test output summary / tx hash / screenshot path>
Not done or risky: <honest list>
Next: <next task from the plan>
Needs Maris: <decision or action, or "nothing">
```

## 8. Change order 1 (30 Nov): real machines on a VPS, no simulator, upgrades

Pasted by Maris into the running session; copied verbatim. It overrides anything earlier that conflicts.

### 8.1 Remove the simulator
- Phase P4 "Simulator" is cancelled. Delete apps/sim if it exists. No simulated robots anywhere in code, UI, README or video.
- Replace it with two real machines: a machine agent running on a VPS, and a machine page running on Maris's phone.

### 8.2 New P4: machine agent on the VPS (apps/agent)
- A Node/TS service. One process = one machine, with its own ML-DSA-87 key in a git-ignored .env on the VPS. Present it as an edge compute node, not a robot.
- Real software attestation: the agent hashes its own built artifact (dist/ bundle) at start-up. That hash is its manifestHash; its version comes from package.json. It attests to exactly what it is running.
- Loop: request challenge → sign attestation → every N minutes (.env, default 10) pay a registered service provider for a service through MachineWallet.payService, inside its daily cap. Log every tx hash to agent.log and expose GET /status (machine id, version, last attestation, spend today, last 20 tx hashes).
- Run 2 agents on the VPS. Keep amounts tiny so faucet limits are never hit.
- scripts/vps/deploy.sh: rsync, pnpm install --frozen-lockfile, build, install systemd units with Restart=always. Also run the relayer on the VPS and a systemd timer that renews the EVM window every 5 hours.
- Firewall: only the relayer API and /status are public. No key ever leaves the VPS.

Exit criteria: both agents have run unattended for 2+ hours with attestations and payments on the explorer; tx hashes in DEPLOYMENTS.md.

### 8.3 New P4b: phone machine page (apps/web/machine)
- Opens on a phone (normal browser and QoreX dApp browser). Generates an ML-DSA key in the browser (testnet only, stored locally), shows a QR the maker approves from the dashboard to register it, then answers challenges and pays for a service with one tap.
- Used live in the video: the operator revokes the phone mid-demo, and the next payment is refused on-chain.

### 8.4 Killer demo: unapproved update
Deploy agent version vN+1 to the VPS without approval. Its next attestation reverts (firmware not approved) and payments stop. Approve vN+1 with 2-of-3 signatures; the agent resumes by itself. Script it as scripts/demo/unapproved-update.sh and show it in the video.

### 8.5 Upgrades (from reviewing other fest entries)
1. Fail closed. If the 0x0A01 precompile returns empty data or is inactive, revert. Add a test.
2. Classical control contract. Deploy ClassicalMachineWallet that trusts msg.sender only. Show a stolen classical key draining it while BRONT's wallet refuses the same attack. Both on testnet, side by side on the dashboard, with tx hashes. Label it clearly as a deliberately weak control.
3. Native spending rules: VERIFY. Spike whether x/abstractaccount spending rules (used by another entry via @qorechain/sdk 0.14) can cap the relayer's own gas account. If yes, add them as a second layer under the contract caps.
4. Hybrid ML-DSA-87 Cosmos transactions via @qorechain/sdk for key registration and window renewal, so BRONT uses the chain's native PQ transactions, not only pqcVerify.
5. QoreScan CBOM: run npx @qorechain/qorescan scan --network testnet --out cbom.json (VERIFY the command), commit cbom.json and summarise it in the README.
6. Judge kit: npm run judge checks every claim against the live chain (contracts deployed, keys registered, the latest agent attestation is fresh, each refusal tx reverted for the stated reason) and prints PASS/FAIL. Add EVIDENCE.md mapping each category requirement to a tx hash or file.
7. "Try it in 5 minutes" at the top of the README: open the live dashboard (Vercel), watch the VPS machines live, open the phone page, trigger a refusal.
8. Docs: THREAT_MODEL.md, LIMITS.md (honest limits: classical EVM lane, testnet-only precompiles, no real hardware root of trust), MESSAGE_FORMAT.md (exact signed byte layout).
9. CI: GitHub Actions running forge test and the TS tests on every push; badge in README.
10. Reference: official workshop apps at https://github.com/qorechain/build-before-qday (credit anything adapted).

RedZone (Post-Quantum dApp) is a crash-test arena for AI robots. Keep BRONT clearly different: fleet trust, firmware approval and machine payments. Credit only its relayer pattern.

### 8.6 Order of work from now
P4 VPS agent → P4b phone page → 8.4 demo → P5 dashboard → 8.5 items 1, 2, 6, 7, 8, 9 → P6 QCAIA ×2 → 8.5 items 3, 4, 5 if time → P7 submission pack. Report after each step in the section 6 format. Section 9 below changes this order; follow 9.8.

## 9. Change order 2 (30 Nov): product features

Paste this section into Claude Code. It adds features to the product itself. It overrides earlier sections where they conflict. Add it to CLAUDE.md. Every feature below must follow the section 1 rules: ML-DSA signatures checked on-chain via PQAuth, named errors, a Foundry test per invariant, tx hashes in DEPLOYMENTS.md, and a row in EVIDENCE.md.

Tier A (9.1–9.3) is required. Tier B (9.4–9.6) only after Tier A works on testnet and P6 (QCAIA ×2) and P7 (submission pack) are safe. Ask Maris before starting Tier B.

### 9.1 Fleet recall (Tier A)
What it is. The maker, auditor and operator can recall a software release. Every machine running it stops paying at once, even if its last health check was fresh, until it proves it runs a newer approved release.

Contract changes (ReleaseRegistry, MachineWallet, Attestation):
- recallRelease(releaseId, reasonHash, severity, role, pubkey, nonce, deadline, sig): needs 2 distinct roles out of maker/auditor/operator, same pattern as approveRelease. Sets recalled[releaseId] = true and recalledAt[releaseId] = block.timestamp; emits ReleaseRecalled(releaseId, reasonHash, severity). severity is 1 (advisory), 2 (stop payments). Only severity 2 blocks payments.
- Attestation stores lastReleaseId[machineId]. Attesting to a recalled release reverts ReleaseRecalled().
- MachineWallet.payService adds a sixth check at pay time: !recalled[lastReleaseId[machineId]], else revert ReleaseRecalled(). A fresh attestation does not save a recalled release.
- A recalled release can never be approved again (RecalledForever()). Machines recover only by attesting a strictly newer approved release.

Dashboard: a red recall banner with the release, reason, time, and the list of affected machines; each affected machine shows "Stopped by recall" until it re-attests.

Demo (merge with 8.4): both VPS agents run vN and pay normally → recall vN (2 signatures) → the next payment from each agent reverts ReleaseRecalled (tx hashes) → approve vN+1 → deploy it to the VPS → agents re-attest and payments resume on their own. Script: scripts/demo/recall.sh.

Tests: one role cannot recall; same role twice cannot recall; payment with a fresh attestation on a recalled release reverts; severity 1 does not block; a recalled release cannot be re-approved; attesting a newer approved release restores payments; attesting an older one does not.

Exit: the full demo runs on testnet from the script, with every step's tx hash logged.

### 9.2 Two-sided trust: providers must be trusted machines too (Tier A)
What it is. A machine can only pay a service provider that is itself a registered, healthy machine on an approved, non-recalled release. The provider signs a delivery receipt, and the money is held until it does. This makes BRONT trust between machines, not just a check on the payer.

Contract changes:
- FleetRegistry: each machine has a kind: Consumer or Provider, and providers have a serviceCategory (CHARGING, COMPUTE, MAPS, REPAIR; stored as bytes32).
- payService(machineId, providerId, category, amount, nonce, deadline, pubkey, sig) now also requires: provider is kind == Provider, active, not revoked, freshly attested, on an approved non-recalled release, and its serviceCategory == category. Otherwise revert ProviderNotTrusted(reason).
- Escrow: the payment moves from the machine's balance into escrow with paymentId = keccak256(machineId, providerId, nonce). The provider calls confirmDelivery(paymentId, unitsDelivered, resultHash, nonce, deadline, providerPubkey, sig) to release it. If there's no receipt within RECEIPT_WINDOW blocks (set in .env, short for the demo), the paying machine can call reclaim(paymentId, sig). A payment is released or reclaimed exactly once.

Real machine-to-machine on the VPS: VPS agent 2 becomes a COMPUTE provider. Agent 1 pays agent 2 for a small real job: agent 2 computes the SHA-256 of a payload agent 1 sends over HTTP, returns the result, and signs the receipt with resultHash = that hash. Agent 1 checks the result before treating the job as done. Your phone acts as a second consumer that can also buy the same job.

Demo: (a) agent 1 pays agent 2 and the receipt releases escrow; (b) the operator revokes agent 2, and agent 1's next payment reverts ProviderNotTrusted; (c) agent 2 stops replying (kill the process), and agent 1 reclaims after the window.

Tests: each provider failure reason reverts on its own; wrong category reverts; receipt from the wrong key reverts; double release or double reclaim reverts; reclaim before the window reverts; the daily cap counts escrowed amounts.

### 9.3 Sealed fix channel (Tier A)
What it is. When a release is recalled, the maker ships the fix as an encrypted bundle that only active, unrevoked machines of that device class can open (ML-KEM-1024 via QoreSeal). The bundle and delivery time are recorded on-chain as evidence of when the fix reached the fleet.

Keys: each machine generates an ML-KEM-1024 key, registers it with MsgRegisterKEMKey, and binds it to its ML-DSA identity: FleetRegistry.bindKemKey(machineId, kemKeyHash, sig), signed by the machine's ML-DSA key. The phone machine does this in the browser.

New contract FixChannel:
- publishFix(releaseId, fixedReleaseId, envelopeHash, recipientsHash, vaultUri, role, pubkey, nonce, deadline, sig) needs 2-of-3 roles, the same as approvals. It records publishedAt and requires recalled[releaseId] and isApproved(fixedReleaseId).
- ackFix(machineId, fixId, installedManifestHash, nonce, deadline, pubkey, sig): the machine confirms it opened and installed the fix. This stores ackedAt.
- fixStats(fixId): number of recipients, number acked, time from recall to publish, and median time from publish to ack.

Off-chain:
- scripts/fix/publish.ts builds the real vN+1 agent bundle (tarball). It reads the recipient list from chain: active, unrevoked, matching class, with a bound KEM key. It seals the bundle with QoreSeal to those machines plus the auditor, signs the envelope hash with the maker's ML-DSA key, uploads the ciphertext to the vault on the VPS, then calls publishFix.
- The VPS agent watches for FixPublished, downloads the envelope, checks the envelope signature, opens it with its own KEM key, checks that the bundle hash equals the approved vN+1 manifest hash, and installs it. Installing means unpacking to a new folder, switching a symlink and restarting via systemd. The agent then re-attests on vN+1 and calls ackFix.
- A revoked machine (revoke the phone first) is not in the recipient list, and the dashboard shows its open attempt failing on the client.

Compliance angle (README wording, VERIFY before using): the EU Cyber Resilience Act's reporting duties for actively exploited vulnerabilities; BRONT records recall time, fix publish time and per-machine install time. Do not claim BRONT makes anyone compliant. Say it produces timestamped evidence.

Demo: recall vN (9.1) → publish the sealed fix → both VPS agents open it, install, re-attest and resume paying with no human on the VPS → the phone (revoked) cannot open it → the dashboard shows fixStats.

Tests: publishFix needs 2 roles, a recalled release and an approved fixed release; an ack from an unregistered machine reverts; an ack with the wrong manifest hash reverts; double ack reverts. TS tests: a non-recipient key fails to open; a tampered envelope fails the signature check; a bundle-hash mismatch is refused before install.

Exit: the full recall → fix → auto-install → resume loop runs on the VPS unattended, with tx hashes.

### 9.4 Spending categories and operator override (Tier B)
- The policy becomes per category: setPolicy(machineId, categories[], dailyCaps[], perTxMax[], operatorSig). payService checks the category's daily cap and per-transaction max.
- Override: for one payment above a cap, the operator signs Override(machineId, paymentHash, expiresAt). payServiceWithOverride checks it (single use, expiring). This lets an emergency repair go through without raising caps.
- Tests: each category is capped separately; per-tx max holds; override works once only; an expired override reverts; an override signed by a non-operator reverts.

### 9.5 Machine trust passport page (Tier B)
- A public page /m/<machineId> (plus a QR code) shows: the maker credential, device class, current release with its approvals, last attestation time, recall status, revocation status, provider category, KEM key bound (yes/no), today's spend per category, and the last 20 tx hashes with explorer links.
- It reads only from chain plus the agent's /status endpoint. There's no login, so judges can open it from the README.

### 9.6 Machine names with the Handles kit (Tier B, VERIFY)
- Spike first: does @qorechain/handles register and resolve handles on testnet? Another entry flagged this as uncertain.
- If yes, register @bront-node-1, @bront-node-2 and @bront-phone, and show the handles everywhere a machine id appears. Credit the kit.
- If no, log it in OPEN_QUESTIONS.md and skip it. Never fake it.

### 9.7 Updated demo video outline (3 minutes)
1. 0:00 Problem: machines can pay, but nobody can trust them.
2. 0:20 Fleet live on testnet: two VPS machines paying each other for compute.
3. 0:45 Classical control drained vs BRONT refusing.
4. 1:05 Unapproved update refused.
5. 1:20 Recall → payments stop.
6. 1:40 Sealed fix → machines install and resume by themselves; the revoked phone can't open it.
7. 2:15 Provider revoked → payment refused; escrow reclaim.
8. 2:35 Passport page and npm run judge all PASS.
9. 2:50 Close.

Every refusal shown must have a tx hash on screen.

### 9.8 Order of work from now
P4 VPS agents → P4b phone page → 9.2 (providers + escrow; agent 2 as compute provider) → 9.1 recall (with the 8.4 demo) → 9.3 sealed fix channel → P5 dashboard → 8.5 items 1, 2, 6, 7, 8, 9 → P6 QCAIA ×2 → P7 submission pack → ask Maris → Tier B (9.5, 9.4, 9.6) → 8.5 items 3, 4, 5.

If time is short, keep 9.1 and 9.2 and cut 9.3 last, but only with Maris's approval. Never skip P6 or P7.

## 10. Change order 3 (30 Nov): a real maker, hardware keys, insurer feed, cross-VM journal, public proof

Paste this into Claude Code. It overrides earlier sections where they conflict. Add it to CLAUDE.md. Maris's goal: every claim BRONT makes is backed by a live testnet transaction anyone can click. Nothing is "done" without a tx hash.

### 10.1 Proof rule (applies to everything)
- Every feature, refusal and demo step must produce at least one testnet tx hash, logged to DEPLOYMENTS.md and EVIDENCE.md with: what it proves, the expected result (success, or revert with a named reason), and the explorer link.
- Public proof page /proof on the dashboard, built automatically from chain events and the agents' /status. It shows, newest first: approvals, attestations, payments, receipts, reclaims, refusals (decoded revert reason), recalls, fixes, acknowledgements, insurer reports and cross-VM journal entries. Every row has an explorer link and filters by machine, feature and result.
- npm run judge re-checks every row of EVIDENCE.md against the live chain and prints PASS/FAIL.
- The video shows the tx hash on screen for every step.

### 10.2 Bront Devices: our own demo manufacturer
- Create a demo maker brand, Bront Devices, run by Maris. Always label it in the README, UI and video as "a demo manufacturer run by the BRONT team, not a third-party company". No real company names or logos.
- Key ceremony (scripts/maker/ceremony.ts): generate separate ML-DSA-87 keys for maker, auditor and operator; register each on testnet with proof of possession; record the registration tx hashes. Keys are held as separate files. The README says who holds each (Maris, a second person if available, and an offline key) or states honestly if one person holds all three for the demo.
- Products: (1) the Bront Node (the VPS agent, packaged as a versioned tarball with a hash), (2) the Bront Phone Node (the phone machine page).
- Release pipeline (scripts/maker/release.ts): build → hash → proposeRelease → collect 2 approvals → publish release notes. Every new agent version goes through this pipeline; no manual installs.
- Maker page /maker: public keys and their registration txs, products, every release with approvals (tx links), recalls, sealed fixes, and security advisories (one per recall, linking the recall and fix txs).
- Open onboarding: any visitor (a judge) can open the phone page, generate a machine key, and request registration. The maker approves from /maker and the machine credential tx appears on /proof. Rate-limit and cap this; test tokens only.

### 10.3 Hardware-backed second key (passkey) on the phone
- The phone machine creates a WebAuthn passkey (P-256, kept in the phone's secure hardware). FleetRegistry.bindHardwareKey(machineId, p256PubX, p256PubY, mldsaSig) binds it to the machine's ML-DSA identity.
- Phone payments need both: the ML-DSA signature (post-quantum) and the passkey signature (hardware-bound) over the same payment digest. Tell the WebAuthn challenge to be the digest.
- On-chain verification, VERIFY first: check whether QoreChain's EVM has the P-256 precompile (RIP-7212, address 0x100). If yes, use it. If no, use an audited Solidity P-256 verifier library (pin version, credit it) and record the gas cost.
- Parse WebAuthn authenticatorData and clientDataJSON correctly (challenge match, user presence flag). Test vectors from a real device recorded in test/fixtures.
- Demo and proof: a payment with only the ML-DSA signature reverts HardwareKeyRequired; with both, it succeeds. Tx hashes for both.
- VPS nodes have no secure hardware. Optional: a software TPM emulator (swtpm) labelled "emulated, not hardware". Never call it a real TPM.
- Tests: a wrong passkey signature, a wrong challenge and a missing user-presence flag each revert; a hardware key cannot be rebound without the machine's ML-DSA signature.

### 10.4 Insurer feed
- Add an Insurer role (demo insurer, labelled) with its own ML-DSA and ML-KEM-1024 keys, registered and bound.
- New contract IncidentFeed: on every recall, revocation, refused payment class (recorded by the relayer as it submits), fix publication and late fix acknowledgement, the dashboard backend builds an incident report (JSON: machine, release, event, tx hashes, timing). It seals it with QoreSeal to the insurer and auditor, signs it with the operator's ML-DSA key, and calls postIncident(machineId, kind, envelopeHash, refTxHash, sig).
- Insurer view /insurer: opens reports in the browser with the insurer key and shows a per-machine risk summary: recalls hit, time to fix, refused payments, revocations.
- Proof: each incident has an on-chain postIncident tx; an outsider key fails to open the envelope (shown on screen).
- Tests: only the operator can post; a duplicate report for the same refTxHash reverts; the envelope hash must match the stored hash.

### 10.5 Cross-VM trust journal
- VERIFY first: the Cross-VM bridge precompile address and ABI on testnet. Use the official docs and workshop repo; other fest entries (VestCross, QoreVest, CargoDeed) use it, so read their READMEs for reference and credit any pattern used.
- Deploy a small Native-lane (CosmWasm) journal contract that stores append-only entries: {kind, machineId, releaseId, evmTxRef, timestamp}.
- ReleaseRegistry.recallRelease, FixChannel.publishFix and FleetRegistry.revokeMachine also write a journal entry through the Cross-VM precompile in the same transaction. If the Native write fails, the whole EVM call reverts (atomic).
- Why: the trust record lives on both lanes, including the native lane where every transaction is already hybrid post-quantum signed.
- Proof: for each recall, fix and revocation, show the EVM tx and the matching Native journal entry (query it on /proof).
- Exit: a recall on testnet produces both records; a forced Native failure reverts the EVM side (test).
- If the precompile is not usable on testnet, log it in OPEN_QUESTIONS.md, skip it, and tell Maris. Never fake it.

### 10.6 Not in this build (say so honestly in the README)
Mainnet (the precompiles are not live there), bridges (not available), and real third-party manufacturers. A payments rollup is possible on testnet but out of scope for this deadline unless Maris assigns it as a separate track.

### 10.7 Order of work (replaces 9.8 from this point)
P4 VPS agents → P4b phone page → 10.2 maker ceremony and release pipeline (use it for every release from now on) → 9.2 providers and escrow → 9.1 recall → 9.3 sealed fix → 10.1 proof page and judge script → 10.3 passkey → 10.4 insurer feed → P5 dashboard polish → 8.5 items 1, 2, 6, 7, 8, 9 → P6 QCAIA ×2 → P7 submission pack → ask Maris → 10.5 cross-VM → Tier B from section 9.

If time is short, cut in this order, with Maris's approval: 10.5, Tier B, 10.4, 10.3. Never cut 10.1, 10.2, P6 or P7. Section 11 adds the rollup and replaces this order; follow 11.9.

## 11. Change order 4 (30 Nov): BRONT machine payments rollup, bront-1

Paste this into Claude Code. It overrides earlier sections where they conflict. Add it to CLAUDE.md. Maris is building this rollup. All section 1 rules and the 10.1 proof rule apply: every claim needs a testnet tx.

### 11.1 Why
Each on-chain ML-DSA check costs about 85–90k gas, which is too expensive for machines that check in and pay constantly. bront-1 is a rollup on QoreChain for high-volume machine payments and health check-ins. Batches are anchored to QoreChain under an ML-DSA-87 signature. A watchtower re-executes every batch and challenges wrong results, and providers withdraw earnings to QoreChain. Approvals, recalls, fixes and revocations stay on the EVM contracts; the rollup reads them.

### 11.2 Facts and spikes (VERIFY before code)
Known from other fest entries (Sealed Scouts, SkyProof, PharmaWatch, Vigil, Wicketgate), to confirm yourself:
- @qorechain/rdk (0.9.0 seen in other repos) on QoreChain's x/rdk module: rollup creation, batches, anchors, settlement receipts, fraud proofs, withdrawals, ledger replay; qledger-v1 execution model.
- Batches via MsgSubmitBatch with the creator's ML-DSA-87 anchor signature; withdrawals via MsgExecuteWithdrawal; verifySettlementReceipt checks a receipt against live chain state.
- Reference flow: the Workshop 4 rollup example in https://github.com/qorechain/build-before-qday (PharmaWatch credits it). Read it first; credit anything adapted.

| # | Spike | Pass condition |
|---|---|---|
| R1 | Install @qorechain/rdk, run the Workshop 4 example end to end on testnet | Rollup created, one batch anchored; tx hashes logged |
| R2 | Create rollup bront-1 (optimistic, qledger-v1) | Creation tx; params recorded (challenge window, bond) |
| R3 | Deposit, transfer in the inbox, batch, receipt check | verifySettlementReceipt passes all checks |
| R4 | Withdrawal to QoreChain | MsgExecuteWithdrawal tx succeeds |
| R5 | Fraud proof on a deliberately wrong root (local or testnet) | Challenge accepted; behaviour recorded |

If R1 fails, stop and ask Maris. Do not invent RDK APIs; read the package types and docs.

### 11.3 Design
- Accounts: each machine and provider has a bront-1 ledger account controlled by its ML-DSA key. Machines deposit test QOR (or the token qledger supports; VERIFY) from QoreChain.
- Inbox transactions (ML-DSA signed, posted to the rollup inbox on QoreChain, so the operator cannot drop or reorder them):
  - PAY{machineId, providerId, amount, category, nonce}: a qledger transfer.
  - CHECKIN{machineId, releaseId, manifestHash, challengeRef}: a health check, recorded in the batch data and not a balance change.
- Trust rules applied by the batch submitter before including a PAY: using EVM registry state at the anchor height, the machine and provider must be active, not revoked, on an approved non-recalled release, and the machine must have a CHECKIN within the freshness window and be within its daily cap. Payments that fail are excluded and listed in the batch's rejected record with a reason code.
- Batches: every N minutes (.env) or every K transactions. Each is anchored with the creator's ML-DSA-87 signature, and the batch data hash commits to included PAYs, CHECKINs and the rejected list.
- Watchtower (apps/watchtower): runs on the VPS, needs no keys to verify, re-executes every batch from chain data with the qledger-v1 executor, and checks: (1) state root (on mismatch, files a qledger fraud proof), (2) every included PAY against the trust rules at the anchor height, (3) that no valid PAY was wrongly rejected, (4) ML-DSA signatures on all inbox transactions. It publishes a status feed (/watch) and signs its verdict per batch with its own ML-DSA key.
- Withdrawals: providers withdraw earnings to QoreChain after finality (MsgExecuteWithdrawal). Machines can exit their unused balance.
- Agents: VPS agents and the phone send PAY and CHECKIN to bront-1 for routine traffic. The EVM MachineWallet path stays for high-value payments, escrow and the demos in sections 9 and 10. The dashboard shows both lanes.

### 11.4 Trust court (R-B, after the core rollup works)
- RollupTrustCourt.sol on the EVM: anyone can submit a trust challenge, consisting of a batch id, the included PAY, a Merkle proof against the batch data hash, and the rule broken. The contract checks the rule against registry state at the anchor height. If the challenge is valid, it slashes the submitter's bond (held in the court) and pays the challenger and the victim machine's operator.
- If the RDK's own challenge path can carry this, use it instead and say so. VERIFY first.
- Proof: a deliberately bad batch, made by a test submitter that includes a payment from a recalled machine, is challenged and slashed on testnet, with tx hashes.

### 11.5 Category requirements this also meets
ML-DSA-signed batches, a verified settlement receipt, a watchtower, a withdrawal, ML-KEM data protection (seal CHECKIN details to the operator and insurer if time), and a threat model. BRONT stays entered in Post-Quantum dApp. The rollup is a deeper QoreChain integration, not a category change.

### 11.6 Tests
- TS: encoding of PAY and CHECKIN; submitter excludes each trust-rule failure with the right reason code; watchtower detects a tampered root, an included invalid PAY, and a wrongly rejected valid PAY; replay of an inbox nonce is rejected.
- Foundry (if 11.4 is built): valid challenge slashes; invalid challenge reverts; double slash reverts; a Merkle proof for the wrong batch reverts.

### 11.7 Proof and dashboard
- EVIDENCE.md rows: rollup creation, deposit, at least 3 anchored batches, receipt verification output, at least one withdrawal, the watchtower verdict per batch, a rejected PAY with its reason, and (if 11.4) a slash.
- /proof adds a rollup lane; /rollup shows batches, anchor txs, included and rejected payments, watchtower verdicts and withdrawals.
- npm run judge adds rollup checks.
- Video: add 15 seconds showing hundreds of cheap machine payments flowing, a batch anchored, a recalled machine's payment rejected, and a provider withdrawing.

### 11.8 Docs
ROLLUP.md covers the design, trust rules, reason codes, challenge window, bond, honest limits (an optimistic rollup with a challenge window, testnet only), and credits for the RDK and Workshop 4.

### 11.9 Order of work (replaces 10.7)
P4 VPS agents → P4b phone page → 10.2 maker → 9.2 providers and escrow → 9.1 recall → 9.3 sealed fix → 10.1 proof page and judge → R1–R5 spikes → rollup core (11.3) → P5 dashboard polish → 8.5 items 1, 2, 6, 7, 8, 9 → P6 QCAIA ×2 → P7 submission pack → 10.3 passkey → 10.4 insurer → 11.4 trust court → 10.5 cross-VM → Tier B.

If time is short, cut in this order, with Maris's approval: 10.5, Tier B, 11.4, 10.4, 10.3. If the rollup core is not proven with testnet txs by 2 Dec 18:00 UTC, move it to "Future" in the README and do not claim it. Never cut 10.1, 10.2, P6 or P7.

Note: AVEN is dropped. Do not create or reference AVEN in this repo.
