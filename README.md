# BRONT — Machine Trust Network

**Trust is built into every machine.**

[![CI](https://github.com/Stella112/bront/actions/workflows/ci.yml/badge.svg)](https://github.com/Stella112/bront/actions/workflows/ci.yml)
· QoreChain Developer Fest "Build Before Q-Day" · **Post-Quantum dApp** · live on **QoreChain Diana testnet** (EVM chain id 9800)

> A machine may pay for a service only if, *right now*, it has (1) an active maker credential, (2) fresh attestation of the **exact software it runs**, (3) firmware approved by 2-of-3 roles, (4) a spending policy for that service, (5) no revocation and (6) no recall of its release — **and the machine it pays is itself a registered, freshly attested, non-recalled provider of that service**. The money sits in escrow until the provider signs a delivery receipt. Every sensitive action is signed with **ML-DSA-87** and verified **on-chain** by QoreChain's `pqcVerify` precompile; recalled fleets get their fix as an **ML-KEM-1024 sealed bundle** only active machines can open.

**▶ Demo video (2:56): https://youtu.be/Sm48TufDlX4** · every step shows its testnet tx hash on screen ([script and hashes](docs/VIDEO_SCRIPT.md)).

## Try it in 5 minutes

1. **Open the live site:** **https://bront-orpin.vercel.app/** is the landing page; the control centre is **[/dashboard](https://bront-orpin.vercel.app/dashboard)**: live machines, providers, wallet balances, payments and refusals per hour, releases, recalls, rollup settlement and the relayer window, every number read from the chain (Vercel; its APIs proxy to the VPS origin, also reachable directly at https://bront.38-49-209-149.sslip.io/). Two real machines on a VPS: agent-1 buys SHA-256 compute jobs from agent-2 every 15 minutes, paid through escrow and released by agent-2's ML-DSA-87 delivery receipt.
2. **See the proof:** **[/proof](https://bront-orpin.vercel.app/proof)** lists every approval, attestation, payment, receipt, reclaim, recall, sealed fix and **on-chain refusal** (decoded revert reason), newest first, each with an explorer link. Filter by machine, feature and result.
3. **Meet the maker:** **[/maker](https://bront-orpin.vercel.app/maker)** is Bront Devices (*a demo manufacturer run by the BRONT team, not a third-party company*): its ML-DSA-87 role keys and their registration txs, every release with its approvals, recalls, sealed fixes and security advisories.
4. **Make your phone a machine:** open **[/machine](https://bront-orpin.vercel.app/machine)**. It generates an ML-DSA-87 key in the browser and shows a QR code; once the maker approves it, tap *Attest*, *Buy a compute job*, *Bind KEM key* or *Try to open the latest sealed fix*.
5. **Check everything yourself:** `pnpm install && pnpm build && pnpm judge` re-checks every claimed transaction ([EVIDENCE.md](EVIDENCE.md), generated into `evidence/claims.json`) against the live chain and re-derives every refusal reason by replaying it (last run, 2 Dec, on MachineWallet v6: **271/271 PASS**, every claimed transaction across the EVM lane, native spending rules and the bront-1 rollup).
6. **Verify it in your own browser, without trusting us:** **[/verify](https://bront-orpin.vercel.app/verify)**, the *Verify* button on every [/proof](https://bront-orpin.vercel.app/proof) row, the *check it yourself* links on the dashboard, passports and maker page, and *Re-run all batches* on [/rollup](https://bront-orpin.vercel.app/rollup). Your browser reads QoreChain's public RPC and REST endpoints directly, rebuilds the exact bytes each ML-DSA-87 signature covers, reads the registered key hash from the contract at that block, verifies the signature on your device, and re-derives refusal reasons. On the rollup it re-executes every bront-1 batch with qledger-v1 and compares the roots, verifies settlement receipts and checks the watchtower's signed verdicts. Each result is labelled *checked by your browser*, *read by your browser from QoreChain*, or *reported by BRONT's server (not verified)*. What it cannot check yet is listed on the page and in [LIMITS.md](LIMITS.md). Code: [packages/verify](packages/verify).
7. **Try to break it:** the **[Security Lab](https://bront-orpin.vercel.app/lab)** holds the three-click test, the extra attacks and *Connect QoreX*. Each runs a real transaction and shows the on-chain answer. The sidebar also has [/fleet](https://bront-orpin.vercel.app/fleet), [/services](https://bront-orpin.vercel.app/services) (categories, providers, escrow), [/security](https://bront-orpin.vercel.app/security) (recall → fix → recovery, refusals by reason, Q-Day drill) and [/industries](https://bront-orpin.vercel.app/industries). Industries maps BRONT onto robotics, AI & compute, manufacturing, EV charging, agriculture & energy, and cybersecurity & insurance. For each it links what runs on testnet today and says plainly what is not built: no physical robots, chargers or industrial systems are connected.
8. **More pages:** every machine has a public passport at `/m/<machineId>` (QR code, credential, release, attestation, recall/revocation, KEM and passkey status, spend per category, last 20 txs); [/rollup](https://bront-orpin.vercel.app/rollup) shows the bront-1 rollup batches and watchtower verdicts; [/insurer](https://bront-orpin.vercel.app/insurer) is the demo insurer's view of sealed incident reports.

### Screenshots (live, 2 Dec 2026)

| | |
|---|---|
| ![Control centre: live KPIs, payments and refusals per hour, machines, releases, rollup](docs/screenshots/dashboard.jpg) **Control centre** (`/dashboard`): live machines, payments and on-chain refusals per hour, releases, rollup and relayer | ![QoreChain explorer: bront-1 batch anchor marked quantum-safe, ML-DSA-87 verified on-chain](docs/screenshots/explorer-quantum-safe.jpg) **QoreChain's own explorer:** a bront-1 batch anchor marked *quantum-safe · verified on-chain · ML-DSA-87* ([tx](https://explore.qore.network/tx/4D80E7DD2B90AAACA735C72DD3DD7C2ED43737927FEDDD2478A5211FA85DAE59?network=testnet)) |
| ![Explorer events: ethereumTxFailed execution reverted](docs/screenshots/explorer-refusal.jpg) **A real on-chain refusal:** an attacker with a classical key only. The explorer's event says `execution reverted` ([tx](https://explore.qore.network/tx/4F6018962F555E569FCDEF679C787FA5BC915180F0115DFCA07CAF5D176F5D55?network=testnet)) | ![In-browser verification re-derives NoQuorum](docs/screenshots/verify-in-browser.jpg) **Verify it yourself** (`/verify`): your browser replays the same transaction and re-derives the reason, `NoQuorum` |
| ![bront-1 rollup page](docs/screenshots/rollup.jpg) **bront-1 rollup** (`/rollup`): batches anchored with ML-DSA-87, watchtower verdicts, re-run every batch in your browser | ![Security and recalls](docs/screenshots/security.jpg) **Security & recalls** (`/security`): recall → sealed fix → recovery, refusals by reason, Q-Day drill |
| ![Maker page](docs/screenshots/maker.jpg) **Maker** (`/maker`): Bront Devices' keys, releases, 2-of-3 approvals, recalls, advisories (a demo manufacturer run by the BRONT team) | ![Industry workspaces](docs/screenshots/industries.jpg) **Industries** (`/industries`): robotics, AI & compute, manufacturing, EV & charging, agriculture & energy, cybersecurity & insurance, each with what is live and what is not built |

A refused EVM call appears in QoreChain's explorer with Cosmos status `success` and the event `ethereumTxFailed: execution reverted`; `/verify` and `pnpm judge` decode the named reason.

---

## The problem

Robots, vehicles and industrial devices stay in the field for 10–20 years. Their firmware updates are signed with classical keys (ECDSA/RSA) that a large quantum computer will be able to forge. NSA's **CNSA 2.0** asks for quantum-safe firmware signing *exclusively* by 2030. Today there's also **no shared, revocable record** of who may update which fleet, and no way for a service to know that the machine paying it runs approved software.

## How BRONT works

| Contract | What it guarantees |
|---|---|
| **ReleaseRegistry** | A release (device class, version, **manifest hash**) becomes installable only after **2-of-3 ML-DSA-87 approvals from distinct roles** (maker, auditor, operator). Versions only go up. **Recall** (9.1): 2 distinct roles recall a release with a reason and a severity; severity 2 stops payments at once and raises the class's recall floor, so only a *strictly newer* approved release brings machines back. A recalled release can never be approved again. |
| **FleetRegistry** | A machine joins only with a **maker credential** (the maker's ML-DSA-87 signature over the machine id, key, **kind** and **service category**) plus the machine's own **proof of possession**. Consumers pay; providers (e.g. `COMPUTE`) sell. A machine binds its **ML-KEM-1024** key with its own ML-DSA-87 signature. Revocation by the operator is permanent. |
| **Attestation** | A **single-use, expiring challenge**, answered with an ML-DSA-87 signature over the challenge, the version and the **hash of the software it actually runs**. It must match an approved, non-recalled release. Replays and expired answers fail. |
| **MachineWallet** v6 (Trust Gate; v5 added disputes and velocity freeze, v6 two-signature withdrawals) | `payService` runs the **six checks** on the payer and checks the **provider** (registered provider of that category, credential, not revoked, fresh, approved non-recalled release; otherwise `ProviderNotTrusted(reason)`). The operator's policy sets **per category a daily cap and a per-payment maximum** and optionally a list of **approved providers**; a **single-use, expiring operator override** (ML-DSA-87) lets one payment exceed them. The money goes to **escrow**; the provider's ML-DSA-87 **delivery receipt** releases it; with no receipt the payer **reclaims** after the receipt window. A machine with a bound passkey pays only with **both** signatures (`HardwareKeyRequired` otherwise). |
| **HardwareKeyRegistry** | A machine binds a **WebAuthn passkey** (P-256 key in the phone's secure hardware) with its own ML-DSA-87 signature; nobody can rebind it without that signature. Passkey assertions are verified on-chain with OpenZeppelin's audited WebAuthn/P256 code (Diana has no RIP-7212 precompile). |
| **IncidentFeed** | A demo **insurer** (ML-DSA-87 key with proof of possession + ML-KEM-1024 key) receives an incident report for every recall, revocation, refused payment, fix and late fix: sealed with QoreSeal to the insurer and the auditor, its hash posted on-chain by the operator (ML-DSA-87), one per referenced transaction. |
| **TrustJournal** | Revocations, recalls and sealed-fix publications go through it: the EVM action **and** an entry on QoreChain's **Native lane** (CosmWasm, through the Cross-VM bridge 0x…0901) in the **same transaction**; if the Native write fails, the whole action reverts. |
| **FixChannel** | After a recall, 2-of-3 roles **publish a sealed fix**: the hash of a QoreSeal ML-KEM-1024 envelope that only the listed active machines can open, pointing at an approved newer release. Each machine **acknowledges** the manifest it installed. `fixStats` gives recipients, acks, recall→publish time and median publish→install time. |
| **PQAuth** (base) | key hash → deadline → single-use nonce → `pqcVerify` at `0x…0A01`. **Fail closed**: an empty, reverting or `false` precompile answer never authorises anything. |
| ClassicalMachineWallet | **Deliberately weak control** (trusts `msg.sender` only), deployed so the dashboard can show a stolen classical key draining it while BRONT refuses the same key. |

The exact signed bytes for every action are in [MESSAGE_FORMAT.md](MESSAGE_FORMAT.md). The TypeScript and Solidity encoders are proven byte-identical with real ML-DSA-87 vectors.

### Bront Devices: the demo maker

**Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company.** Its key ceremony ([scripts/maker/ceremony.ts](scripts/src/maker/ceremony.ts)) generated three **separate** ML-DSA-87 key files (maker, auditor, operator) and registered each on Diana with proof of possession. **Honest custody note: in this demo one person (Maris) holds all three key files**; a real maker would split them across people and an offline machine. Every Bront Node version goes through the release pipeline ([scripts/maker/release.ts](scripts/src/maker/release.ts)): build → manifest hash → tarball → propose → 2-of-3 approve → release notes ([docs/releases](docs/releases)), **before** it is deployed.

### Real machines

- **Two VPS agents** ([apps/agent](apps/agent)), one process each, each with its own ML-DSA-87 key generated **on the VPS**. agent-1 is a **consumer**, agent-2 a **COMPUTE provider**.
  - At start-up each hashes its own built `dist/`. That hash is its `manifestHash`, so it attests to exactly what it runs, and it re-verifies its release's 2-of-3 approvals locally with `@qorechain/pqc`.
  - Every 15 minutes agent-1 pays agent-2 0.01 fUSD into escrow and sends it a payload; agent-2 checks the escrow on-chain, returns SHA-256(payload) and signs the receipt; agent-1 checks the hash itself. If agent-2 is down, agent-1 reclaims after the window.
  - Each agent has its **own native QoreChain account** and **ML-KEM-1024 key** (registered with `MsgRegisterKEMKey`, bound with `bindKemKey`). When a sealed fix is published it downloads the envelope, checks the on-chain hash and the maker's ML-DSA-87 signature, opens it with its KEM key, checks the bundle's manifest against the approved release **before** installing, switches to it, restarts, re-attests and acknowledges — no human on the VPS.
- **Your phone** ([/machine](https://bront.38-49-209-149.sslip.io/machine)) generates ML-DSA-87 and ML-KEM-1024 keys in the browser. Its "firmware" is the deployed web build, labelled honestly as a web build hash, not hardware. (It binds its KEM key on-chain but is not in the native KEM registry, which would need a funded account in the browser.)

### What is post-quantum and what is not (precise)

- **The EVM transaction itself is classically signed** (secp256k1); QoreChain's EVM lane is classical by design.
- **Each sensitive BRONT action carries its own ML-DSA-87 signature**, checked on-chain. Without the role keys and machine keys (all ML-DSA-87), a stolen classical key can't approve firmware, register or revoke machines, attest, change policies, or move funds. See [THREAT_MODEL.md](THREAT_MODEL.md).
- BRONT's machines are headless servers (and a phone page) that sign ML-DSA-87 intents, so a **relayer** submits them. (QoreX itself now signs `eth_sendTransaction` on the EVM lane and opens a per-transaction window when the user approves, per docs.qorechain.io/qorex/dapp-integration; the dashboard's *Connect QoreX* uses it. Those EVM transactions are still classically signed; QoreX's hybrid ML-DSA-87 signature applies to native-lane transactions.) It holds **no ML-DSA keys**. Its classical key works only inside a **scoped EVM authorisation window**, opened by a **hybrid ML-DSA-87 native transaction** and limited to the BRONT contracts and fUSD. The explorer labels each BRONT tx *"Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature."*
- Native QoreChain PQ transactions are used too: relayer key registration with proof of possession, and window opening and renewal, are hybrid ML-DSA-87 Cosmos transactions via `@qorechain/sdk`.

## Architecture

```mermaid
flowchart LR
  subgraph VPS["VPS (systemd, 127.0.0.1 only; Caddy exposes public routes)"]
    A1["agent-1<br/>edge node<br/>ML-DSA-87 key"]
    A2["agent-2<br/>edge node<br/>ML-DSA-87 key"]
    C["control service<br/>maker · auditor · operator keys"]
    RL["relayer<br/>allowlist · simulate · submit"]
    W["web: dashboard + /machine"]
    T["window renew timer (5h)"]
  end
  P["phone browser<br/>ML-DSA-87 key in browser"]
  subgraph Diana["QoreChain Diana testnet"]
    WIN["scoped EVM window<br/>(opened with ML-DSA-87)"]
    RR[ReleaseRegistry]
    FR[FleetRegistry]
    AT[Attestation]
    MW["MachineWallet<br/>Trust Gate"]
    PQ(("pqcVerify<br/>0x…0A01"))
    F[(fUSD)]
  end
  A1 & A2 -- signed intents --> RL
  P -- signed intents (public API) --> RL
  C -- role-signed intents --> RL
  W --> C
  T --> WIN
  RL -- classical tx --> WIN --> RR & FR & AT & MW
  RR & FR & AT & MW -- verify ML-DSA-87 --> PQ
  MW -- pay within cap --> F
  A1 & A2 -. verify release approvals locally (@qorechain/pqc) .-> RR
```

## The demo (every refusal is on-chain)

v3 (current contracts):

| Scenario | On-chain result | Script / evidence |
|---|---|---|
| Bront Devices key ceremony + 2-of-3 approval of every Bront Node release before deploy | role keys registered with PoP, roles locked; releases approved | [ceremony](scripts/src/maker/ceremony.ts), [release](scripts/src/maker/release.ts), [DEPLOYMENTS.md](DEPLOYMENTS.md) |
| agent-1 buys a compute job from agent-2 | escrow, then agent-2's signed receipt releases it; SHA-256 checked by the payer | [provider.sh](scripts/demo/provider.sh), [evidence](evidence/provider-demo.jsonl) |
| Provider process killed | payer **reclaims** after the receipt window | provider.sh |
| Operator revokes the provider | next payment `ProviderNotTrusted(3)` | provider.sh |
| A payer pays before the provider attested | `ProviderNotTrusted` (happened by itself at start-up) | [/proof](https://bront.38-49-209-149.sslip.io/proof) |
| **Recall** a release (maker + auditor, severity 2) | payment with a *fresh* attestation `ReleaseRecalled`; provider attestation `ReleaseRecalled`; newer approved release shipped → agents resume by themselves | [recall.sh](scripts/demo/recall.sh), [evidence](evidence/recall-demo.jsonl) |
| **v5: wrong receipt** — agent-2 answers one job with a deliberately wrong result (demo, labelled) | receipt held for the dispute window; agent-1 checks the SHA-256, **disputes by itself** (ML-DSA-87); operator **refunds** it | [v5.sh](scripts/demo/v5.sh), [evidence](evidence/v5-demo.jsonl) |
| **v5: honest receipt** | held for the dispute window, then `finalize` pays the provider | v5.sh |
| **v5: velocity freeze** — operator sets agent-1 to 1 payment/hour | the over-limit payment is **not made** and agent-1 is **frozen**; its next payment `MachineFrozen`; operator unfreezes | v5.sh |
| **v5: relay-self** — the limit is restored by a different account, not the BRONT relayer | operator-signed `setVelocity` lands on-chain from that account: the relayer cannot censor | v5.sh, [relay-self](apps/relayer/src/relay-self.ts) |
| **Sealed fix** after a recall | envelope sealed to active machines + auditor; both agents open, verify, install, re-attest, `ackFix` and resume with no human on the VPS; a non-recipient phone cannot open it | [sealed-fix.sh](scripts/demo/sealed-fix.sh), [evidence](evidence/) |

v1/v2 (earlier contracts, still on-chain):

| Scenario | On-chain result | Evidence |
|---|---|---|
| **Killer demo:** ship an unapproved update to the VPS ([script](scripts/demo/unapproved-update.sh)) | attestation `FirmwareNotApproved`, payment `FirmwareMismatch`; after 2-of-3 approval agents resumed **by themselves** | [EVIDENCE.md § Killer demo](EVIDENCE.md#killer-demo-an-unapproved-update-change-order-84-30-nov-2026-22022219-utc) |
| Attacker with only a classical key pushes a release | `NoQuorum`; forged maker approval `InvalidPQSignature` | EVIDENCE |
| Push an older version | `VersionRollback` | EVIDENCE |
| Replay a real attestation copied from the chain | `ChallengeUsed` | EVIDENCE |
| Operator revokes the phone; the phone pays | `MachineRevoked` | EVIDENCE, [screenshot](docs/screenshots/phone-revoked-payment-refused.jpg) |
| Machine exceeds its daily cap | `OverDailyCap` | EVIDENCE |
| Stolen classical key: weak control wallet vs BRONT | weak wallet **drained**; BRONT `InvalidPQSignature` | EVIDENCE |

**Reading a refusal on the explorer:** open `https://explore.qore.network/tx/<Cosmos hash>` and set the network switch to **Testnet**. The explorer indexes the Cosmos hash, not the EVM `0x` hash. A reverted EVM call is a successful *Cosmos* tx, so the header says "success"; the refusal is the event `ethereumTxFailed: execution reverted`. `pnpm judge` re-derives every refusal reason from the chain.

## Built and live on testnet

- **10 BRONT contracts on Diana** (v4 + trust court + MachineWallet v6): registries, attestation, MachineWallet v6, FixChannel v3.1, HardwareKeyRegistry, IncidentFeed, TrustJournal, RollupTrustCourt, plus the labelled weak control wallet. Recall, trusted providers + escrow, sealed fix channel. Bront Devices role keys registered with ML-DSA-87 proof of possession and locked. fUSD moves for real. See [deployments/diana.json](deployments/diana.json) and [DEPLOYMENTS.md](DEPLOYMENTS.md).
- **Machine-to-machine payments**: real SHA-256 compute jobs between two VPS machines, escrow, signed receipts, reclaim.
- **Fleet recall and sealed fixes**: ML-KEM-1024 envelopes via **QoreSeal**, machine KEM keys in QoreChain's native KEM key registry (`MsgRegisterKEMKey`), automatic verified install and on-chain acknowledgements.
- **Public proof** ([/proof](https://bront.38-49-209-149.sslip.io/proof)) and maker page ([/maker](https://bront.38-49-209-149.sslip.io/maker)) built from chain events; a **machine passport** per machine (`/m/<id>`).
- **Spending categories, per-payment maximum, approved providers, operator override**: an `OverPerTxMax` refusal and a single-use override, both on-chain.
- **MachineWallet v6 (2 Dec)**: a withdrawal needs **two** ML-DSA-87 signatures over the same message, the machine's and the operator's. A stolen machine key can no longer move the machine's balance to the thief: on Diana the same theft succeeded on v5 (`0xb447d4ff…`) and was refused on v6 (`InvalidPQSignature` `0xba1fb977…`, `WrongKeyHash` `0x368dd031…`); with both signatures it goes through (`0x107f2397…`). 7 new Foundry tests ([WalletV6.t.sol](contracts/test/WalletV6.t.sol)); the VPS machines now run on v6.
- **MachineWallet v5 (2 Dec)**: provider receipts are held for a **dispute window** (the payer disputes with its own ML-DSA-87 key, the operator decides, otherwise anyone finalizes), and a **velocity freeze** stops a machine that pays faster than its hourly limit until the operator unfreezes it. 24 Foundry tests; the full demo ran on Diana with the real VPS machines (Bront Node 2.5.0, approved 2-of-3 as release 7).
- **relay-self**: anyone can submit a BRONT intent from their own account (own PQC key + own EVM window), because the contracts trust ML-DSA-87 signatures, not the sender. Proven on Diana.
- **Hardware passkey on the phone** (WebAuthn P-256 + ML-DSA-87 dual signature, verified on-chain; note that platform passkeys can sync across the owner's devices, and BRONT does not yet check the authenticator's backup flags, so this is a second factor, not proof of one specific chip; 10 Foundry tests with real P-256 signatures). Live phone test on a real device: pending (it is in the video).
- **Insurer feed**: 15 sealed incident reports on-chain (recalls, revocations, refused payments, fixes), each re-checked by `pnpm judge` ([evidence/insurer-incidents.json](evidence/insurer-incidents.json)); opened in the browser with the insurer key; an outsider key gets `NOT_A_RECIPIENT`.
- **Cross-VM trust journal**: all three journaled actions are on-chain, each written to the EVM lane and the Native lane in one transaction: a revocation, a **2-of-3 recall** and a **2-of-3 sealed-fix publication** (Native journal entries 115 and 116, sender = TrustJournal's qor1 account; [evidence/journal-recall-fix.json](evidence/journal-recall-fix.json)), plus a forced Native failure that reverted the EVM revocation. The recall and fix use a demo device class, `bront-journal-demo`, that no machine runs, so the live fleet was not recalled.
- **Native spending rules as a second cap**: machine funding moves through an x/abstractaccount rule-bound key (fUSD only, ≤ 2 per execution, ≤ 10 per day, two allowed calls); the chain itself refused an over-limit and an off-list call.
- **Rollup trust court** ([ROLLUP.md](ROLLUP.md#trust-court-change-order-114--live)): submitters bond and sign PAY-root commitments; a deliberately bad TEST batch with a payment from a machine on a recalled release was challenged and its bond **slashed** on Diana; a challenge of a clean real payment, a double slash and a moved proof were refused on-chain.
- **Emulated TPM on the VPS machines — software, labelled**: each agent has its own swtpm instance; after every on-chain attestation it quotes PCR 16 = its running build, with the attestation tx hash as the quote nonce. `node scripts/dist/tpm-verify.js` checks the quote signature, nonce, PCR and the on-chain attestation (12/12 PASS). It is not a hardware root of trust.
- **Phone in QoreChain's native KEM registry**: the phone creates its own native account in the browser, registers its ML-DSA key with proof of possession and sends `MsgRegisterKEMKey` (hybrid-signed) — the same steps as the VPS machines.
- **Connect QoreX** (dashboard, both lanes):
  - **Native lane** (`window.qorex.native`): connect on `qorechain-diana`, see your account's post-quantum key status read from the chain, and pay BRONT machine agent-2 0.001 test QOR. QoreX signs it with secp256k1 **and ML-DSA-87** (the page shows QoreX's `shield` result and the tx link).
  - **EVM lane** (`window.qorex.evm`, EIP-6963 `network.qore.qorex`): try the attack. Your classical key sends a forged request to lift agent-1's limits; BRONT refuses it on-chain with `InvalidPQSignature`.
- **Read-only MCP server** ([apps/mcp](apps/mcp/src/server.ts)): a fleet analyst for debugging with any MCP client: fleet overview, machine passport, VPS machine status, proof rows, rollup batches and verdicts, and `explain_tx` (decodes any BRONT revert from the chain). No keys, no write tools.
- **bront-1 machine payments rollup** ([ROLLUP.md](ROLLUP.md), [/rollup](https://bront.38-49-209-149.sslip.io/rollup)): created (10,000 QOR stake) and bonded; machines bind their own accounts and sign check-ins and payments; the gateway applies BRONT's trust rules (rejections with reason codes); batches anchored with ML-DSA-87; settlement receipt valid on all checks; a withdrawal paid after the challenge window; a provider withdrawal of earnings and a machine exit of unused balance; an independent watchtower re-executes every batch and signs verdicts; fraud proof on a wrong root decided as the chain does.
- **Real ML-DSA-87** (FIPS 204; 2,592-byte keys, 4,627-byte signatures) verified on-chain by `pqcVerify` in every sensitive action, about 110k gas per verification inside a contract.
- **Two VPS machine agents** running unattended under systemd: real software attestation of their own build, scheduled payments, local verification of their release approvals.
- **A phone page** where any phone becomes a machine (in-browser ML-DSA-87).
- **Relayer** through a scoped EVM window renewed every 5 h by a hybrid ML-DSA-87 native tx. Its public API accepts only machine actions, is rate-limited, and refusals stay within a capped budget.
- **Control service + dashboard:** registration queue, 2-of-3 release approval, revocation, refusal demos, and the classical-vs-BRONT panel.
- **In-browser verification** (`packages/verify`, `/verify`, *Verify* on `/proof`, *Re-run all batches* on `/rollup`): the visitor's own browser checks ML-DSA-87 signatures, registered keys, signed bytes, inclusion, refusal reasons, rollup roots, settlement receipts, watchtower verdicts (key read from FleetRegistry), the rollup's payment rules at each payment's height, native-lane hybrid ML-DSA-87 transaction signatures and passkey (WebAuthn P-256) assertions directly against QoreChain. 27 tests: real records pass, and tampered signatures, messages, keys, signing domains, roots, receipts, verdicts, raw native transactions and passkey assertions fail.
- **`pnpm judge`** re-checks every claim against the chain. CI runs `forge test` and the TypeScript builds and tests on every push.
- **Relayer/deployer testnet address:** `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` (`0xF0484a75c2159AC693883C6d28866CEA9CD5EC50`), with its ML-DSA-87 key registered and possession proven.

### Q-Day drill (run by us, 2 Dec 2026)
An attacker holding only the classical ECDSA key of BRONT's drill account (`0xCA65737F892c7616401FFA144Fb0dc18B5637402` / `qor1efjhxluf93mpvsqllg2ylvxurz6kxaqzfuxnx6`) tried 8 routes: withdraw the machine balance (reverted `WrongKeyHash`, `InvalidPQSignature`), take fUSD from the account (none there), send QOR over EVM (outside the window's targets), and on the native lane send QOR, open an unscoped window or swap in its own ML-DSA key (all refused by QoreChain: the account's registered PQC key makes the hybrid signature mandatory). The attacker ended with 0 QOR and 0 fUSD; the machine kept its 0.05 fUSD. It could only burn some of the account's gas on reverted calls. Details: [EVIDENCE.md](EVIDENCE.md#q-day-drill-an-attacker-with-the-drill-accounts-stolen-ecdsa-key-2-dec-2026).

## Future integration (not built — labelled honestly)

- **Hardware root of trust for the VPS machines** (a real TPM / secure element with measured boot and a manufacturer certificate). Today: software self-hashing plus an *emulated* TPM. See [LIMITS.md](LIMITS.md).
- **Role keys held by three people / HSMs** instead of one person (today: Maris holds all three Bront Devices key files).
- **Machines submitting through their own wallets** instead of the relayer. QoreX now signs EVM transactions for people; headless machines would need their own window-opening account (anyone can already bypass the relayer with `relay-self`).
- **An independent auditor key**: the auditor role key is locked on-chain and held by Maris; a real independent auditor needs a new ReleaseRegistry with their own key.
- **A neutral dispute arbiter**: v5 disputes are decided by the operator role.
- **Machine names via the Handles kit**: spiked — `@qorechain/handles` 0.1.0 resolves handles but cannot register them for machines (OPEN_QUESTIONS); not built.
- **A spending-rule cap on the relayer's gas**: QoreChain's spending rules cap outflow (value and tokens) of a linked key, not gas, so BRONT caps the relayer's machine funding with them instead.
- **Trust-court rules beyond recall** (revocation has no on-chain timestamp today); the gateway committing every batch automatically.
- Maker key rotation; bug-bounty escrow; a per-release on-chain CBOM.
- Mainnet once QoreChain activates the PQ precompiles there (testnet only today).

## Addresses (Diana testnet, v4 + MachineWallet v6 — current)

| | Address |
|---|---|
| ReleaseRegistry | `0xF8b2555b1b60dDA376e8c48D09CbB7E57666bD04` |
| FleetRegistry | `0x0Eb82A1B72961D9319B46611e36abE796Eeaf81a` |
| Attestation | `0xb4eE37aD032E409813eE754C1d2434f4FcfD79A9` |
| MachineWallet (v6, 2 Dec: v5 + withdraw needs machine AND operator) | `0x242F1Ee6Dd0DA625405B13328c53b4B704b9df84` (v5: `0xb247445D…78f2`, v4: `0x147c2EDF…CbA00`, v3: `0x7dA336Fb…ed5D`, history) |
| FixChannel (v3.1, after QCAI audit #1) | `0x53723a248c30deC69d53f996BD167bDA02D719F9` |
| HardwareKeyRegistry (v4) | `0x88E13d444274273F89B8faA749CBc01b86f38658` |
| IncidentFeed (v4) | `0xAc69B213e9E948509DDA70F71a9be7AAf09D2881` |
| TrustJournal (v4, cross-VM) | `0x14BD04FE313a17a237d72b09FD808e26f9478d5D` → Native journal `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8` |
| RollupTrustCourt (bront-1 trust court) | `0xA8b52D788fCc22E23fd6b37a2B0048259dC5437C` |
| bront-1 rollup | rollup id `bront-1`, operator `qor10gtmklrulmm6l06gwt7fq4d4r0pve5a4a7ut0e`, watchtower `qor14wj2nevs466hck60uwwjs8agpkza5ryszw5qka` |
| ClassicalMachineWallet (deliberately weak control) | `0x6eA20E44887EFeF263fC7806a1D422a44c00F368` |
| fUSD (fest token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| pqcVerify / pqcKeyStatus precompiles | `0x…0A01` / `0x…0A02` |
| Relayer / deployer | `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` |

Earlier deployments stay on-chain as history: FixChannel v3.0 `0x979954A1329a53C95923A72389A10C366ecb35F5` (the first sealed fixes), and [deployments/diana-v1.json](deployments/diana-v1.json), [deployments/diana-v2.json](deployments/diana-v2.json).

## How to run

Requirements: Node 20+, pnpm 10, Foundry.

```bash
pnpm install && pnpm build
cd contracts && forge test                         # 192 tests (unit, fuzz, end-to-end, encoding parity, trust court, wallet v5/v6, passkey)
BRONT_LIVE=1 forge test --match-path "test/live/*" # live checks against Diana's real precompile
cd .. && pnpm judge                                # every claim vs the live chain
pnpm demo                                          # trigger every refusal demo on the live deployment
node scripts/dist/tpm-verify.js                    # verify both VPS machines' emulated-TPM quotes
node scripts/dist/court-demo.js                    # trust court: commit, refused + successful challenges
```

**Read-only MCP fleet analyst** (any MCP client, e.g. Claude Code): `claude mcp add bront -- node apps/mcp/dist/server.js`. Tools: `fleet_overview`, `machine_passport`, `agent_status`, `proof_rows`, `rollup_status`, `explain_tx`.

To run your own deployment, use a **new demo mnemonic, never a personal wallet**:
1. `cp .env.example .env` and set `RELAYER_MNEMONIC`.
2. Fund the qor1 address from the faucet.
3. Register its key: `node spikes/s3-register.mjs`.
4. Open a window: `node scripts/dist/window.js open 900 8 4000000`.
5. Deploy and set up:
   - `forge script script/Deploy.s.sol --rpc-url diana --broadcast`
   - `node scripts/dist/init-deployment.js && node scripts/dist/window.js scoped && node scripts/dist/setup.js`
6. Ship to a VPS: `bash scripts/vps/deploy.sh --web`.

## Docs

[EVIDENCE.md](EVIDENCE.md) · [MESSAGE_FORMAT.md](MESSAGE_FORMAT.md) · [THREAT_MODEL.md](THREAT_MODEL.md) · [LIMITS.md](LIMITS.md) · [DEPLOYMENTS.md](DEPLOYMENTS.md) · [BUILD_LOG.md](BUILD_LOG.md) · [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) · [AI_USAGE.md](AI_USAGE.md) · v1 history (simulated robots, replaced): [docs/history](docs/history)

## Cryptographic inventory (QoreScan CBOM)

`npx @qorechain/qorescan@0.1.0 scan --network testnet --address qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv --solidity contracts/src --tls bront.38-49-209-149.sslip.io:443 --out evidence/cbom.json` produced [evidence/cbom.json](evidence/cbom.json) (CycloneDX 1.6, 24 components). The honest picture:

| Where | Crypto found | Quantum-safe? |
|---|---|---|
| Every sensitive BRONT action; relayer's registered PQC key | **ML-DSA-87** | ✅ |
| Dashboard / API TLS (Caddy) | TLS 1.3 key exchange **X25519MLKEM768** (hybrid) | ✅ (key exchange) |
| Relayer's EVM transaction key; QoreChain EVM lane | ECDSA secp256k1 | ❌ by design, bounded by the PQ-opened window ([LIMITS.md](LIMITS.md)) |
| TLS certificate chain (Let's Encrypt) | ECDSA P-256/P-384, RSA PKCS#1 | ❌ (web PKI today) |
| Hashing | Keccak-256, SHA-256 | ✅ |

## Security audits (QoreChain QCAI)

Audit summary for judges: **[docs/AUDIT.md](docs/AUDIT.md)** (reports in [docs/audit/](docs/audit/), each Stage 1 finding mapped to what we did, and every `pqcVerify` call with what it protects and its tests). MachineWallet v6 (live) was audited too: 65/100, MEDIUM, 5 findings, none exploitable (answered in docs/AUDIT.md).

| Stage | Report |
|---|---|
| 1 — before fixes (1 Dec 2026, score 72/100, 5 findings: 1 fixed, 4 false positive / intentional, triage in [audits/README.md](audits/README.md)) | [audits/QCAI-audit-1-2026-12-01.pdf](audits/QCAI-audit-1-2026-12-01.pdf) |
| 2 — after fixes (1 Dec 2026, score 72/100, risk HIGH → MEDIUM; remaining findings re-checked: false positives / already fixed, see [audits/README.md](audits/README.md)) | [audits/QCAI-audit-2-2026-12-01.pdf](audits/QCAI-audit-2-2026-12-01.pdf) |
| 3 — MachineWallet v5 (2 Dec 2026, score 72/100, 5 findings: none exploitable — operator actions are gated by ML-DSA-87 signatures, not `msg.sender`; 0.8 checked math; checked token returns; see [audits/README.md](audits/README.md)) | [audits/QCAI-audit-3-v5-2026-12-02.pdf](audits/QCAI-audit-3-v5-2026-12-02.pdf) |

Audited source: [`audits/flat/BRONT-all.flat.sol`](audits/flat/BRONT-all.flat.sol).

## QoreChain kits and features used (credited)

Only kits actually imported in this repo:

| Kit | Used for | Where |
|---|---|---|
| **qorechain-pqc**: `@qorechain/pqc` 0.2.3 | ML-DSA-87 keygen, sign and verify: role keys, VPS agents, **in-browser phone keys**, local release verification, test vectors | `packages/pq` → agents, control, web |
| **QoreChain SDK**: `@qorechain/sdk` 0.14.0 | Unified account; ML-DSA-87 key registration with proof of possession; hybrid-signed `MsgOpenEVMWindow`; **x/abstractaccount spending rules + `MsgExecuteEVM`** (rule-bound funding key) | `scripts/src/lib/chain.ts`, `scripts/src/spending-rules.ts`, control, agents |
| **QoreSeal**: `@qorechain/qoreseal` 0.1.0 | ML-KEM-1024 envelopes: sealed fixes to machines, sealed incident reports to the insurer + auditor; `MsgRegisterKEMKey` | agents, `scripts/src/maker/publish-fix.ts`, control, web |
| **Rollup Development Kit**: `@qorechain/rdk` 0.9.0 | bront-1: create, bond, deposit, post, plan + submit batches (ML-DSA-87 anchors), settlement receipts, withdrawals, fraud proofs, Cross-VM precompile status | `apps/rollup`, agents |
| **QoreChain SDK (EVM)**: `@qorechain/evm` 0.14.0 | EVM window status, refusal classification, qor1↔0x | relayer, scripts |
| **QoreScan**: `@qorechain/qorescan` 0.1.0 (CLI, run via npx) | CycloneDX CBOM of the deployment | [evidence/cbom.json](evidence/cbom.json) |

QoreChain network features:
- `pqcVerify` precompile (every signed action)
- `pqcKeyStatus` precompile (machine passports show each machine's native-account key status; Phase 0 probe)
- the Cross-VM bridge precompile (0x…0901) into the governance-allowlisted Native journal
- the native KEM key registry (`MsgRegisterKEMKey`)
- the x/rdk rollup module (bront-1) and x/abstractaccount spending rules
- EVM authorisation windows with `allowedTargets`
- hybrid ML-DSA-87 native transactions
- faucet and fUSD
- the QCAI contract auditor

Other code and patterns used (credited):
- **OpenZeppelin Contracts 5.6.1** (MIT, audited): `WebAuthn` + `P256` for passkey verification, vendored in `contracts/lib/openzeppelin-contracts`.
- **Official QoreChain workshops** ([qorechain/build-before-qday](https://github.com/qorechain/build-before-qday)): Workshop 3 Cross-VM (`qday-receipts`, the allowlisted Native contract our journal writes into) and Workshop 4 rollup (the bront-1 flow is adapted from it).

## Credits

- [Foundry](https://book.getfoundry.sh), [viem](https://viem.sh), [CosmJS](https://github.com/cosmos/cosmjs), [Next.js](https://nextjs.org) / React, [qrcode](https://github.com/soldair/node-qrcode), [Caddy](https://caddyserver.com).
- `MsgConvertCoin` encoding follows the [cosmos/evm v0.6.0 proto](https://github.com/cosmos/evm/blob/v0.6.0/proto/cosmos/evm/erc20/v1/tx.proto).
- The relayer + `pqcVerify` intent pattern is also used by fest project **RedZone** (a crash-test arena for AI robots), credited as prior art for that pattern only. No code was reused. BRONT's focus is fleet trust, firmware approval and machine payments.
- How AI was used: [AI_USAGE.md](AI_USAGE.md).

## Licence

[MIT](LICENSE)
