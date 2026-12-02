# BRONT audit summary (QoreChain QCAI)

This follows the Build Before Q-Day FAQ: reports in [`docs/audit/`](audit/), each with its date; this file maps every Stage 1 finding to what we did, and explains where BRONT calls the PQC precompile, what each call protects and which tests cover it. The full per-finding reasoning for all three audit rounds is in [`audits/README.md`](../audits/README.md). The original PDFs also stay in [`audits/`](../audits/).

| Report | Date | Source audited | Result |
|---|---|---|---|
| [Stage 1](audit/2026-12-01-QCAI-stage1.pdf) | 1 Dec 2026, 14:21 | all v3 contracts, flattened (`audits/flat/BRONT-all.flat.sol`) | 72/100, risk HIGH, 5 findings |
| [Stage 2](audit/2026-12-01-QCAI-stage2.pdf) | 1 Dec 2026, 14:36 | the same files after the Stage 1 fix, same audit setting | 72/100, risk **MEDIUM**, 5 findings (repeats; see below) |
| [Extra round: MachineWallet v5](audit/2026-12-02-QCAI-MachineWallet-v5.pdf) | 2 Dec 2026, 11:07 | MachineWallet v5 | 72/100, risk HIGH, 5 findings, none exploitable, no code change |
| [Extra round: MachineWallet v6](audit/2026-12-02-QCAI-MachineWallet-v6.pdf) | 2 Dec 2026, 16:51 | MachineWallet v6 (live), contract name "bront4" | 65/100, risk MEDIUM, 5 findings, none exploitable, no code change (see below) |

MachineWallet **v6** (`0x242F1Ee6dd0dA625405B13328C53B4B704b9Df84`, live since 2 Dec) is the wallet now in use. v6 changed only `withdraw`, which now needs the operator's ML-DSA-87 signature as well as the machine's (7 tests in `contracts/test/WalletV6.t.sol`). It was audited on 2 Dec at 16:51; its findings are answered below. The report says "Quantum Readiness: not scored for this setting". Its score (65) is lower than earlier rounds (72), with no new class of finding; the cited line numbers do not match the file exactly, as in earlier rounds.

## Stage 1 findings and what we did

| # | Finding | Outcome | Regression test / reason |
|---|---|---|---|
| 1 | Missing access control, `ReleaseRegistry.registerRoleKey` (HIGH) | False positive | Already `msg.sender == admin`, ML-DSA-87 proof of possession, one key per role, and closed for good by `lockRoles` (locked on Diana). Tests in `ReleaseRegistry.t.sol` (NotAdmin, RolesLocked). |
| 2 | Overflow in `_popcount` (MEDIUM) | False positive | The input is a `uint8` mask, so the result is at most 8; Solidity 0.8 checks arithmetic. |
| 3 | Front-running `approveRelease` (MEDIUM) | Not exploitable | The signature binds release, class, version, manifest hash, role, single-use nonce and deadline; a front-runner can only submit the same approval earlier. |
| 4 | Unbounded loop in `FixChannel.fixStats` (LOW) | **Fixed** | `publishFix` requires `1 ≤ recipientCount ≤ 256`; `ackFix` refuses acks beyond it. Tests `test_recipientCountBounds`, `test_noMoreAcksThanRecipients`, `test_fixStatsWorstCaseGas`. Redeployed as FixChannel v3.1 `0x53723a248c30deC69d53f996BD167bDA02D719F9`. |
| 5 | ERC-20 interface (INFO) | Intentional | BRONT consumes fUSD and uses a minimal interface; `_call` checks the result and reverts `TokenTransferFailed`. |

Stage 2 (same setting) dropped the risk level from HIGH to MEDIUM. Its 5 findings repeat Stage 1 items 1–5, and some cite line numbers that do not exist in the files. Each one is answered in `audits/README.md`.

## MachineWallet v6 findings (2 Dec, 16:51) and what we did

| # | Finding (severity, cited location) | Verdict | Evidence |
|---|---|---|---|
| 1 | Missing access control on critical functions (HIGH, `:200`) | **False positive (by design)** | Line 200 of `contracts/src/MachineWallet.sol` is in the constructor; the nearby externals are `deposit` (open on purpose: anyone may fund a registered machine, and the money is only credited to that machine) and `setPolicy`. BRONT authorizes by ML-DSA-87 signature, not by `msg.sender`, so anyone can relay. Every operator action (`setPolicy`, `payServiceWithOverride`, `resolveDispute`, `setVelocity`, `unfreeze`, and in v6 `withdraw`) checks a signature by the on-chain operator role key, with a single-use nonce and a deadline. An `onlyOperator` check on `msg.sender` would bring back the classical-key weakness BRONT exists to remove. |
| 2 | Potential overflow in velocity limit calculation (MEDIUM, `:252`) | **False positive** | The counter is `uint256 count = ++paymentsInHour[machineId][hour]` under `pragma solidity ^0.8.24` with no `unchecked` block, so it reverts on overflow. Each increment also needs a fresh ML-DSA-87 payment signature and nonce, and the counter resets every clock hour. The limit already exists: a payment over `maxPaymentsPerHour` freezes the machine instead of paying (`test_overLimitPaymentFreezesInsteadOfPaying`). |
| 3 | Potential race condition in payment processing (MEDIUM, `:252`) | **Not exploitable** | EVM transactions run one at a time, and each payment's checks and effects happen in one transaction. The ML-DSA-87 signature binds machine, provider, category, amount, nonce and deadline; the nonce is single use (`NonceUsed`) and `paymentId` must be new (`PaymentExists`). Two payments cannot interleave, and a copied payment cannot be replayed. |
| 4 | Unbounded loop in policy setting (LOW, `:185`) | **Accepted, low risk (same as audit #3 item 4)** | The `setPolicy` loops run over the call's own arrays, which only the operator can sign (checked before the loops). The caller pays the gas, and a too-large call just runs out of gas and reverts. No function loops over stored arrays. Lengths must match (`test_policyLengthMismatch`). No change: a bound would mean redeploying the live v6 wallet for no security gain. |
| 5 | Missing ERC-20 interface compliance (INFO, `:100`) | **Intentional** | MachineWallet is not a token; it holds fUSD. It uses a minimal interface, and `_call` checks both the call success and the returned bool (`TokenTransferFailed`). |

Tests that back these answers (`forge test --match-test 'NonOperator|policyNeedsOperator|overLimitPaymentFreezes|policyLengthMismatch|stolenMachineKeyAlone|operatorAloneCannot'`): 9 passed, 0 failed. Full suite: 192 passed, 0 failed.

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
