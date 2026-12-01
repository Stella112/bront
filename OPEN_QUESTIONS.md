# Open questions

Differences between the build prompt and live official sources, plus facts still unconfirmed.
Source checked: https://build.qorechain.io/kits, /rules, /prizes — fetched 2026-11-30 (pages say rules "not final and may still change").

## Q1 — PQC package name (resolved, prompt corrected)
- Prompt says: `qorechain-pqc` ("confirm the exact package name in spike S1").
- Kits page says: TypeScript package is **`@qorechain/pqc` 0.2.3** (`npm install @qorechain/pqc`), repo https://github.com/qorechain/qorechain-pqc/tree/main/js. `qorechain-pqc` is the PyPI / crates.io name.
- Action: use `@qorechain/pqc` in packages/pq. S1 still must confirm the ML-DSA-87 API from the installed package's own types.

## Q2 — EVM helper kit not in prompt
- Kits page lists **`@qorechain/evm` 0.14.0** (`npm install @qorechain/evm viem`), part of the SDK. The prompt only mentions `@qorechain/sdk` and viem.
- Action: inspect its types in Phase 0; it may wrap the pqcVerify / pqcKeyStatus precompiles or window calls. Only credit it if it ends up in the code.

## Q3 — Kit verification method not published
- Prompt says "judges verify kits from the repo". Kits, rules and prizes pages describe no detection method (no badge, marker file or import rule). Only rule: kits used "must be credited in the README".
- Action: credit only kits that are real dependencies imported in code. Ask on Discord/FAQ if detection matters.

## Q4 — Licence
- Rules allow MIT **or** Apache-2.0 with a licence file. Prompt fixes MIT. No conflict; keep MIT.

## Q5 — Facts from docs.qorechain.io (read 2026-11-30). Documented, still to be proven by spikes.

### Precompiles — https://docs.qorechain.io/developer-guide/evm-precompiles
- `pqcVerify(bytes pubkey, bytes signature, bytes message) external view returns (bool valid)` at `0x0000000000000000000000000000000000000a01`. ABI-encoded input. ML-DSA-87 only, no algorithm id. Gas 25,000 + 8/byte of input. Active on testnet (diana, 9800) since 27 Oct 2026 (gov prop 21); NOT active on mainnet.
- `pqcKeyStatus(address account) external view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)` at `0x...0a02`. 2,500 gas flat. algorithmId 1 = ML-DSA-87. Docs warn: check `possessionProven`, not only `registered`.
- An inactive precompile address returns success with empty data, not a revert — hand-rolled staticcalls must check return length. (Our PQAuth must treat empty return as failure.)
- Testnet active list: `curl -s https://api-testnet.qore.host/cosmos/evm/vm/v1/params | jq .params.active_static_precompiles`.
- `precompile_input_max_bytes` 16,384 (window reference). Our verify input ≈ 2592 + 4627 + message + ABI padding ≈ 7.6 KB, under the cap.

