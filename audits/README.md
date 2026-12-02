# BRONT security audits (QoreChain QCAI, two-stage)

Audited source: [`flat/BRONT-all.flat.sol`](flat/BRONT-all.flat.sol), a flattening of the v3 contracts (PQAuth, ReleaseRegistry, FleetRegistry, Attestation, MachineWallet, FixChannel, ClassicalMachineWallet). Audits run by Maris in the QoreChain dashboard (QCAI).

## Audit #1 — 1 Dec 2026 14:21 — [QCAI-audit-1-2026-12-01.pdf](QCAI-audit-1-2026-12-01.pdf)

Score 72/100, risk HIGH, 5 findings. Each one was checked against the code:

| # | Finding (severity, location) | Verdict | Evidence / action |
|---|---|---|---|
| 1 | Missing access control on critical functions (HIGH, `ReleaseRegistry.registerRoleKey`) | **False positive** | `registerRoleKey` already requires `msg.sender == admin`, a valid ML-DSA-87 proof of possession of the key being registered, one key per role, no duplicate keys, and refuses after `lockRoles` (roles were locked on Diana in the Bront Devices ceremony, tx `0x7bed699d…`). Tested: `ReleaseRegistry.t.sol` (NotAdmin, RolesLocked). No change. |
| 2 | Potential overflow in `_popcount` (MEDIUM) | **False positive** | The argument is a `uint8` bit mask (at most 8 set bits), so the result is ≤ 8 and fits in `uint8`; Solidity 0.8 checked arithmetic would revert rather than wrap. No change. |
| 3 | Potential front-running in `approveRelease` (MEDIUM) | **Not exploitable** | The ML-DSA-87 signature binds releaseId, device class, version, manifest hash, role, a single-use nonce and a deadline. A front-runner can only submit the same approval earlier, with the same effect; it cannot change what is approved or by whom. No change. |
| 4 | Unbounded loop in `FixChannel.fixStats` (LOW) | **Real — fixed** | `ackFix` accepted acknowledgements beyond the declared `recipientCount`, so the on-chain median sort had no bound. Fix: `publishFix` requires `1 ≤ recipientCount ≤ MAX_FIX_RECIPIENTS (256)` (`InvalidRecipientCount`) and `ackFix` refuses once every recipient has acked (`AllRecipientsAcked`). Tests: `test_recipientCountBounds`, `test_noMoreAcksThanRecipients`, `test_fixStatsWorstCaseGas` (256 acks → fixStats ≈ 300k gas). Redeployed as **FixChannel v3.1** `0x53723a248c30deC69d53f996BD167bDA02D719F9` (tx `0x0cf3780f…`); v3.0 `0x979954A1…35F5` stays on-chain as history. |
| 5 | ERC-20 interface compliance (INFO, `IERC20.sol`) | **Intentional** | BRONT uses a minimal interface for the functions it calls; `MachineWallet._call` accepts tokens that return `true` or nothing and reverts otherwise (`TokenTransferFailed`). No change. |

## Audit #2 — after fixes

1 Dec 2026 14:36 — [QCAI-audit-2-2026-12-01.pdf](QCAI-audit-2-2026-12-01.pdf). Run on the regenerated flat file (with the FixChannel fix). Score 72/100, **risk level down from HIGH to MEDIUM**, 5 findings, all re-checked against the source:

