# BRONT — Machine Trust Network

**Trust is built into every machine.**

BRONT is a post-quantum trust layer for fleets of machines (robots, vehicles, devices). It's built for the **QoreChain Developer Fest ("Build Before Q-Day") — Post-Quantum dApp** category, and it's **live on QoreChain Diana testnet** (EVM chain id 9800).

> A machine may use a paid service only if, *at that moment*, it has (1) an active maker credential, (2) fresh attestation answering an on-chain challenge, (3) approved firmware, (4) a valid spending policy and (5) no revocation. Every sensitive action is signed with **ML-DSA-87** and verified **on-chain** by QoreChain's `pqcVerify` precompile.

![BRONT dashboard](docs/screenshots/dashboard-overview.jpg)

---

## The problem

Robots, vehicles and industrial devices stay in the field for 10–20 years. Their firmware updates are signed with classical keys (ECDSA/RSA) that a large quantum computer will be able to forge. NSA's **CNSA 2.0** asks for quantum-safe firmware signing *exclusively* by 2030. Today there's also **no shared, revocable record** of who may update which fleet. If a maker's key leaks, every device trusts the attacker.

## How BRONT works

| Contract | What it guarantees |
|---|---|
| **ReleaseRegistry** | A firmware release (device class, version, manifest hash) becomes installable only after **2-of-3 ML-DSA-87 approvals from distinct roles** (maker, auditor, operator). Versions only go up (no rollback). A 2-of-3 revocation cancels a release for ever. |
| **FleetRegistry** | A machine joins the fleet only with a **maker credential** (the maker's ML-DSA-87 signature over the machine id and key) plus the machine's own proof of possession. The operator can revoke a machine; revocation is permanent. |
| **Attestation** | The contract issues a **single-use, expiring challenge**. The machine answers with an ML-DSA-87 signature over the challenge and the firmware it runs, which must be approved. Replays and expired answers fail. |
| **MachineWallet** (Trust Gate) | `payService` runs the **five checks**, then pays an approved payee in **fUSD** within a **daily cap**. Each failed check is its own named error. |
| **PQAuth** (base) | key hash check → deadline → single-use nonce → `pqcVerify(pubkey, sig, message)` at `0x…0A01`. An empty precompile reply counts as a failure, never as valid. |

Every signed message is `abi.encode("BRONT", chainId, contract, TYPEHASH, …params, nonce, deadline)`. The TypeScript encoder (`packages/pq`) produces byte-identical output, proven by shared test vectors ([`EncodingParity.t.sol`](contracts/test/EncodingParity.t.sol)).

### What is post-quantum and what is not (precise)

- **The EVM transaction itself is classically signed** (secp256k1), as on every EVM chain. QoreChain's EVM lane is classical by design.
- **Each sensitive BRONT action carries its own ML-DSA-87 signature**, which the contract checks on-chain with `pqcVerify`. Without the maker's, auditor's or operator's ML-DSA key, a stolen classical key can't approve firmware, register or revoke machines, attest, or spend.
- QoreX can't sign EVM transactions yet, so a **relayer** submits these signed *intents*. The relayer holds **no ML-DSA keys** and can't forge an action. Its classical key works only inside a **scoped EVM authorisation window**: one opened by a hybrid (secp256k1 + ML-DSA-87) native-lane transaction, limited to the 4 BRONT contracts and fUSD, to a number of blocks, a number of txs and a value. The explorer shows each BRONT tx as *"Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature."*

## Architecture

```mermaid
flowchart LR
  subgraph Offchain["Off-chain (Node / TypeScript)"]
    R["3 robots<br/>(SIMULATED)<br/>ML-DSA-87 keys"]
    M["maker · auditor · operator<br/>ML-DSA-87 keys (demo)"]
    A["attacker<br/>classical key only"]
    UI["Dashboard<br/>Next.js :3000"]
    C["Demo control service<br/>:8791 (signs server-side)"]
    RL["Relayer :8790<br/>allowlist · simulate · submit"]
  end
  subgraph Diana["QoreChain Diana testnet (EVM 9800)"]
    W["Scoped EVM window<br/>(opened with ML-DSA-87)"]
    RR[ReleaseRegistry]
    FR[FleetRegistry]
    AT[Attestation]
    MW["MachineWallet<br/>(Trust Gate)"]
    P(("pqcVerify<br/>0x…0A01"))
    F[(fUSD ERC-20)]
  end
  UI --> C --> RL
  R -- signed intents --> RL
  M -- signed intents --> RL
  A -- forged / unsigned --> RL
  RL -- classical tx --> W --> RR & FR & AT & MW
  RR & FR & AT & MW -- verify ML-DSA-87 --> P
  MW -- pay within cap --> F
  R -. verify bundle locally (@qorechain/pqc) .-> RR
```

## Demo: the seven scenarios, live on Diana

`pnpm demo` runs all seven from one command, or use the dashboard buttons. **Every refusal is a mined, reverted transaction with a decoded contract error, not a UI message.** First full run (CLI, 30 Nov 2026, [full record](docs/demo-run-diana.json)): **ALL 7 SCENARIOS MATCHED — 26 steps, 6 real on-chain refusals.**

| # | Scenario | Key step | On-chain result | Explorer (Testnet) |
|---|---|---|---|---|
| 1 | Maker, auditor and operator approve v1.3 (2-of-3) | activate v1.3.0 (quorum reached) | ✅ success | [A9EE12928F…](https://explore.qore.network/tx/A9EE12928F6906AD4C176C02D7A01053559776A9EEA5D61970EBFE4F28623446) |
| 2 | Attacker with only a classical key pushes v1.4 | attacker activates v1.4.0 with no ML-DSA approvals | ⛔ **NoQuorum**(0) | [355B8EC73A…](https://explore.qore.network/tx/355B8EC73A34F535C8BF9702C870D2EF88D9FE337F90F65776682F1A3004950D) |
| 2 | Attacker with only a classical key pushes v1.4 | attacker forges a maker approval (maker public key, attacker's signature) | ⛔ **InvalidPQSignature** | [D7F95E38E8…](https://explore.qore.network/tx/D7F95E38E861EBD87A5F39DBF3BAD3FF8DC59EFD0CA04C4D36530FC3942F773A) |
| 3 | Push old v1.1 | propose v1.1.0 (older than approved v1.3.0) | ⛔ **VersionRollback**(1003000, 1001000) | [59EC40DC67…](https://explore.qore.network/tx/59EC40DC67224C3CEDAE83BAC8AFA8BF07759145513280B13E0ADB1D308105CE) |
| 4 | Robot replays an old attestation | robot-1 replays the SAME signed answer | ⛔ **ChallengeUsed** | [FF8285ED72…](https://explore.qore.network/tx/FF8285ED72670A360EDC22A213552ECF7E06C648A4465F764783479759604E5B) |
| 5 | Revoked robot requests charging | robot-3 buys 5 fUSD of charging | ⛔ **MachineRevoked** | [5FD4A49159…](https://explore.qore.network/tx/5FD4A49159D3643F8D529A52D04F9F733144A043D169F7863DEC325312E6C449) |
| 6 | Healthy robot buys charging | robot-1 buys 30 fUSD of charging | ✅ success | [4DBA84386C…](https://explore.qore.network/tx/4DBA84386CB0AA6CCE8EEA87AC0C64C43DE5DBB9259773B420A0A8EFCA500D8A) |
| 7 | Robot exceeds its daily cap | robot-1 buys 25 fUSD more | ⛔ **OverDailyCap**(30000000, 25000000, 50000000) | [24D7FCB466…](https://explore.qore.network/tx/24D7FCB4669AA078CB2FDBF283141156FA31128557CA265EFA233F2F75EFC9D5) |

Every scenario was also started from the **dashboard UI** against Diana, all outcomes as expected ([records](docs/dashboard-runs-diana.json), [screenshot](docs/screenshots/dashboard-scenario7-overcap.jpg)). All hashes are listed in [DEPLOYMENTS.md](DEPLOYMENTS.md).

**Reading a refusal on the explorer.** Open `https://explore.qore.network/tx/<Cosmos hash>` and set the explorer's network switch to **Testnet**. The explorer indexes the *Cosmos* hash (the EVM `0x` hash isn't found). A reverted EVM call is still a successful Cosmos transaction, so the header says "success". The refusal appears in the tx **Events** as `ethereumTxFailed: execution reverted`, and in the EVM receipt (`status: reverted`), which is what the dashboard shows.

## Built and live on testnet

- 4 contracts deployed and wired on Diana; roles locked with ML-DSA-87 proof-of-possession keys; 3 robots registered under a maker credential, each with an operator-signed spending policy and 100 fUSD. ([DEPLOYMENTS.md](DEPLOYMENTS.md))
- **Real ML-DSA-87** (FIPS 204) signatures, keys 2,592 B and signatures 4,627 B, verified on-chain by `pqcVerify` in every sensitive action. Measured ≈110k gas per verification inside a contract.
- 2-of-3 release approval, rollback protection, 2-of-3 revocation, maker-credentialed fleet, machine revocation, single-use expiring attestation challenges, five-check Trust Gate, per-machine daily cap, payee allowlist. **fUSD** (the fest's ERC-20) moves for real.
- Relayer with an allowlist of 10 actions, ABI-validated arguments, simulation, real on-chain refusals on request, decoded errors, and a single-sender queue. Runs inside a **scoped EVM window**, with a renewal script.
- Robot-side **local** verification of release bundles with `@qorechain/pqc` before install.
- Demo control service plus a Next.js dashboard: fleet, releases, 7 scenario buttons, explorer links.
- Relayer/deployer testnet address: **`qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv`** (`0xF0484a75c2159AC693883C6d28866CEA9CD5EC50`), ML-DSA-87 key registered with possession proven.

## Future integration (not built — labelled honestly)

- **Real devices:** hardware attestation (TPM/secure element) instead of simulated robots; real OEM bundle servers instead of a local folder.
- **QoreX signing EVM transactions directly**, removing the relayer.
- **Sealed fix channel:** patches sealed to the fleet's keys with **QoreSeal** (ML-KEM-1024), with CRA report timestamps on-chain.
- Maker key rotation and a recovery authority; bug-bounty escrow released when a fix ships.
- **QoreScan** CBOM attached to each release; a read-only MCP "fleet analyst".
- Mainnet once QoreChain activates the PQ precompiles there (today they're active on testnet only).

## Addresses (Diana testnet)

| | Address |
|---|---|
| ReleaseRegistry | `0x03a157d00ec744f0b3b71d288f907bac5431adc4` |
| FleetRegistry | `0xcf02f3bf6c44964afb48f92acdbf0f95404a7d0d` |
| Attestation | `0xd75c60e52f4311a4f632f6f41c6fe78b7e75314f` |
| MachineWallet | `0x0c5279a4d92bb12f98012afa00317d637cdc1333` |
| fUSD (fest token) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| pqcVerify / pqcKeyStatus precompiles | `0x…0A01` / `0x…0A02` |
| Relayer / deployer | `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` |

Deploy and setup tx hashes (EVM and Cosmos): [DEPLOYMENTS.md](DEPLOYMENTS.md) · machine-readable: [deployments/diana.json](deployments/diana.json).

## How to run

Requirements: Node 20+ (built with 26), pnpm 10, Foundry (built with forge 1.10.1).

```bash
pnpm install
pnpm build                                   # packages/pq, scripts, relayer, sim, web
cd contracts && forge test                   # 51 unit/E2E/parity tests (mock precompile)
BRONT_LIVE=1 forge test --match-path "test/live/*" -vv   # live checks against Diana (real precompile)
```

Running against Diana needs your own funded demo account. **Never use a personal wallet.**

```bash
cp .env.example .env                          # then fill RELAYER_MNEMONIC with a NEW demo mnemonic
node spikes/s5-relayer-account.mjs            # or generate one: creates .env mnemonic, prints qor1 address
# fund the qor1 address at https://dashboard.qorechain.io/faucet (QOR + fUSD), then:
node spikes/s3-register.mjs                   # register the account's ML-DSA-87 key (proof of possession)
node scripts/dist/keys.js                     # demo role + robot ML-DSA keys (git-ignored keys/)
node scripts/dist/window.js open 900 8 4000000     # unscoped window (needed for contract creation)
cd contracts && RELAYER_MNEMONIC="..." forge script script/Deploy.s.sol --rpc-url diana --broadcast
node scripts/dist/init-deployment.js && node scripts/dist/window.js scoped && node scripts/dist/setup.js
```

Demo, against the deployment in `deployments/diana.json`:

```bash
pnpm demo                                     # all 7 scenarios, prints tx hashes + explorer links
node scripts/dist/window.js renew             # reopen the scoped window when it runs low
pnpm relayer & pnpm control & pnpm web        # dashboard at http://localhost:3000
```

## Tests and evidence

| What | Where |
|---|---|
| Unit tests per contract (each check fails alone with its own error, cap holds across fuzzed payments, cap resets next day, replay/expiry, rollback, revocation) | `contracts/test/*.t.sol`: 51 pass |
| The 7 demo scenarios as one Foundry test | [`EndToEnd.t.sol`](contracts/test/EndToEnd.t.sol) |
| TS ↔ Solidity encoding parity with real ML-DSA-87 signatures | [`EncodingParity.t.sol`](contracts/test/EncodingParity.t.sol), [`test-vectors/actions.json`](test-vectors/actions.json) |
| Real precompile and deployed state | [`test/live/`](contracts/test/live) (`BRONT_LIVE=1`) |
| Relayer and robot bundle verification | `apps/relayer/test`, `apps/sim/test` (node:test) |
| Every on-chain claim | [DEPLOYMENTS.md](DEPLOYMENTS.md) (tx hashes) · [BUILD_LOG.md](BUILD_LOG.md) (commands and results) · [OPEN_QUESTIONS.md](OPEN_QUESTIONS.md) |
| Gas | [`contracts/gas-report.txt`](contracts/gas-report.txt) (mock precompile; real ML-DSA cost noted in the header) |

**Known limits:** robots, bundle server and installs are **simulated**. `activateRelease` and `proposeRelease` are open to anyone, but approval needs the 2-of-3 ML-DSA quorum. Each demo refusal costs real gas (~0.05 QOR). Demo keys are generated locally and git-ignored.

## Security audits (QoreChain QCAI, two-stage)

| Stage | Report |
|---|---|
| 1 — before fixes | _link to be added_ |
| 2 — after fixes | _link to be added_ |

Audited source: [`audits/flat/BRONT-all.flat.sol`](audits/flat/BRONT-all.flat.sol). Fixes are referenced in commits.

## QoreChain kits and features used (credited)

Only kits that are actually imported in this repo:

| Kit | Used for | Where |
|---|---|---|
| **qorechain-pqc** — `@qorechain/pqc` 0.2.3 | ML-DSA-87 keygen, sign, verify (roles, robots, test vectors, robot-side bundle check) | `packages/pq`, `spikes/` |
| **QoreChain SDK** — `@qorechain/sdk` 0.14.0 | Unified eth-native account, ML-DSA-87 key registration with proof of possession, hybrid-signed `MsgOpenEVMWindow` | `scripts/src/lib/chain.ts`, `spikes/` |
| **QoreChain SDK (EVM)** — `@qorechain/evm` 0.14.0 | EVM window status, refusal classification, qor1↔0x, `pqcVerify` helper | `apps/relayer`, `scripts/`, `spikes/` |

QoreChain network features: **`pqcVerify` precompile** (every signed action), **`pqcKeyStatus` precompile** (Phase 0 probe + live test), **EVM authorisation windows** with `allowedTargets`, the **faucet** and **fUSD**, and the **QCAI contract auditor**.

## Credits

- [Foundry](https://book.getfoundry.sh) (forge-std), [viem](https://viem.sh), [CosmJS](https://github.com/cosmos/cosmjs) (`@cosmjs/stargate`, `cosmjs-types`), [Next.js](https://nextjs.org) / React.
- `MsgConvertCoin` encoding follows the [cosmos/evm v0.6.0 proto](https://github.com/cosmos/evm/blob/v0.6.0/proto/cosmos/evm/erc20/v1/tx.proto).
- The relayer + `pqcVerify` intent pattern is also used by fest project **RedZone**, credited as prior art. No code was reused.
- How AI was used: [AI_USAGE.md](AI_USAGE.md).

## Licence

[MIT](LICENSE)