### Sizes — /developer-guide/post-quantum-signing
- ML-DSA-87 public key **2,592 bytes**, signature **4,627 bytes**. (Prompt's "1,568" is the ML-KEM-1024 key, not relevant to signatures.)

### Endpoints — /getting-started/connecting-to-mainnet, /developer-guide/evm-development, /getting-started/wallet-setup
- Testnet EVM RPC https://evm-testnet.qore.host, REST https://api-testnet.qore.host, Cosmos RPC https://rpc-testnet.qore.host. Block time ≈ 1.3 s.
- Explorer: https://explore.qore.network
- EIP-1559 gas; 30M gas cap per EVM tx; unprotected (pre-EIP-155) txs refused.

### BIG DESIGN IMPACT — every EVM transaction needs a PQ key + open window
- `eth_sendRawTransaction` is refused (pqc codes 26/27/28) unless the sender has (1) a registered ML-DSA-87 key and (2) an open EVM authorisation window. Applies to `forge create` / `cast send` too. Reads and `eth_call` don't need it.
- Key must be `eth_secp256k1` (coin type 60).
- Register: `qorechaind tx pqc gen-key <name>` then `qorechaind tx pqc register-key-v2 dilithium5 <pubkey-hex> hybrid --pqc-key <name> --from <key> ...` (docs example uses `--chain-id qorechain-vladi`; we use `qorechain-diana`). SDK alternative: `ensurePqcRegistered` in @qorechain/sdk (TS) — to verify in Phase 0.
- Window: `qorechaind tx pqc open-evm-window <blocks> <max-txs> <max-value> [--allowed-targets 0xA,0xB] ... --generate-only > window.json` then `qorechaind tx pqc cosign window.json --pqc-key <name> ...`. Blocks 1–17,280, txs 1–1,000, up to 16 targets. A new window REPLACES the old one (that is "renew"). `--allowed-targets` refuses contract creation, so deploying needs an unscoped window first, then a scoped one for the relayer.
- Standard precompiles (0x0800 staking etc.) are deny-by-default in a window. Docs don't say whether a contract's internal call to 0x0A01 is affected → **S4 must prove it**.
- Each admitted tx uses one slot even if it reverts — every demo revert costs a window slot (fine: 1,000 max).
- `qorechaind` is **not installed** on this machine (Windows). Need a binary or the SDK route. → Needs Maris / spike.

### Faucet + fUSD — https://docs.qorechain.io/dashboard/faucet
- Sign-in required at https://dashboard.qorechain.io/faucet; paste a qor1 address. 100 QOR per claim, one claim per 24h per account and per address. Fest tokens separate: 1000 fUSD / 0.5 fETH / 0.02 fBTC.
- fUSD is ERC-20 on testnet EVM: **`0x97143B771D34ddb9130b807b135Ae675A5a963CA`, 6 decimals**. Faucet pays it as bank denom `erc20:0x9714...` — needs `MsgConvertCoin` to reach the ERC-20 balance. Docs say conversion was not tested end to end. → S6 decides fUSD vs BrontTestUSD.

### QCAI audit — https://docs.qorechain.io/dashboard/contract-auditor
- It is the dashboard "AI Audit" (Contract Auditor) at https://dashboard.qorechain.io/audit, powered by QCAIA. Paste source, click Run Security Audit. No CLI/API documented. (/qcaia itself is a Discord/Telegram Q&A bot.)
- Report at `/audits/<id>`; toggle "This report is private" off → public link. PDF export available.
- **First audit per UTC day is free**; extra testnet audits cost test QOR. Source-only (no compile), so multi-file contracts may need flattening (`forge flatten`).
- Needs Maris signed in. With the 2 Dec deadline: audit 1 by 1 Dec, audit 2 on 2 Dec, or pay test QOR for the second.

### Addresses — /getting-started/wallet-setup
- One 20-byte account has three encodings: qor1 (bech32), 0x (EVM), base58 (SVM). No worked example in docs → S5 produces one.

### Resolved by spikes (2026-11-30, see BUILD_LOG.md)
- `@qorechain/pqc` API: `mldsa87.keygen/sign/verify` — S1 PASS.
- No `qorechaind` needed: @qorechain/sdk `EthNativeSigner` + `buildRegisterPqcKeyMsg` + @qorechain/evm/window `openEvmWindowMessage` cover registration and windows.
- pqcVerify live on testnet returns true/false correctly (eth_call).
- pqcKeyStatus returns 4 values `(bool, uint8, bytes, bool)` — docs right. **@qorechain/evm `pqcKeyStatus` helper type and SDK comment list only 3 values** (no possessionProven): a kit-doc discrepancy; we decode 4 ourselves.
- fUSD ERC-20 live (6 decimals).

- S4: contract → 0x0A01 calls work inside a window scoped with allowedTargets (tested 2026-11-30).
- S6: fUSD conversion works via MsgConvertCoin (cosmos/evm v0.6.0 proto; needs ~450k gas, 300k runs out). Use fUSD.
- `@qorechain/evm` `classifyEvmWindowRejection` returns "exhausted" for an out-of-scope recipient (kit quirk, logged).

### Still unknown
- Whether evm_version above "paris" (PUSH0 etc.) is supported — paris works; not needed, stay on paris.
- Docs home says "Mainnet live · v3.1.92", footer v3.2.6, inner pages v3.2.9/v3.2.10 — version labels inconsistent; inner pages trusted.

## Q6 — Useful links confirmed
- Faucet (QOR): https://dashboard.qorechain.io/faucet
- Faucet test tokens (fUSD/fETH/fBTC): https://docs.qorechain.io/dashboard/faucet
- MCP server docs: https://docs.qorechain.io/developer-tools/mcp (`npx -y @qorechain/mcp`, read-only)
- QoreScan (stretch): `npx @qorechain/qorescan scan --network testnet --out cbom.json`
- QoreSeal (stretch): `@qorechain/qoreseal` 0.1.0
- Scaffold: `npx create-qorechain-dapp my-dapp` (0.14.0)

## Q7 — Explorer shows reverted EVM txs as "success" (found 2026-11-30, P3)
- explore.qore.network status reflects the Cosmos wrapper (code 0). EVM revert visible only as event `ethereumTxFailed: execution reverted`. Not a blocker: dashboard shows EVM receipt status + decoded error; README/video will point judges to the event. Could be reported to QoreChain as explorer feedback.

## Q8 — Change order 8.5-3: can x/abstractaccount spending rules cap the relayer's own gas account? (spike, 30 Nov 2026)
- Source: installed `@qorechain/sdk` 0.14.0 types (dist/index.d.ts: `SpendingRule`, `MsgUpdateSpendingRules`, `MsgExecuteEVM`, `fetchSpendingRules`; REST `/qorechain/abstractaccount/v1/accounts/{address}/spending_rules`, chain v3.2.5).
- Finding: a `SpendingRule` (daily/per-tx limits, allowed denoms incl. `erc20/<contract>`, `allowedEvmCalls`) bounds **linked authenticator keys** whose actions go through `MsgExecuteEVM` / `MsgExecuteCosmos` ("The relayer submits + pays fees"). It does **not** bound the account's own root-key EVM transactions (eth_sendRawTransaction), which is how BRONT's relayer submits, and fees are not counted as outflow.
- Decision: **not built** before the deadline. It would require re-routing every relayer submission through `MsgExecuteEVM` with a linked authenticator key (≈1 day). BRONT's caps stay in its own contracts (MachineWallet daily cap per machine) plus the scoped EVM window (targets, tx count, value incl. max fee). Proposed in IDEAS.md.

## Q9 — Change order 9.3: QoreSeal + KEM key registry for machines (spike S9, 1 Dec 2026) — RESOLVED
- Source: installed `@qorechain/qoreseal` 0.1.0 types (dist/envelope-*.d.ts `seal`/`open`/`sealKeysFromSeed`/`deriveSealKeys`; dist/index.d.ts `buildRegisterKemKeyMessage`, `MSG_REGISTER_KEM_KEY_TYPE_URL`; dist/network.d.ts `fetchKemKey`) + README ("The KEM key registry is available on testnet").
- Finding: seals to raw ML-KEM-1024 keys (mode "mlkem"), so recipients can come from FleetRegistry `KemKeyBound` events. `MsgRegisterKEMKey` is per native account: each machine needs its own funded account with a registered ML-DSA key (classical bootstrap `MsgRegisterPQCKeyV2`, then hybrid). spikes/s9-qoreseal.mjs PASS on both parts (tx hashes in BUILD_LOG.md).
- Decision: VPS agents derive their own native account + KEM key from a mnemonic generated on the VPS; the operator funds each account once with 1 test QOR. The phone binds its KEM key on-chain (FleetRegistry.bindKemKey) but does not register in the native KEM registry (would need a funded native account in the browser) — labelled honestly.

## Q10 — Change order 11 (bront-1 rollup): spike R1 blocked on stake (1 Dec 2026) — DECIDED: moved to Future
- Source: `@qorechain/rdk` 0.9.0 (installed in spikes/), `RestClient.getParams()` read live on Diana (spikes/r1-rdk-params.mjs), and the official Workshop 4 README (qorechain/build-before-qday workshop-4/01-rollup).
- Finding: `minStakeForRollup` = 10,000 QOR (1% burned at creation), `minSubmitterBond` = 1,000 QOR, challenge window 3,600 s; the workshop lists ~12,010 test QOR in total (stake + 1,000 sidechain slot + bond + fees) and says to ask the fest team for a testnet grant. BRONT's relayer holds ~85 QOR; the faucet gives 100 QOR/day.
- Not done: no rollup created; nothing claimed. Rollup code not started (would be built against an unproven path).
- Options for Maris: (a) request a ~12,100 test QOR grant from the fest team for a demo operator account (generated by me, never your personal wallet) — then R1–R5 + core before 2 Dec 18:00 UTC; (b) move the rollup to "Future" in the README now (11.9 cutoff rule) and spend the time on audits, dashboard and video.
- **Decision (Maris, 1 Dec 2026):** move the rollup to "Future" in the README. No rollup code is built and nothing about bront-1 is claimed; the time goes to audits, docs and the submission pack.

## Q10 update (1–2 Dec 2026) — rollup BUILT after funding
- Maris funded the demo operator account (12,500 test QOR). bront-1 was created and bonded; R1–R5 passed (see ROLLUP.md). The earlier "move to Future" decision was replaced by Maris's later decision to match the description.

## Q11 — Handles kit (change order 9.6 / description 5.7) — not built
- Source: `npm view @qorechain/handles readme` (0.1.0): "Resolve a QoreX @handle to an address … This is not a lookup client" — resolve-only, verified against a pinned registry key. No registration API for third-party accounts, so BRONT cannot give machines handles. Not built; the description says "only if it works on testnet".

## Q12 — Cross-VM journal constraints (10.5) — resolved
- Diana: `code_upload_access = Nobody` (REST /cosmwasm/wasm/v1/codes/params), and the 0x0901 bridge reaches only governance-allowlisted contracts (`getCrossVmParams`). Solution: TrustJournal writes into the allowlisted `qday-receipts` contract from the official Workshop 3 (anyone may record; the sender is the calling contract). Proven on-chain incl. atomic revert (evidence/journal-demo.json).

## Q13 — EVM fork (1 Dec 2026) — resolved
- Probed with read-only `eth_call` init code: MCOPY, PUSH0, TLOAD execute on Diana; OpenZeppelin 5.6 needs MCOPY. Contracts from v4 on are compiled for `cancun`. No RIP-7212 P-256 precompile at 0x100 (no code; a valid signature returns empty).
