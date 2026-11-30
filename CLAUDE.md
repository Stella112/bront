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
