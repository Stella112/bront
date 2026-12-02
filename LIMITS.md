# BRONT — honest limits

- **The EVM lane is classical.** QoreChain's EVM transactions are secp256k1/EIP-155 signed by design. BRONT never claims an EVM transaction is quantum-signed. The post-quantum protection is:
  - (a) each sensitive action's own ML-DSA-87 signature, verified on-chain by `pqcVerify`;
  - (b) the relayer's EVM window, opened with a hybrid ML-DSA-87 native transaction.

  The explorer shows each BRONT tx as *"Signed with a classical key. Its use was limited in advance by a window opened with a post-quantum signature."*
- **Testnet-only precompiles.** `pqcVerify` (0x0A01) and `pqcKeyStatus` (0x0A02) are active on Diana testnet only (QoreChain docs; mainnet active list is empty). BRONT runs on testnet only.
- **No hardware root of trust.**
  - The VPS agents attest to the keccak256 of their own built `dist/` files. That's real software attestation, but a fully compromised host could forge it.
  - The phone's "firmware" is the deployed web build id, labelled as such.
  - Each VPS machine also has an **emulated TPM** (swtpm, software, on the same VPS) that quotes PCR 16 = its running build, bound to its latest on-chain attestation. It is labelled "emulated" everywhere: it has no manufacturer certificate and a compromised host controls it, so it shows the *shape* of measured attestation, not a hardware guarantee.
  - A production deployment would use a real TPM or secure element to measure and sign the boot chain. Out of scope for this fest.
- **One person holds all three Bront Devices role keys.** Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company. Its maker, auditor and operator ML-DSA-87 keys are separate files (keys/maker/*.seed), but Maris holds all three, and copies live on the VPS for the control service. In production they'd belong to separate people or organisations (HSMs, one offline), which is what makes 2-of-3 meaningful.
- **Relayer as single sender.** One EVM account submits everything. A stolen relayer key plus an open window lets an attacker spend gas (failing txs) and drain the deliberately weak control wallet, but not BRONT funds or state (see [THREAT_MODEL.md](THREAT_MODEL.md)).
- **Refusals cost gas.** A refusal mined on-chain is charged at least half its gas limit on Diana (observed: 450,000 of 900,000), about 0.05 QOR each. Public forced refusals are capped per hour.
- **Explorer display.** explore.qore.network shows Diana only on its **Testnet** switch and finds txs only by **Cosmos** hash. A reverted EVM call shows Cosmos status "success", with the failure in the `ethereumTxFailed` event. `pnpm judge` re-derives every refusal reason from the chain.
- **Proposals are open.** Anyone can `proposeRelease`; only 2-of-3 ML-DSA-87 approvals make a release installable.
- **Sealed fixes protect confidentiality of the bundle only.** QoreSeal: "addresses, amounts, timing and sizes stay public" and envelopes are not signed (BRONT adds the maker's ML-DSA-87 signature and the on-chain 2-of-3 publishFix). The QoreSeal construction is pending external review before 1.0 (its README). A machine already holding its KEM key keeps it after revocation: it is left out of *future* envelopes, it cannot un-read an earlier one.
- **Machine KEM accounts are funded by the operator.** Each machine's native account (for `MsgRegisterKEMKey`) gets 1 test QOR from the relayer once: VPS machines locally, phones through the public API (maker-approved phone machines only, once each, capped in total). The phone's native-account mnemonic lives only in that browser's storage (testnet only).
- **Recall reasons are hashes on-chain.** The readable text is published by the maker on /maker (one demo recall text was entered in error and carries a published correction).
- **Provider receipts attest delivery, not correctness.** The paying machine checks the SHA-256 result itself; the contract records the provider's signed `resultHash` but cannot verify an arbitrary computation.
- **Escrow cap accounting is conservative.** A reclaimed payment still counts toward that day's cap.
- **bront-1 is an optimistic testnet rollup** (1-hour challenge window, based sequencing). The gateway can refuse to post a payment but cannot unpost one sent straight to the inbox; the watchtower flags it, and the trust court can slash a submitter only for the **recall** rule (revocation has no on-chain timestamp). The court checks the submitter's own signed statement; matching it to the anchored x/rdk batch is the watchtower's job. Details: [ROLLUP.md](ROLLUP.md).
- **Native spending rules cap the relayer's machine funding, not its gas.** x/abstractaccount spending rules limit a linked key's outflow (value, ERC-20), so BRONT routes machine funding through a rule-bound key; the relayer's gas is limited by its scoped EVM window instead.
- **Passkeys:** verified on-chain with OpenZeppelin's audited WebAuthn/P-256 code (Diana has no RIP-7212 precompile), so a passkey payment costs more gas. The live test on a real phone is part of the video.
- **Cross-VM journal:** Diana's CosmWasm code upload is closed (`Nobody`), so the Native-lane journal is the governance-allowlisted Workshop 3 receipt book (`qday-receipts`), written by TrustJournal through the Cross-VM bridge in the same transaction.
- **Insurer feed:** the insurer is a demo role run by the BRONT team; reports are sealed to the insurer and auditor (content private), while their existence, timing and referenced tx are public.
- **Wallet panel:** a visitor's own wallet only demonstrates the attack. On Diana an EVM tx is admitted only from an account with a registered PQC key and an open EVM window, so a plain EVM wallet is refused before execution (shown as such, with no tx hash).
- **Machine names (Handles kit):** `@qorechain/handles` 0.1.0 only resolves handles; it cannot register them, so machines have no handles.
- **Not built:** maker key rotation, recovery authority, bug-bounty escrow, per-release on-chain CBOM.
- **Gas.** A tx carrying one ML-DSA-87 signature and public key (~7.2 KB) costs ~250–300k gas on Diana (one `pqcVerify` ≈ 110k inside a contract). Machine registration carries two signatures (~575k gas).
