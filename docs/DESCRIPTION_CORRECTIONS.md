# Description v2 vs the build — remaining differences (2 Dec 2026)

After the 1–2 Dec work, the build matches description v2 except for the items below. Each has replacement wording that is true today and backed by `pnpm judge` (172/172 PASS) or a file in this repo. Everything not listed here is built and on Diana testnet.

| § | Description says | Reality | Replace with |
|---|---|---|---|
| 4.4, 5.1 | "within spending policy (daily cap, approved payee)" | Built as **per-category daily cap + per-payment maximum + optional approved providers** (payees are provider machines) | "within its spending policy (per-category daily cap and per-payment maximum, approved providers)" |
| 5.4 | "Each machine registers an ML-KEM-1024 encryption key on QoreChain" | VPS machines: yes (`MsgRegisterKEMKey` + on-chain binding). Phone: binds its KEM key on-chain, but isn't in the native KEM registry. | "Each VPS machine registers an ML-KEM-1024 key in QoreChain's KEM registry and binds it to its ML-DSA identity; the phone binds its key on-chain." |
| 5.7 | "Machine names like @bront-node-1 via the Handles kit, only if it works on testnet" | `@qorechain/handles` 0.1.0 is resolve-only, so it can't register machine handles. **Not built.** | "Machine names via the Handles kit: checked — the kit resolves but cannot register handles for machines; not built." |
| 6 (table) | "Handles kit (optional)" / "MCP server — read-only debugging" | Neither is used. | Remove both rows, or mark "not used". |
| 6 (table) | "Native spending rules … second cap on the relayer's gas account" | Spending rules cap **outflow** (value, ERC-20), **not gas**; they bind a linked key, not the root key. Built as a rule-bound **funding** key. | "Native spending rules (x/abstractaccount): a second cap on the relayer's machine funding — fUSD only, ≤ 2 per execution, ≤ 10 per day, two allowed calls, enforced by the chain" |
| 7 | "dashboard on Vercel" | **Done (2 Dec):** https://bront-orpin.vercel.app (Vercel). Its `/api/*` and `/agents/*` requests proxy to the VPS, which runs the machines, relayer, control and rollup services. | No change needed. |
| 12.3 | "Verified on-chain (P-256 precompile if QoreChain has it, otherwise an audited Solidity verifier)" | Diana has **no** P-256 precompile (probed), so it's OpenZeppelin's audited Solidity verifier. Live phone test: pending. | "Verified on-chain with OpenZeppelin's audited WebAuthn/P-256 verifier (QoreChain has no P-256 precompile today)." |
| 12.3 | "an emulated TPM may be shown" | Not built (optional in the description). | Remove the sentence. |
| 12.5 | "a journal contract on QoreChain's native lane" | Diana's CosmWasm code upload is closed (`Nobody`), so the journal is the **governance-allowlisted Workshop 3 receipts contract**; BRONT's TrustJournal (EVM) writes into it atomically. | "…written to a governance-allowlisted journal contract on QoreChain's native lane (the official Workshop 3 receipt book), in the same transaction via the Cross-VM bridge…" |
| 12.6 | "each on-chain post-quantum check costs about 85–90k gas" | Measured: **about 110k gas** per `pqcVerify` inside a contract (DEPLOYMENTS.md, Phase 0). | "about 110k gas" |
| 12.6 | "Before including a payment, the batch submitter applies BRONT's trust rules … Failed payments are listed as rejected" | Correct for payments that come through the BRONT gateway. With based sequencing, a payment posted **directly** to the inbox is executed anyway; the watchtower then flags it. | Add: "A payment posted directly to the inbox, bypassing the gateway, still executes; the watchtower flags it in its signed verdict." |
| 12.6 | "Trust court (if time)" | **Not built.** | "Trust court: future." |
| 12.6 | "Withdrawals: providers withdraw earnings" | Built: a withdrawal was paid after the challenge window, and the provider posted its earnings withdrawal (paid once its batch is final). | No change needed. |
| 10 | "No other entry combines machine identity, multi-party release approval, live attestation, payment gating, fleet recall and sealed fixes." | A claim about other entries that we haven't verified. | Remove, or "We did not find another entry that combines…" |
| 12.7 | Heading "12.7 Still future" appears twice | Numbering. | Rename the second one to 12.8. |

## Built since the earlier review (now true in the description)
12.3 passkeys (contract and phone UI), 12.4 insurer feed, 12.5 cross-VM journal, 12.6 bront-1 rollup (R1–R5, gateway, watchtower), 7 Vercel hosting, 5.7 categories / per-payment max / override, 9.5 passport page, `pqcKeyStatus` use, native spending rules.