| # | Finding (severity, cited location) | Verdict | Evidence |
|---|---|---|---|
| 1 | Missing access control (HIGH, `ReleaseRegistry.sol:77`) | **False positive (repeat of #1.1)** | Line 77 of `contracts/src/ReleaseRegistry.sol` is the `ReleaseProposed` event declaration. The privileged functions (`registerRoleKey`, `lockRoles`) check `msg.sender == admin`, require ML-DSA-87 proof of possession and are permanently closed by `lockRoles` (done on Diana). `proposeRelease` is open by design: only 2-of-3 ML-DSA-87 approvals make a release installable (README, LIMITS.md). |
| 2 | Potential overflow in version comparison (MEDIUM, `:120`) | **False positive** | Line 120 is `if (version <= last) revert VersionRollback(last, version);` — a comparison of two `uint32` values, no arithmetic. |
| 3 | Race condition in release approval (MEDIUM, `:142`) | **Not applicable** | Each approval is one atomic EVM transaction. The only external call is a static call to the `pqcVerify` precompile; the nonce, role bit and event are written in the same transaction, and a second approval by the same role reverts `RoleAlreadySigned`. There is no reentrancy path and no state shared across transactions that a mutex would protect. |
| 4 | Unbounded loop in fixStats (LOW, `FixChannel.sol:230`) | **Fixed after audit #1** | The cited line does not exist (the file has 198 lines). Recipients and acks are bounded to 256; ack delays are pushed in block-time order, so the array is already sorted and the insertion sort is linear. Measured: 256 acks → ≈ 300k gas (`test_fixStatsWorstCaseGas`). |
| 5 | Missing ERC-20 interface implementation (INFO) | **Intentional** | BRONT consumes fUSD; it does not implement a token. The minimal `IERC20` lists only the functions it calls. |

No code changes after audit #2.

## Audit #3 — MachineWallet v5 — 2 Dec 2026 11:07

[QCAI-audit-3-v5-2026-12-02.pdf](QCAI-audit-3-v5-2026-12-02.pdf), contract name "brontn3", run by Maris on the v5 MachineWallet (dispute window, velocity freeze). Score 72/100, risk HIGH, 5 findings. The cited line numbers do not match `contracts/src/MachineWallet.sol` (633 lines; line 152 is an error declaration and line 101 a struct field), so each finding was checked against the function it describes:

| # | Finding (severity, cited location) | Verdict | Evidence |
|---|---|---|---|
| 1 | Missing access control on critical functions (HIGH, `:292, 314, 344`) | **False positive (by design)** | BRONT authorises by ML-DSA-87 signature, not by `msg.sender`, so that anyone can relay (relay-self). Every operator action (`setPolicy`, `payServiceWithOverride`, `resolveDispute`, `setVelocity`, `unfreeze`) checks a signature by the on-chain operator role key (`releases.roleKeyHash(OPERATOR)`), plus a single-use nonce and a deadline; machine actions check the machine's own key. An `onlyOperator` modifier on `msg.sender` would bring back the classical-key weakness BRONT exists to remove. Tests pass: `test_policyNeedsOperator`, `test_overrideSignedByNonOperatorReverts`, `test_resolveByNonOperatorReverts`, `test_setVelocityByNonOperatorReverts`, `test_unfreezeByNonOperatorReverts` (`forge test --match-test 'NonOperator\|policyNeedsOperator\|…'`: 6 passed, 0 failed). |
| 2 | Potential overflow in category spending (HIGH, `:244`) | **False positive** | `pragma solidity ^0.8.24` and no `unchecked` block anywhere in the contract: every `+=` (e.g. `spentOnDay[...] += a.amount`) reverts on overflow. SafeMath is redundant on 0.8. |
| 3 | Front-running in payment processing (MEDIUM, `:152`) | **Not exploitable** | A payment's ML-DSA-87 signature binds machine, provider, category, amount, nonce and deadline. A front-runner can only submit the same signed payment earlier, with the same result; the nonce is then used, so it cannot be replayed or changed. |
| 4 | Unbounded loop in policy setting (MEDIUM, `:101`) | **Accepted, low risk** | The loops in `setPolicy` run over the arrays in the call, which only the operator can sign (checked before the loops); the caller pays the gas, and no later function loops over stored arrays (payments read one mapping slot per check). Lengths must match (`PolicyLengthMismatch`, tested). No change. |
| 5 | Unchecked return value in token transfer (LOW, `:382`) | **False positive** | `_call` checks both the call success and the returned bool, and reverts `TokenTransferFailed` otherwise (accepts tokens that return nothing). |

No code changes after audit #3. (Later the same day v6 changed `withdraw` only, to need the operator's signature too, closing a limitation, not an audit finding; v6 `0x242F1Ee6…df84` was audited in audit #4 below.)

## Audit #4 — MachineWallet v6 — 2 Dec 2026 16:51

[QCAI-audit-4-v6-2026-12-02.pdf](QCAI-audit-4-v6-2026-12-02.pdf), contract name "bront4", run by Maris on the live v6 MachineWallet. Score 65/100, risk MEDIUM, 5 findings, none exploitable, no code change. The cited lines do not match `contracts/src/MachineWallet.sol` exactly (637 lines; line 200 is in the constructor), so each finding was checked against the function it describes:

| # | Finding (severity, cited location) | Verdict | Evidence |
|---|---|---|---|
| 1 | Missing access control on critical functions (HIGH, `:200`) | **False positive (by design)** | Line 200 of `contracts/src/MachineWallet.sol` is in the constructor; the nearby externals are `deposit` (open on purpose: anyone may fund a registered machine, and the money is only credited to that machine) and `setPolicy`. BRONT authorizes by ML-DSA-87 signature, not by `msg.sender`, so anyone can relay. Every operator action (`setPolicy`, `payServiceWithOverride`, `resolveDispute`, `setVelocity`, `unfreeze`, and in v6 `withdraw`) checks a signature by the on-chain operator role key, with a single-use nonce and a deadline. An `onlyOperator` check on `msg.sender` would bring back the classical-key weakness BRONT exists to remove. |
| 2 | Potential overflow in velocity limit calculation (MEDIUM, `:252`) | **False positive** | The counter is `uint256 count = ++paymentsInHour[machineId][hour]` under `pragma solidity ^0.8.24` with no `unchecked` block, so it reverts on overflow. Each increment also needs a fresh ML-DSA-87 payment signature and nonce, and the counter resets every clock hour. The limit already exists: a payment over `maxPaymentsPerHour` freezes the machine instead of paying (`test_overLimitPaymentFreezesInsteadOfPaying`). |
| 3 | Potential race condition in payment processing (MEDIUM, `:252`) | **Not exploitable** | EVM transactions run one at a time, and each payment's checks and effects happen in one transaction. The ML-DSA-87 signature binds machine, provider, category, amount, nonce and deadline; the nonce is single use (`NonceUsed`) and `paymentId` must be new (`PaymentExists`). Two payments cannot interleave, and a copied payment cannot be replayed. |
| 4 | Unbounded loop in policy setting (LOW, `:185`) | **Accepted, low risk (same as audit #3 item 4)** | The `setPolicy` loops run over the call's own arrays, which only the operator can sign (checked before the loops). The caller pays the gas, and a too-large call just runs out of gas and reverts. No function loops over stored arrays. Lengths must match (`test_policyLengthMismatch`). No change: a bound would mean redeploying the live v6 wallet for no security gain. |
| 5 | Missing ERC-20 interface compliance (INFO, `:100`) | **Intentional** | MachineWallet is not a token; it holds fUSD. It uses a minimal interface, and `_call` checks both the call success and the returned bool (`TokenTransferFailed`). |

Tests: `forge test --match-test 'NonOperator|policyNeedsOperator|overLimitPaymentFreezes|policyLengthMismatch|stolenMachineKeyAlone|operatorAloneCannot'` → 9 passed, 0 failed.
