# Description v2 vs the build: what is left (2 Dec 2026, 05:00 UTC)

Every feature in description v2 is now built and on Diana testnet, including the optional ones. `pnpm judge` re-checks 177 claims against the live chain: **196/196 PASS**.

Built since the last review:
- the rollup trust court, with a slash on Diana;
- an emulated TPM, labelled as software;
- the phone in QoreChain's native KEM registry;
- the read-only MCP server;
- the dashboard on Vercel;
- the rollup machine exit;
- a wallet connect with a "try the attack" panel.

What remains are a few lines the build **cannot** make true. The chain works differently, or the line is a claim rather than a feature. Paste the right-hand text into the description:

| § | Description says | Why the build can't match it | Replace with |
|---|---|---|---|
| 6 (table) | "Native spending rules … second cap on the relayer's **gas account** (verified first)" | Verified as the description asked: QoreChain's spending rules cap a linked key's **outflow** (value, ERC-20 tokens), **not gas**. Gas is capped by the scoped EVM window instead. | "Native spending rules (x/abstractaccount): a second, chain-enforced cap on the relayer's machine funding (fUSD only, ≤ 2 per execution, ≤ 10 per day, two allowed calls); gas stays capped by the scoped EVM window" |
| 12.6 | "each on-chain post-quantum check costs about **85–90k** gas" | Measured on Diana: **about 110k gas** per `pqcVerify` inside a contract (DEPLOYMENTS.md, Phase 0). | "about 110k gas" |
| 12.6 | "Before including a payment, the batch submitter applies BRONT's trust rules … Failed payments are listed as rejected" | True for payments that go through the BRONT gateway. With based sequencing, a payment posted **straight to the inbox** still executes. | Add: "A payment posted straight to the inbox, bypassing the gateway, still executes; the watchtower flags it, and the trust court slashes the submitter if it broke the recall rule." |
| 12.6 | "Trust court: anyone can prove a batch included a payment that broke a trust rule (for example from a recalled machine)" | Built and proven. On-chain the court can only check the **recall** rule, because revocation has no on-chain timestamp. | "…a payment from a machine (or to a provider) on a release that was recalled before the batch…" |
| 5.7 / 6 | "Machine names via the Handles kit, only if it works on testnet" / "Handles kit (optional)" | Checked again on 2 Dec: `@qorechain/handles` is still only 0.1.0, which can **resolve** handles but not **register** them. The description's own condition is not met. | "Machine names via the Handles kit: checked; the kit can resolve handles but cannot register them for machines yet, so BRONT shows machine ids." (Or remove the row.) |
| 10 | "No other entry combines machine identity, multi-party release approval, live attestation, payment gating, fleet recall and sealed fixes." | A claim about other entries that we have not verified. | "We did not find another entry that combines…" |
| 12.7 | The heading "12.7 Still future" appears twice | Numbering. | Rename the second one to 12.8. |

## Already true as written (no change needed)
- **§12.3 P-256:** "P-256 precompile if QoreChain has it, otherwise an audited Solidity verifier". Diana has none, so it uses OpenZeppelin's audited WebAuthn/P-256 code.
- **§12.3 emulated TPM:** "an emulated TPM may be shown, always labelled as emulated". It runs on both VPS machines and is labelled, and `tpm-verify` gives 12/12 PASS.
- **§12.5:** "a journal contract on QoreChain's native lane". This is the governance-allowlisted Workshop 3 receipt book, written in the same transaction.
- **§5.4:** "Each machine registers an ML-KEM-1024 encryption key on QoreChain". Both VPS machines and the phone do this (phone proof: `79D82E49…`).
- **§6 MCP server:** read-only debugging. Built as `apps/mcp`, with 6 read-only tools.
- **§7 hosting:** the dashboard is on Vercel (https://bront-orpin.vercel.app); the agents, relayer, vault and timers run on the VPS.
- **§12.6 withdrawals:** providers withdraw earnings and machines exit unused balances. Both are paid on QoreChain (provider `7B6451CF…`, machine exit `7C8D7D77…`).

## Still needs Maris (not code)
- The passkey test on a real phone (§12.3, "a payment with only one signature is refused; with both, it succeeds"). It's built and covered by 10 Foundry tests with real P-256 signatures, but there's no testnet transaction from a real device yet.
- The video, QCAI audit #3/#4 on the final contracts (now including RollupTrustCourt), and the project page addresses.
