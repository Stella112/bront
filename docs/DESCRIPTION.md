# BRONT — Machine Trust Network: full description

**Trust is built into every machine.** QoreChain Developer Fest "Build Before Q-Day" · category **Post-Quantum dApp** · live on **QoreChain Diana testnet** (EVM chain id 9800). Repo: github.com/Stella112/bront (MIT). Live: https://bront-orpin.vercel.app (Vercel) and https://bront.38-49-209-149.sslip.io (VPS origin). Demo video (2:56): https://youtu.be/Sm48TufDlX4.

## One sentence
BRONT lets a machine move money only while it can prove, with post-quantum signatures checked on-chain, that it is a credentialed, unrevoked machine running software that 2 of 3 independent roles approved and nobody has recalled, and that the machine it pays passes the same checks.

## The problem
Robots, vehicles, chargers and industrial devices stay in the field for 10–20 years. Their firmware is signed with classical keys (ECDSA/RSA) that a large quantum computer will forge. NSA's CNSA 2.0 asks for quantum-safe firmware signing exclusively by 2030. There is also no shared, revocable record of who may update which fleet, and no way for a service to know that the machine paying it runs approved software. Machines can already pay; nobody can trust them.

## The core idea: continuous machine trust
A machine may pay for a service only if, at that moment:
1. it has an active maker credential;
2. it has a fresh attestation of the exact software it runs;
3. that software is a release approved by 2-of-3 roles;
4. it has a spending policy for that service;
5. it is not revoked;
6. its release is not recalled;

and the machine it pays is itself a registered, freshly attested, non-recalled provider of that service category. The money sits in escrow until the provider signs a delivery receipt. Security status decides economic access.

## Post-quantum cryptography used
- **ML-DSA-87** (FIPS 204; 2,592-byte public keys, 4,627-byte signatures) on every sensitive action, verified on-chain by QoreChain's `pqcVerify` precompile at `0x…0A01` (about 110k gas per check inside a contract). Key status is read from `pqcKeyStatus` at `0x…0A02`.
- **Fail closed:** in PQAuth, an empty, reverting or `false` precompile answer never authorises anything (tested).
- **PQAuth pattern** for every action: key hash → deadline → single-use nonce → `pqcVerify`.
- **ML-KEM-1024** through QoreSeal for sealed firmware fixes and sealed insurer incident reports. Machine KEM keys are registered in QoreChain's native registry (`MsgRegisterKEMKey`) and bound to the machine's ML-DSA identity on-chain.
- **Hybrid ML-DSA-87 native transactions** (via `@qorechain/sdk`) for key registration with proof of possession, and for opening and renewing the relayer's scoped EVM window.
- The exact signed bytes for every action are in MESSAGE_FORMAT.md. The TypeScript and Solidity encoders are proven byte-identical with real ML-DSA-87 vectors.

