# BRONT — honest limits

- **The EVM lane is classical.** QoreChain's EVM transactions are secp256k1/EIP-155 signed by design. BRONT never claims an EVM transaction is quantum-signed. The post-quantum protection is:
  - (a) each sensitive action's own ML-DSA-87 signature, verified on-chain by `pqcVerify`;
  - (b) the relayer's EVM window, opened with a hybrid ML-DSA-87 native transaction.

  The explorer shows each BRONT tx as *"Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature."*
- **Testnet-only precompiles.** `pqcVerify` (0x0A01) and `pqcKeyStatus` (0x0A02) are active on Diana testnet only (QoreChain docs; mainnet active list is empty). BRONT runs on testnet only.
- **No hardware root of trust.**
  - The VPS agents attest to the keccak256 of their own built `dist/` files. That's real software attestation, but a fully compromised host could forge it.
  - The phone's "firmware" is the deployed web build id, labelled as such.
  - A production deployment would use a TPM or secure element to measure and sign the boot chain. Out of scope for this fest.
- **One person holds all three Bront Devices role keys.** Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company. Its maker, auditor and operator ML-DSA-87 keys are separate files (keys/maker/*.seed), but Maris holds all three, and copies live on the VPS for the control service. In production they'd belong to separate people or organisations (HSMs, one offline), which is what makes 2-of-3 meaningful.
- **Relayer as single sender.** One EVM account submits everything. A stolen relayer key plus an open window lets an attacker spend gas (failing txs) and drain the deliberately weak control wallet, but not BRONT funds or state (see [THREAT_MODEL.md](THREAT_MODEL.md)).
- **Refusals cost gas.** A refusal mined on-chain is charged at least half its gas limit on Diana (observed: 450,000 of 900,000), about 0.05 QOR each. Public forced refusals are capped per hour.
- **Explorer display.** explore.qore.network shows Diana only on its **Testnet** switch and finds txs only by **Cosmos** hash. A reverted EVM call shows Cosmos status "success", with the failure in the `ethereumTxFailed` event. `pnpm judge` re-derives every refusal reason from the chain.
- **Proposals are open.** Anyone can `proposeRelease`; only 2-of-3 ML-DSA-87 approvals make a release installable.
- **Sealed fixes protect confidentiality of the bundle only.** QoreSeal: "addresses, amounts, timing and sizes stay public" and envelopes are not signed (BRONT adds the maker's ML-DSA-87 signature and the on-chain 2-of-3 publishFix). The QoreSeal construction is pending external review before 1.0 (its README). A machine already holding its KEM key keeps it after revocation: it is left out of *future* envelopes, it cannot un-read an earlier one.
- **Machine KEM accounts are funded by the operator.** Each VPS machine's native account (for `MsgRegisterKEMKey`) gets 1 test QOR from the relayer once. The phone binds its KEM key on-chain but is not in the native KEM registry.
- **Recall reasons are hashes on-chain.** The readable text is published by the maker on /maker (one demo recall text was entered in error and carries a published correction).
- **Provider receipts attest delivery, not correctness.** The paying machine checks the SHA-256 result itself; the contract records the provider's signed `resultHash` but cannot verify an arbitrary computation.
- **Escrow cap accounting is conservative.** A reclaimed payment still counts toward that day's cap.
- **No rollup.** The bront-1 machine payments rollup (change order 11) is Future: Diana requires a 10,000 QOR stake + 1,000 QOR bond (OPEN_QUESTIONS Q10).
- **Not built:** passkey second key, insurer feed, cross-VM journal, maker key rotation, recovery authority, bug-bounty escrow, per-release on-chain CBOM.
- **Gas.** A tx carrying one ML-DSA-87 signature and public key (~7.2 KB) costs ~250–300k gas on Diana (one `pqcVerify` ≈ 110k inside a contract). Machine registration carries two signatures (~575k gas).
