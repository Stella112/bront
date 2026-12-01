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

_To be run by Maris on the updated flat file; the report will be committed here and linked from the README._