## Smart contracts (Diana testnet; current = v4 + MachineWallet v6)
| Contract | Address | What it guarantees |
|---|---|---|
| ReleaseRegistry | `0xF8b2555b1b60dDA376e8c48D09CbB7E57666bD04` | A release (device class, version, manifest hash) is installable only after 2-of-3 ML-DSA-87 approvals from distinct roles (maker, auditor, operator). Versions per class only go up (`VersionRollback`). Recall: 2 roles, a reason hash and a severity; severity 2 stops payments immediately and raises the class's recall floor. A recalled release can never be approved again (`RecalledForever`). |
| FleetRegistry | `0x0Eb82A1B72961D9319B46611e36abE796Eeaf81a` | A machine joins only with a maker credential (the maker's ML-DSA-87 signature over machine id, key, kind and service category) plus its own proof of possession. Kinds: Consumer or Provider; categories COMPUTE, CHARGING, MAPS, REPAIR. `bindKemKey` binds ML-KEM-1024. Revocation by the operator is permanent. Also holds the watchtower's ML-DSA key. |
| Attestation | `0xb4eE37aD032E409813eE754C1d2434f4FcfD79A9` | Single-use, expiring challenge, answered with an ML-DSA-87 signature over the challenge, the version and the hash of the software actually running. It must match an approved, non-recalled release. Replays (`ChallengeUsed`) and expired answers fail. |
| MachineWallet v6 (Trust Gate) | `0x242F1Ee6Dd0DA625405B13328c53b4B704b9df84` | `payService` runs the six payer checks plus provider trust (`ProviderNotTrusted(reason)`). Per-category daily cap and per-payment maximum, optional approved-provider list, single-use expiring operator override. Escrow released by the provider's signed `confirmDelivery` receipt; `reclaim` after the receipt window; exactly once. v5 added a dispute window (payer disputes with its ML-DSA key, operator refunds or anyone finalizes) and a velocity freeze (`MachineFrozen`). v6: a withdrawal needs both the machine's and the operator's ML-DSA-87 signatures. |
| FixChannel v3.1 | `0x53723a248c30deC69d53f996BD167bDA02D719F9` | After a recall, 2-of-3 roles publish a sealed fix (envelope hash, recipients hash, vault URI) pointing at an approved newer release. Machines `ackFix` the manifest they installed. `fixStats`: recipients, acks, recall→publish time, median publish→install time. |
| HardwareKeyRegistry | `0x88E13d444274273F89B8faA749CBc01b86f38658` | Binds a phone's WebAuthn passkey (P-256) with the machine's ML-DSA-87 signature; it cannot be rebound without it. Assertions verified on-chain with OpenZeppelin's WebAuthn/P256 code (Diana has no RIP-7212 precompile). Payment with only ML-DSA reverts `HardwareKeyRequired`. |
| IncidentFeed | `0xAc69B213e9E948509DDA70F71a9be7AAf09D2881` | Operator posts (ML-DSA-87) the hash of a sealed incident report for every recall, revocation, refused payment, fix and late fix; one per referenced tx. |
| TrustJournal (cross-VM) | `0x14BD04FE313a17a237d72b09FD808e26f9478d5D` → Native journal `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8` | Revocations, recalls and sealed-fix publications are written to the EVM lane and the Native lane (CosmWasm, via the Cross-VM bridge `0x…0901`) in the same transaction; if the Native write fails, the EVM action reverts. |
| RollupTrustCourt | `0xA8b52D788fCc22E23fd6b37a2B0048259dC5437C` | Bonded rollup submitters commit signed PAY roots; anyone can challenge an included payment that broke the recall rule with a Merkle proof; a valid challenge slashes the bond. |
| ClassicalMachineWallet | `0x6eA20E44887EFeF263fC7806a1D422a44c00F368` | Deliberately weak control: trusts `msg.sender` only. Shown being drained by a stolen classical key while BRONT refuses the same key. |
| fUSD (fest token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` | The payment token. |

Relayer/deployer: `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` / `0xF0484a75c2159AC693883C6d28866CEA9CD5EC50` (ML-DSA-87 key registered with proof of possession). Earlier versions stay on-chain as history (deployments/diana-v1.json, diana-v2.json, MachineWallet v3–v5, FixChannel v3.0).

## Bront Devices: the demo maker
A demo manufacturer run by the BRONT team, not a third-party company.
- **Key ceremony** (`scripts/maker/ceremony.ts`): three separate ML-DSA-87 key files (maker, auditor, operator), each registered on Diana with proof of possession, roles locked. Honest custody note: one person (Maris) holds all three in this demo.
- **Release pipeline** (`scripts/maker/release.ts`): build → manifest hash → propose → 2 approvals → release notes. Every Bront Node version went through it.
- **Products:** Bront Node (the VPS agent, a versioned tarball with a hash) and Bront Phone Node (the phone page).
- **/maker page:** public keys and registration txs, products, every release with approval txs, recalls, sealed fixes and one security advisory per recall.
- **Open onboarding:** any visitor's phone can request registration; the maker approves it, and the credential tx appears on /proof (rate-limited, test tokens only).

## Real machines
**Two VPS agents** (`apps/agent`), one process each under systemd, each with its own ML-DSA-87 key generated on the VPS (no key leaves it):
- At start-up each hashes its own built `dist/`: that hash is its manifest hash, so it attests to exactly what it runs. It also re-verifies its release's 2-of-3 approvals locally with `@qorechain/pqc`.
- agent-1 is a consumer; agent-2 is a COMPUTE provider. Every 15 minutes agent-1 pays 0.01 fUSD into escrow and sends a payload over HTTP. agent-2 checks the escrow on-chain, returns SHA-256(payload) and signs the receipt with that result hash. agent-1 checks the hash itself. If agent-2 is down, agent-1 reclaims after the window.
- Each has its own native QoreChain account and ML-KEM-1024 key. When a sealed fix is published, it downloads the envelope, checks the on-chain hash and the maker's ML-DSA-87 signature, opens it with its KEM key and checks the bundle's manifest against the approved release before installing. It then unpacks, switches the symlink, restarts, re-attests and calls `ackFix`, with no human on the VPS.
- `GET /status` shows machine id, version, last attestation, spend today and the last 20 tx hashes.
- **Emulated TPM (software, labelled):** each agent has its own swtpm instance. After every attestation it quotes PCR 16 = its running build, using the attestation tx hash as the nonce. `tpm-verify` checks the quote: 12/12 PASS. It is not a hardware root of trust.

**Phone machine page** (`/machine`):
- generates ML-DSA-87 and ML-KEM-1024 keys in the browser, shows a QR code for the maker to approve, then attests, buys a compute job, binds its KEM key and tries to open the latest sealed fix;
- creates its own native account, registers its ML-DSA key with proof of possession and sends `MsgRegisterKEMKey` (hybrid-signed);
- creates a WebAuthn passkey and pays with a dual signature (ML-DSA-87 + passkey);
- its "firmware" is the deployed web build hash, labelled as such.

## Relayer
QoreChain's EVM lane is classically signed and headless machines sign ML-DSA-87 intents, so a relayer (`apps/relayer`) submits them. It holds no ML-DSA keys.
- Its classical key works only inside a scoped EVM authorisation window, opened and renewed every 5 h by a hybrid ML-DSA-87 native transaction (systemd timer).
- The public API accepts only machine actions, simulates before submitting, is rate-limited, and keeps refusals within a capped budget.
- **relay-self:** anyone can submit a BRONT intent from their own account, because the contracts trust ML-DSA-87 signatures, not the sender. Proven on Diana, so the relayer cannot censor.
- Relayer pattern credited to fest project RedZone.

## Demo scenarios: every refusal is a real on-chain revert
- 2-of-3 approval of each release; agents install and run it.
- Attacker with only a classical key pushes a release → `NoQuorum`; forged maker approval → `InvalidPQSignature`.
- Push an older version → `VersionRollback`.
- Replay a real attestation copied from the chain → `ChallengeUsed`.
- Revoked phone pays → `MachineRevoked`.
- Over the daily cap → `OverDailyCap`; over the per-payment maximum → `OverPerTxMax`; a single-use operator override succeeds once.
- **Unapproved update (killer demo):** a new agent build was deployed without approval → attestation `FirmwareNotApproved`, payment `FirmwareMismatch`. After 2-of-3 approval the agents resumed by themselves.
- **Recall:** a payment with a fresh attestation → `ReleaseRecalled`. A newer approved release ships and the agents resume.
- **Sealed fix:** both agents open, verify, install, re-attest, `ackFix` and resume; a non-recipient phone cannot open the envelope.
- **Providers:** paying before the provider attested → `ProviderNotTrusted`; provider revoked → `ProviderNotTrusted(3)`; provider killed → payer reclaims.
- **v5:** a deliberately wrong receipt (labelled demo) → agent-1 disputes on its own and the operator refunds; an honest receipt is finalized after the window; velocity freeze → `MachineFrozen`, then unfreeze.
- **Stolen classical key:** the weak control wallet is drained, while BRONT refuses with `InvalidPQSignature`.
- **v6 machine-key theft:** succeeded on v5 (`0xb447d4ff…`); refused on v6 (`InvalidPQSignature` `0xba1fb977…`, `WrongKeyHash` `0x368dd031…`); with both signatures it succeeds (`0x107f2397…`).
- **Passkey:** ML-DSA only → `HardwareKeyRequired`; with both signatures it succeeds.
- **Connect QoreX** (both lanes):
  - Native: pay agent-2 0.001 test QOR, signed with secp256k1 and ML-DSA-87.
  - EVM: your classical key tries to lift agent-1's limits → `InvalidPQSignature`.

**Q-Day drill (2 Dec):** an attacker holding only the classical ECDSA key of BRONT's drill account tried 8 routes on both lanes:
- withdrawing the machine balance;
- taking fUSD from the account;
- sending QOR over EVM and over native;
- opening an unscoped window;
- swapping in its own ML-DSA key.

0 worked.

## bront-1: machine payments rollup
On-chain ML-DSA checks cost ~110k gas, too much for machines that check in and pay constantly. bront-1 is an optimistic rollup on QoreChain's x/rdk (`@qorechain/rdk`, qledger-v1), adapted from the Workshop 4 example in `qorechain/build-before-qday` (credited). It handles high-volume machine payments and check-ins.

- **Created and bonded:** 10,000 QOR stake, 1,000 QOR bond.
  - Operator: `qor10gtmklrulmm6l06gwt7fq4d4r0pve5a4a7ut0e`.
  - Watchtower: `qor14wj2nevs466hck60uwwjs8agpkza5ryszw5qka`.
- **Machine records:** machines bind their own rollup accounts and sign CHECKIN and PAY records with their ML-DSA keys.
- **Trust rules:** the gateway applies BRONT's trust rules at the anchor height. Failing payments are excluded with reason codes (e.g. `NOT_BOUND`).
- **Batches:** 89 batches anchored by 2 Dec 21:57 UTC, still growing, with ML-DSA-87 signatures. QoreChain's explorer marks the anchors quantum-safe.
- **Settlement and exits:** the settlement receipt is valid on all checks, and withdrawals were paid after the challenge window:
  - a provider's withdrawal of its earnings;
  - a machine's exit with its unused balance.
- **Fraud proof:** behaviour recorded locally.
- **Watchtower** (`apps/watchtower`, on the VPS):
  - re-executes every batch;
  - checks the roots, the trust rules, any wrongful rejections and the ML-DSA signatures;
  - signs a verdict per batch with its own ML-DSA key, registered on-chain (`0x63477097…`) and readable from FleetRegistry.
- **Trust court:** a deliberately bad TEST batch, which included a payment from a machine on a recalled release, was challenged and its bond slashed on Diana. Refused on-chain:
  - a challenge of a clean payment (`RuleNotBroken`);
  - a double slash (`AlreadySlashed`);
  - a moved proof (`InvalidProof`).
- The EVM MachineWallet stays the path for high-value payments, escrow and recalls; approvals, recalls and revocations stay on EVM and the rollup reads them.

## More QoreChain integration
- **Cross-VM trust journal:** all three journaled actions ran on-chain, each in one transaction on both lanes:
  - a revocation;
  - a 2-of-3 recall;
  - a 2-of-3 sealed-fix publication (Native journal entries 115 and 116).

  A forced Native failure reverted the EVM revocation.
- **Insurer feed:** 15 sealed incident reports on-chain, opened in the browser at `/insurer` with the demo insurer's key. The page shows a per-machine risk summary, and an outsider key gets `NOT_A_RECIPIENT`.
- **Native spending rules (x/abstractaccount):** machine funding goes through a rule-bound key (fUSD only, ≤ 2 per execution, ≤ 10 per day, two allowed calls). The chain itself refused an over-limit call and an off-list call.
- **QoreScan CBOM** (`evidence/cbom.json`, CycloneDX 1.6, 24 components):
  - quantum-safe: ML-DSA-87 actions and the TLS 1.3 X25519MLKEM768 key exchange;
  - not quantum-safe: ECDSA on the EVM lane, by design and bounded by the window, and the web PKI certificates.

## Web app (control centre)
Next.js, cream and orange brand, sidebar shell, responsive. Every number is read from the chain or the agents' `/status`; tiles with no data show "—".
- **Operate:**
  - `/dashboard`: live KPIs, payments and refusals per hour, machines, activity, releases, rollup, relayer window;
  - `/fleet`, `/services` (categories, providers, escrow), `/security` (recall → fix → recovery, refusals by reason, Q-Day drill), `/rollup`.
- **Ecosystem:**
  - `/industries`: six workspaces (robotics, AI & compute, manufacturing, EV & charging, agriculture & energy, cybersecurity & insurance), each showing what is live and what is not built yet;
  - `/maker` and `/insurer`.
- **Trust:**
  - `/proof`: every approval, attestation, payment, receipt, reclaim, recall, fix, ack, incident, journal entry and refusal with its decoded reason, newest first, filterable, each with an explorer link and a Verify button;
  - `/verify`, the Security Lab `/lab` (a three-click test, extra attacks, Connect QoreX), `/machine`;
  - a public machine passport at `/m/<machineId>` with a QR code.

## Proof anyone can check
- **In-browser verification** (`packages/verify`, 27 tests). The visitor's own browser reads QoreChain's public RPC and REST, rebuilds the exact signed bytes, and checks:
  - ML-DSA-87 signatures against the registered key hashes;
  - inclusion and refusal reasons;
  - native-lane hybrid ML-DSA-87 transaction signatures;
  - passkey WebAuthn P-256 signatures;
  - rollup state roots (every batch re-run in the browser);
  - settlement receipts;
  - watchtower verdicts;
  - payment rules at historical heights;
  - legacy MachineWallet v2–v5 decoding.

  It accepts EVM or Cosmos hashes.
- **`pnpm judge`:** re-checks every claim in EVIDENCE.md (`evidence/claims.json`, 252 claims) against the live chain and re-derives every refusal reason. Last run: 271/271 PASS.
- **Foundry:** 192/192 pass (20 suites: unit, fuzz, end-to-end with the seven demo scenarios, encoding parity, trust court, wallet v5/v6, passkey), using a `vm.etch` mock of `0x0A01` plus live tests against Diana's real precompile.
- **CI** (GitHub Actions) runs forge, the TypeScript builds and tests, and the verifier tests on every push.
- **QCAI audits:**
  - audits #1 and #2 (72/100, risk HIGH → MEDIUM after fixes);
  - audit #3 (MachineWallet v5);
  - an audit of v6 (65/100, MEDIUM, none exploitable).

  Findings are triaged in docs/AUDIT.md.
- **Docs:** EVIDENCE.md, DEPLOYMENTS.md, THREAT_MODEL.md, LIMITS.md, MESSAGE_FORMAT.md, ROLLUP.md, BUILD_LOG.md, OPEN_QUESTIONS.md, AI_USAGE.md, docs/VIDEO_SCRIPT.md.
- **Read-only MCP server** (`apps/mcp`): fleet_overview, machine_passport, agent_status, proof_rows, rollup_status, explain_tx. It holds no keys and has no write tools.

## Demo video (2:56)
- Built entirely from code: real QoreChain explorer captures (22 transactions with their events panels), live app pages and a motion-graphics stage rendered frame by frame in headless Chrome.
- Voiceover by edge-tts (en-US-AndrewMultilingualNeural), mixed to −15 LUFS.
- Flow: problem, solution, wow feature, live fleet, releases, recall, sealed fix, two-sided trust, rollup scale, industries, proof, close. Every step shows its tx hash on screen.

## Kits and credits
- `@qorechain/pqc` 0.2.3 (local ML-DSA verification and QoreSeal);
- `@qorechain/sdk` 0.14 (hybrid native transactions, KEM registry, spending rules);
- `@qorechain/rdk` (bront-1);
- `@qorechain/qorescan` 0.1.0 (CBOM);
- the pqcVerify, pqcKeyStatus and Cross-VM precompiles;
- QoreX wallet;
- the Workshop 4 rollup example from `qorechain/build-before-qday`;
- OpenZeppelin WebAuthn/P256;
- the relayer pattern from fest project RedZone.

## Honest limits
- The EVM transaction itself is classically signed (secp256k1). BRONT's protection comes from the ML-DSA-87 signature on every sensitive action, plus a window opened with ML-DSA.
- There is no hardware root of trust. The VPS machines use software self-hashing and an emulated TPM. The phone passkey is a second factor, and backup flags are not checked yet.
- One person holds all three Bront Devices role keys. Bront Devices and the insurer are demos. v5 disputes are decided by the operator.
- Sealed envelopes cannot be checked in a judge's browser without a recipient key, by design.
- Testnet only (the PQ precompiles are not on mainnet). There are no real third-party manufacturers, no physical robots or chargers (CHARGING is a registered category with no provider), no bridges, and no token.
- Handles kit: spiked; it resolves handles but cannot register them for machines, so it was not built.
- Trust court rules beyond recall are future work (revocation has no on-chain timestamp).
