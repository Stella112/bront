# BRONT threat model

**Assets:** the right to ship firmware to a fleet; machine identities; machine funds (fUSD held in `MachineWallet`).
**Adversary:** anyone who can forge or steal **classical** (secp256k1/ECDSA) keys, which is the post-quantum threat. This adversary may also run arbitrary EVM transactions, read all chain data, and talk to the public relayer and control APIs.

## What a stolen or forged classical key can and cannot do

| Attack | Result in BRONT | Enforced by | Evidence |
|---|---|---|---|
| Push firmware with only a classical key | Refused: `NoQuorum` (activation needs 2 distinct ML-DSA-87 role approvals) | `ReleaseRegistry.activateRelease` | evidence/refusals.json, `pnpm judge` |
| Forge a role approval (role's public key + attacker signature) | Refused: `InvalidPQSignature` | `PQAuth._verifyPQ` → `pqcVerify` | same |
| Present another key as a role | Refused: `WrongKeyHash` | `PQAuth` key-hash check | `ReleaseRegistry.t.sol` |
| Roll back to an older (vulnerable) version | Refused: `VersionRollback` | `ReleaseRegistry` | evidence, tests |
| Run an unapproved build on a machine | Attestation refused: `FirmwareNotApproved`. Payment refused: `FirmwareMismatch` or `AttestationStale` | `Attestation`, `MachineWallet` | evidence, `scripts/demo/unapproved-update.sh` |
| Replay a machine's old attestation (it's public calldata) | Refused: `ChallengeUsed`. Expired challenges are refused: `ChallengeExpired` | `Attestation` | evidence, tests |
| Use a revoked machine | Refused: `MachineRevoked` | `FleetRegistry`, `MachineWallet` | evidence (phone) |
| Drain machine funds with the relayer's (classical) key | Refused: no owner withdrawal exists; `withdraw` needs the machine's own ML-DSA-87 signature. Policy changes need the operator's ML-DSA-87 signature (`InvalidPQSignature`), and payments need the machine's and a trusted provider (`ProviderNotTrusted` otherwise). The deliberately weak `ClassicalMachineWallet` *is* drained by the same key, for contrast. | `MachineWallet` | `ClassicalMachineWallet.t.sol`, evidence |
| Overspend | Refused: `OverDailyCap` (per machine, per UTC day; escrow counts) | `MachineWallet` | evidence, fuzz test |
| Pay a fake, revoked, stale or wrong-category "provider" (e.g. an attacker-controlled id) | Refused: `ProviderNotTrusted(1..6)` | `MachineWallet.providerTrust` | `Escrow.t.sol`, provider.sh evidence |
| Keep a recalled release running (fresh attestation) | Payment refused: `ReleaseRecalled`; attesting it or any version at or below the recall floor refused | `MachineWallet`, `Attestation`, `ReleaseRegistry.recallFloor` | `Recall.t.sol`, recall.sh evidence |
| Re-approve a recalled release | Refused: `RecalledForever` | `ReleaseRegistry` | `Recall.t.sol` |
| Steal escrow: fake receipt, double release, early or double reclaim | Refused: `WrongKeyHash`/`InvalidPQSignature`, `PaymentNotEscrowed`, `ReceiptWindowOpen` | `MachineWallet` | `Escrow.t.sol` |
| Push a malicious "fix" bundle | Machines refuse before install unless the envelope hash equals the on-chain FixPublished hash (2-of-3 ML-DSA-87), the maker's ML-DSA-87 signature verifies, and the bundle's manifest equals an APPROVED release. Observed live: a mismatched bundle was refused by both VPS machines. | `FixChannel`, apps/agent fix.ts | `FixChannel.t.sol`, `apps/agent/test/fix.test.ts`, BUILD_LOG |
| Read a sealed fix without being a recipient (e.g. a revoked machine) | Cannot decrypt: `NOT_A_RECIPIENT` (QoreSeal ML-KEM-1024) | QoreSeal | `fix.test.ts`, spike S9 |
| Acknowledge a fix you did not install | Refused: `WrongManifest`, `UnknownMachine`, `MachineRevoked`, `AlreadyAcked` | `FixChannel.ackFix` | `FixChannel.t.sol` |
| Replay a signed intent (same nonce) | Refused: `NonceUsed` | `PQAuth` | `PQAuth.t.sol` |
| Use an expired signed intent | Refused: `Expired` | `PQAuth` | `PQAuth.t.sol` |
| Precompile missing, failing or lying `false` | Refused: `PrecompileUnavailable` / `InvalidPQSignature` (fail closed) | `PQAuth` | `PQAuth.t.sol` (3 tests) |
| Register a key you don't hold | Refused: proof of possession is required for every key (roles, machines) | `ReleaseRegistry`, `FleetRegistry` | tests; the control service also verifies PoP before spending gas |

## The relayer

- It holds **no ML-DSA keys**, so it can't create any approval, credential, attestation or payment. It only pays gas.
- Its classical EVM key is admitted only inside a **scoped EVM authorisation window**. That window is opened by a hybrid (secp256k1 + ML-DSA-87) native-lane transaction and is limited to the BRONT contracts and fUSD, a block count, a tx count and a value cap. Outside it, the chain refuses the key.
- **Residual risk:** if the relayer's classical key and its window are both live, an attacker can spend the window's **gas budget** (submitting failing transactions) and drain the `ClassicalMachineWallet` control. They can't move BRONT funds or change BRONT state without ML-DSA signatures.
- **Public API limits:**
  - Only a machine's own signed actions (`requestChallenge`, `submitAttestation`, `payService`, `confirmDelivery`, `reclaim`, `bindKemKey`, `ackFix`) are accepted from the internet; recall, revocation, release and fix publication are local-only.
  - Forced on-chain refusals share a global hourly budget (20/hour).
  - Per-IP rate limits apply.

## The control service (demo operator console)

- Holds copies of the Bront Devices maker, auditor and operator ML-DSA-87 key files on the VPS (mode 600, never committed or printed). One person (Maris) holds all three in this demo.
- Funds each registered machine's native account once (1 test QOR) for its KEM key registration; local callers only.
- Serves sealed fix ciphertext from its vault; only recipients can open it.
- From the internet, admin actions (approve registration, revoke, approve release) need `X-Admin-Token`.
- Demo refusals are rate-limited per IP and globally, and only one action runs at a time.
- **Residual risk:** a VPS compromise exposes the demo role keys. In production each role key would live with its own organisation (maker, auditor, operator) in an HSM, and the 2-of-3 quorum means one stolen role key is not enough.

## Out of scope / not defended

- Hardware root of trust: the VPS agents attest to the hash of their own build, which a fully compromised host could lie about. See [LIMITS.md](LIMITS.md).
- The EVM transaction envelope is classical (secp256k1) on QoreChain's EVM lane by design. Protection comes from the per-action ML-DSA-87 signatures and the PQ-opened window, not from the tx signature.
- Denial of service against the public VPS endpoints beyond the rate limits.
