# Ideas (out of scope until must-haves are done)

- **Native spending rules under the contract caps (change order 8.5-3, spiked 30 Nov):** make the relayer an abstract account, link a session authenticator with a `SpendingRule` (allowedEvmCalls = the 5 BRONT contracts' selectors, fUSD `erc20/0x9714…` daily limit), and submit via `MsgExecuteEVM`. Gives a second, chain-native layer under MachineWallet's caps. See OPEN_QUESTIONS Q8.

## bront-1 machine payments rollup (change order 11 — moved to Future, 1 Dec 2026)
- Why: each on-chain ML-DSA check costs ~110k gas; constant machine check-ins and payments belong in a rollup anchored to QoreChain under an ML-DSA-87 signature.
- Design: qledger-v1 optimistic rollup with based sequencing; inbox txs PAY{machineId, providerId, amount, category, nonce} and CHECKIN{machineId, releaseId, manifestHash, challengeRef}, ML-DSA signed; the submitter applies BRONT's trust rules from the v3 EVM registries at the anchor height and lists rejected PAYs with reason codes; a watchtower re-executes every batch, files qledger fraud proofs and signs a verdict per batch; providers withdraw with MsgExecuteWithdrawal.
- Blocker found in spike R1 (spikes/r1-rdk-params.mjs, @qorechain/rdk 0.9.0): minStakeForRollup 10,000 QOR, minSubmitterBond 1,000 QOR on Diana. Needs a testnet grant.

