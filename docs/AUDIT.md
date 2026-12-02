# BRONT audit summary (QoreChain QCAI)

This follows the Build Before Q-Day FAQ: reports in [`docs/audit/`](audit/), each with its date; this file maps every Stage 1 finding to what we did, and explains where BRONT calls the PQC precompile, what each call protects and which tests cover it. The full per-finding reasoning for all three audit rounds is in [`audits/README.md`](../audits/README.md). The original PDFs also stay in [`audits/`](../audits/).

| Report | Date | Source audited | Result |
|---|---|---|---|
| [Stage 1](audit/2026-12-01-QCAI-stage1.pdf) | 1 Dec 2026, 14:21 | all v3 contracts, flattened (`audits/flat/BRONT-all.flat.sol`) | 72/100, risk HIGH, 5 findings |
| [Stage 2](audit/2026-12-01-QCAI-stage2.pdf) | 1 Dec 2026, 14:36 | the same files after the Stage 1 fix, same audit setting | 72/100, risk **MEDIUM**, 5 findings (repeats; see below) |
| [Extra round: MachineWallet v5](audit/2026-12-02-QCAI-MachineWallet-v5.pdf) | 2 Dec 2026, 11:07 | MachineWallet v5 | 72/100, risk HIGH, 5 findings, none exploitable, no code change |

**Not yet audited:** MachineWallet **v6** (`0x242F1Ee6dd0dA625405B13328C53B4B704b9Df84`, live since 2 Dec). v6 changed only `withdraw`, which now needs the operator's ML-DSA-87 signature as well as the machine's. Its flattened source for the next QCAI run is [`audits/flat/MachineWallet-v6.flat.sol`](../audits/flat/MachineWallet-v6.flat.sol). Its 7 tests are in `contracts/test/WalletV6.t.sol`.

## Stage 1 findings and what we did

| # | Finding | Outcome | Regression test / reason |
|---|---|---|---|
| 1 | Missing access control, `ReleaseRegistry.registerRoleKey` (HIGH) | False positive | Already `msg.sender == admin`, ML-DSA-87 proof of possession, one key per role, and closed for good by `lockRoles` (locked on Diana). Tests in `ReleaseRegistry.t.sol` (NotAdmin, RolesLocked). |
| 2 | Overflow in `_popcount` (MEDIUM) | False positive | The input is a `uint8` mask, so the result is at most 8; Solidity 0.8 checks arithmetic. |
| 3 | Front-running `approveRelease` (MEDIUM) | Not exploitable | The signature binds release, class, version, manifest hash, role, single-use nonce and deadline; a front-runner can only submit the same approval earlier. |
| 4 | Unbounded loop in `FixChannel.fixStats` (LOW) | **Fixed** | `publishFix` requires `1 ≤ recipientCount ≤ 256`; `ackFix` refuses acks beyond it. Tests `test_recipientCountBounds`, `test_noMoreAcksThanRecipients`, `test_fixStatsWorstCaseGas`. Redeployed as FixChannel v3.1 `0x53723a248c30deC69d53f996BD167bDA02D719F9`. |
| 5 | ERC-20 interface (INFO) | Intentional | BRONT consumes fUSD and uses a minimal interface; `_call` checks the result and reverts `TokenTransferFailed`. |

Stage 2 (same setting) dropped the risk level from HIGH to MEDIUM. Its 5 findings repeat Stage 1 items 1–5, and some cite line numbers that do not exist in the files. Each one is answered in `audits/README.md`.

## Where BRONT calls the PQC precompile

Every check goes through one function, `PQAuth._verifyPQ` (`contracts/src/PQAuth.sol`). It:
1. checks the presented public key against the expected stored key hash (`WrongKeyHash`);
2. static-calls `pqcVerify(bytes,bytes,bytes)` at `0x…0A01`;
3. fails closed: no success, or fewer than 32 bytes returned, reverts `PrecompileUnavailable`; `false` reverts `InvalidPQSignature`.

Nonces are single use per key (`NonceUsed`) and deadlines are checked (`Expired`). Contracts never trust `msg.sender`; the EVM transaction's classical signature only pays gas.

| Contract.function | What the ML-DSA-87 check protects | Tests |
|---|---|---|
| `ReleaseRegistry.registerRoleKey` | proof of possession for the maker, auditor and operator role keys | `ReleaseRegistry.t.sol` |
| `ReleaseRegistry.approveRelease` | 2-of-3 distinct-role approval before a release is installable | `ReleaseRegistry.t.sol`, `EndToEnd.t.sol` |
| `ReleaseRegistry.revokeRelease`, `recallRelease` | cancelling a release; 2-of-3 recall | `ReleaseRegistry.t.sol`, `Recall.t.sol` |
| `FleetRegistry.registerMachine` (×2) | maker credential over machine id and key, plus the machine's proof of possession | `FleetRegistry.t.sol` |
| `FleetRegistry.revokeMachine` | operator-only revocation | `FleetRegistry.t.sol` |
| `FleetRegistry.bindKemKey` | binding the ML-KEM-1024 key to the machine identity | `FleetRegistry.t.sol`, `FixChannel.t.sol` |
| `Attestation.submitAttestation` | the machine's answer to an on-chain challenge over its firmware | `Attestation.t.sol` |
| `MachineWallet._pay` | every payment, signed by the machine key | `MachineWallet.t.sol`, `Escrow.t.sol`, `Policy.t.sol` |
| `MachineWallet.setPolicy`, `payServiceWithOverride`, `resolveDispute`, `setVelocity`, `unfreeze` | operator-only actions | `Policy.t.sol`, `WalletV5.t.sol` |
| `MachineWallet.confirmDelivery`, `dispute`, `reclaim` | the provider's delivery receipt; the payer's dispute and reclaim | `Escrow.t.sol`, `WalletV5.t.sol` |
| `MachineWallet.withdraw` (×2, v6) | machine **and** operator must both sign | `WalletV6.t.sol` (7 tests, e.g. `test_stolenMachineKeyAloneCannotWithdraw`, `test_operatorAloneCannotWithdraw`) |
| `HardwareKeyRegistry.bindHardwareKey` | binding the phone passkey to the ML-DSA identity | `Passkey.t.sol` |
| `FixChannel.publishFix`, `ackFix` | 2-of-3 sealed-fix publication; machine acknowledgement | `FixChannel.t.sol` |
| `IncidentFeed.registerInsurer`, `postIncident` | insurer registration; operator-signed incident reports | `IncidentFeed.t.sol` |
| `RollupTrustCourt.registerSubmitter`, `commitBatch` | bonded batch submitter's commitments | `RollupTrustCourt.t.sol` |

The `PQAuth.t.sol` tests check a valid signature, a tampered message, a wrong key hash, a reused nonce and an expired deadline. They also check that the precompile failing closed reverts when it returns `false`, reverts, or returns empty data (`test_emptyPrecompileReturnReverts`). Unit tests use a mock of `0x0A01` installed with `vm.etch`. `contracts/test/live/LivePrecompile.t.sol` runs against the real precompile on Diana. `pqcKeyStatus` (`0x0A02`) was probed in Phase 0 (`contracts/src/spikes/PQProbe.sol`) and is not used by the production contracts.
