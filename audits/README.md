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
