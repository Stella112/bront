# BRONT — Machine Trust Network

**Trust is built into every machine.**

[![CI](https://github.com/Stella112/bront/actions/workflows/ci.yml/badge.svg)](https://github.com/Stella112/bront/actions/workflows/ci.yml)
· QoreChain Developer Fest "Build Before Q-Day" · **Post-Quantum dApp** · live on **QoreChain Diana testnet** (EVM chain id 9800)

> A machine may use a paid service only if, *right now*, it has (1) an active maker credential, (2) fresh attestation of the **exact software it runs**, (3) firmware approved by 2-of-3 roles, (4) a valid spending policy and (5) no revocation. Every sensitive action is signed with **ML-DSA-87** and verified **on-chain** by QoreChain's `pqcVerify` precompile.

## Try it in 5 minutes

1. **Open the live dashboard:** **https://bront.38-49-209-149.sslip.io/** Two real machines (edge compute nodes on a VPS) attest and pay every 15 minutes.
2. **Watch a machine live:** [/agents/1/status](https://bront.38-49-209-149.sslip.io/agents/1/status) · [/agents/2/status](https://bront.38-49-209-149.sslip.io/agents/2/status). This shows the build it runs (manifest hash), whether that build is approved on-chain, its last attestation and payment, and its last 20 tx hashes.
3. **Make your phone a machine:** open **https://bront.38-49-209-149.sslip.io/machine**. Your phone generates an ML-DSA-87 key in the browser and shows a QR code. Once the maker approves it on the dashboard, tap *Attest* and *Pay*.
4. **Trigger a refusal:** on the dashboard, press any "Try a refusal" button. Each one is a **real reverted transaction** on Diana, shown with its decoded contract error and an explorer link.
5. **Check everything yourself:** `pnpm install && pnpm build && pnpm judge`. It prints PASS/FAIL for every claim against the live chain (last run: **25/25 PASS**). Every hash is listed in [EVIDENCE.md](EVIDENCE.md).

![BRONT dashboard, live](docs/screenshots/dashboard-v2-live.jpg)

---

## The problem

Robots, vehicles and industrial devices stay in the field for 10–20 years. Their firmware updates are signed with classical keys (ECDSA/RSA) that a large quantum computer will be able to forge. NSA's **CNSA 2.0** asks for quantum-safe firmware signing *exclusively* by 2030. Today there's also **no shared, revocable record** of who may update which fleet, and no way for a service to know that the machine paying it runs approved software.

## How BRONT works

| Contract | What it guarantees |
|---|---|
| **ReleaseRegistry** | A release (device class, version, **manifest hash**) becomes installable only after **2-of-3 ML-DSA-87 approvals from distinct roles** (maker, auditor, operator). Versions only go up. A 2-of-3 revocation cancels a release forever. |
| **FleetRegistry** | A machine joins only with a **maker credential** (the maker's ML-DSA-87 signature over the machine id and key) plus the machine's own **proof of possession**. The operator can revoke a machine; revocation is permanent. |
| **Attestation** | The contract issues a **single-use, expiring challenge**. The machine answers with an ML-DSA-87 signature over the challenge, its version, and the **hash of the software it actually runs**. Both must match an approved release. Replays and expired answers fail. |
| **MachineWallet** (Trust Gate) | `payService` runs the **five checks**. The machine also signs the build it is *running*, which must equal the build it attested (`FirmwareMismatch`). Then it pays an approved payee in **fUSD** within a **daily cap**. |
| **PQAuth** (base) | key hash → deadline → single-use nonce → `pqcVerify` at `0x…0A01`. **Fail closed**: an empty, reverting or `false` precompile answer never authorises anything. |
| ClassicalMachineWallet | **Deliberately weak control** (trusts `msg.sender` only), deployed so the dashboard can show a stolen classical key draining it while BRONT refuses the same key. |

The exact signed bytes for every action are in [MESSAGE_FORMAT.md](MESSAGE_FORMAT.md). The TypeScript and Solidity encoders are proven byte-identical with real ML-DSA-87 vectors.

### Real machines

- **Two VPS agents** ([apps/agent](apps/agent)) are edge compute nodes, one process each, each with its own ML-DSA-87 key generated **on the VPS**.
  - At start-up each hashes its own built `dist/` files. That hash is its `manifestHash`, so it attests to exactly what it runs.
  - Every 15 minutes it answers a challenge, then pays a registered service provider 0.01 fUSD.
  - It also **verifies its own release locally**: it fetches the 2-of-3 approval transactions from the chain and checks every ML-DSA-87 signature with `@qorechain/pqc`.
- **Your phone** ([/machine](https://bront.38-49-209-149.sslip.io/machine)) generates an ML-DSA-87 key in the browser. Every attestation and payment is signed on the phone. Its "firmware" is the deployed web build, labelled honestly as a web build hash, not hardware.

### What is post-quantum and what is not (precise)

- **The EVM transaction itself is classically signed** (secp256k1); QoreChain's EVM lane is classical by design.
- **Each sensitive BRONT action carries its own ML-DSA-87 signature**, checked on-chain. Without the role keys and machine keys (all ML-DSA-87), a stolen classical key can't approve firmware, register or revoke machines, attest, change policies, or move funds. See [THREAT_MODEL.md](THREAT_MODEL.md).
- QoreX can't sign EVM transactions yet, so a **relayer** submits signed intents. It holds **no ML-DSA keys**. Its classical key works only inside a **scoped EVM authorisation window**, opened by a **hybrid ML-DSA-87 native transaction** and limited to the BRONT contracts and fUSD. The explorer labels each BRONT tx *"Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature."*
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

| Scenario | On-chain result | Evidence |
|---|---|---|
| Maker + auditor approve agent build v1.0.0 (2-of-3 ML-DSA-87) | approved; agents attest and pay | [EVIDENCE.md](EVIDENCE.md) |
| Agents run a build **before** it is approved | `FirmwareNotApproved` (attest), `AttestationStale` (pay) | EVIDENCE |
| **Killer demo:** ship an unapproved update (v1.1.0) to the VPS ([script](scripts/demo/unapproved-update.sh)) | attestation `FirmwareNotApproved`, payment `FirmwareMismatch` on both agents; after 2-of-3 approval they resumed **by themselves** on the next cycle. Then v1.2.0 was approved *before* deploy: zero downtime. | [EVIDENCE.md § Killer demo](EVIDENCE.md#killer-demo-an-unapproved-update-change-order-84-30-nov-2026-22022219-utc) |
| Attacker with only a classical key pushes a release | `NoQuorum`; forged maker approval `InvalidPQSignature` | EVIDENCE |
| Push an older version | `VersionRollback` | EVIDENCE |
| Replay a real attestation copied from the chain | `ChallengeUsed` | EVIDENCE |
| Operator revokes the phone; the phone pays | `MachineRevoked` | EVIDENCE, [screenshot](docs/screenshots/phone-revoked-payment-refused.jpg) |
| Machine exceeds its daily cap | `OverDailyCap` | EVIDENCE |
| Stolen classical key: weak control wallet vs BRONT | weak wallet **drained**; BRONT `InvalidPQSignature` | EVIDENCE |

**Reading a refusal on the explorer:** open `https://explore.qore.network/tx/<Cosmos hash>` and set the network switch to **Testnet**. The explorer indexes the Cosmos hash, not the EVM `0x` hash. A reverted EVM call is a successful *Cosmos* tx, so the header says "success"; the refusal is the event `ethereumTxFailed: execution reverted`. `pnpm judge` re-derives every refusal reason from the chain.

## Built and live on testnet

- **5 contracts (v2) on Diana.** Roles are registered with ML-DSA-87 proof of possession and locked. fUSD moves for real. See [deployments/diana.json](deployments/diana.json) and [DEPLOYMENTS.md](DEPLOYMENTS.md).
- **Real ML-DSA-87** (FIPS 204; 2,592-byte keys, 4,627-byte signatures) verified on-chain by `pqcVerify` in every sensitive action, about 110k gas per verification inside a contract.
- **Two VPS machine agents** running unattended under systemd: real software attestation of their own build, scheduled payments, local verification of their release approvals.
- **A phone page** where any phone becomes a machine (in-browser ML-DSA-87).
- **Relayer** through a scoped EVM window renewed every 5 h by a hybrid ML-DSA-87 native tx. Its public API accepts only machine actions, is rate-limited, and refusals stay within a capped budget.
- **Control service + dashboard:** registration queue, 2-of-3 release approval, revocation, refusal demos, and the classical-vs-BRONT panel.
- **`pnpm judge`** re-checks every claim against the chain. CI runs `forge test` and the TypeScript builds and tests on every push.
- **Relayer/deployer testnet address:** `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` (`0xF0484a75c2159AC693883C6d28866CEA9CD5EC50`), with its ML-DSA-87 key registered and possession proven.

## Future integration (not built — labelled honestly)

- **Hardware root of trust:** TPM or secure-element measured boot signing the manifest, instead of software self-hashing. See [LIMITS.md](LIMITS.md).
- **Role keys in three organisations' HSMs** instead of one demo server.
- **QoreX signing EVM transactions directly**, removing the relayer.
- **Sealed fix channel** with **QoreSeal** (ML-KEM-1024); maker key rotation and a recovery authority; bug-bounty escrow.
- **QoreScan** CBOM attached per release on-chain (today: one CBOM for the deployment, below); native x/abstractaccount spending rules under the contract caps.
- Mainnet once QoreChain activates the PQ precompiles there (testnet only today).

## Addresses (Diana testnet, v2)

| | Address |
|---|---|
| ReleaseRegistry | `0x0a6271fC11b19bE907526BA9d1432F7B18Ecb248` |
| FleetRegistry | `0x8F599D8F3AC5e778eC47fD8191Ad74feBCd7A8e9` |
| Attestation | `0x47E993e22B8F23c253DCAA5BC922984dfeED09C9` |
| MachineWallet | `0xA2Fc5a0799b89afD6062DC75c05d8b5f8D058252` |
| ClassicalMachineWallet (deliberately weak control) | `0xD85E75228f253FB952D4DDC3db91A744F5424cBD` |
| fUSD (fest token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| pqcVerify / pqcKeyStatus precompiles | `0x…0A01` / `0x…0A02` |
| Relayer / deployer | `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` |

## How to run

Requirements: Node 20+, pnpm 10, Foundry.

```bash
pnpm install && pnpm build
cd contracts && forge test                         # 61 tests (unit, fuzz, end-to-end, encoding parity)
BRONT_LIVE=1 forge test --match-path "test/live/*" # live checks against Diana's real precompile
cd .. && pnpm judge                                # every claim vs the live chain
pnpm demo                                          # trigger every refusal demo on the live deployment
```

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

## Security audits (QoreChain QCAI, two-stage)

| Stage | Report |
|---|---|
| 1 — before fixes | _link to be added_ |
| 2 — after fixes | _link to be added_ |

Audited source: [`audits/flat/BRONT-all.flat.sol`](audits/flat/BRONT-all.flat.sol).

## QoreChain kits and features used (credited)

Only kits actually imported in this repo:

| Kit | Used for | Where |
|---|---|---|
| **qorechain-pqc**: `@qorechain/pqc` 0.2.3 | ML-DSA-87 keygen, sign and verify: role keys, VPS agents, **in-browser phone keys**, local release verification, test vectors | `packages/pq` → agents, control, web |
| **QoreChain SDK**: `@qorechain/sdk` 0.14.0 | Unified account; ML-DSA-87 key registration with proof of possession; hybrid-signed `MsgOpenEVMWindow` | `scripts/src/lib/chain.ts`, control |
| **QoreChain SDK (EVM)**: `@qorechain/evm` 0.14.0 | EVM window status, refusal classification, qor1↔0x | relayer, scripts |
| **QoreScan**: `@qorechain/qorescan` 0.1.0 (CLI, run via npx) | CycloneDX CBOM of the deployment | [evidence/cbom.json](evidence/cbom.json) |

QoreChain network features:
- `pqcVerify` precompile (every signed action)
- `pqcKeyStatus` precompile (Phase 0 probe)
- EVM authorisation windows with `allowedTargets`
- hybrid ML-DSA-87 native transactions
- faucet and fUSD
- the QCAI contract auditor

## Credits

- [Foundry](https://book.getfoundry.sh), [viem](https://viem.sh), [CosmJS](https://github.com/cosmos/cosmjs), [Next.js](https://nextjs.org) / React, [qrcode](https://github.com/soldair/node-qrcode), [Caddy](https://caddyserver.com).
- `MsgConvertCoin` encoding follows the [cosmos/evm v0.6.0 proto](https://github.com/cosmos/evm/blob/v0.6.0/proto/cosmos/evm/erc20/v1/tx.proto).
- The relayer + `pqcVerify` intent pattern is also used by fest project **RedZone** (a crash-test arena for AI robots), credited as prior art for that pattern only. No code was reused. BRONT's focus is fleet trust, firmware approval and machine payments.
- How AI was used: [AI_USAGE.md](AI_USAGE.md).

## Licence

[MIT](LICENSE)
