# Deployments (QoreChain Diana testnet)

Network: Cosmos chain id `qorechain-diana`, EVM chain id 9800. Explorer: https://explore.qore.network
Cosmos tx hashes are uppercase hex (native lane); EVM tx hashes are 0x-prefixed.

## Accounts

| Role | qor1 | 0x | Notes |
|------|------|----|-------|
| Relayer / deployer (demo key, generated 2026-11-30) | `qor17pyy5awzzkdvdyug83kj3pnva2wdtmzs75m0pv` | `0xF0484a75c2159AC693883C6d28866CEA9CD5EC50` | eth_secp256k1 + ML-DSA-87, account #22465, funded from faucet by Maris |

## External contracts used

| Contract | Address | Source |
|----------|---------|--------|
| fUSD (Fest USD, 6 decimals, ERC-20) | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` | docs.qorechain.io/dashboard/faucet; verified on-chain (S2/S6 probes) |
| pqcVerify precompile | `0x0000000000000000000000000000000000000a01` | docs.qorechain.io/developer-guide/evm-precompiles |
| pqcKeyStatus precompile | `0x0000000000000000000000000000000000000a02` | same |

## Phase 0 spike transactions (2026-11-30)

| Spike | What | Tx hash | Height / block | Result |
|-------|------|---------|----------------|--------|
| S3 | MsgRegisterPQCKeyV2 (ML-DSA-87 + proof of possession), classical bootstrap | `FDB4419E8207F5031964656B11AB270E7BDCA0EF70B3B447052FF5991CEFAAFE` | 11022446 | code 0, gas 299,317 |
| S2 | MsgOpenEVMWindow unscoped (600 blocks, 10 txs, 3,000,000 uqor), hybrid | `373AFC9EC190B0F25E3FF27C2FCFF2E9482A5ED91F7535E920B88F8B917F6393` | 11022487 | code 0 |
| S2 | Deploy PQProbe → `0xd592a9d54fad6540f4103ecf11896c8755ec58bb` | `0xb0b1734abfbb4fc01198a68bd627cefb553fb8418b4115629959ebb82b924de6` | 11022494 | success, gas 463,696 |
| S2 | verifyOrRevert, valid ML-DSA sig | `0x7096c8f16ea47b183eb15cf1d00d3702920fcf48b0a2e917c3428c54462bf4df` | — | success, gas 274,800 (precompile ≈110,630 inside contract) |
| S2 | verifyOrRevert, tampered message | `0x6809574d7e8ba244fe779c6f3a1487456212334680e39d371c2f1c586614cd9b` | — | **reverted**, gas 250,336 |
| S4 | MsgOpenEVMWindow scoped `--allowed-targets` PQProbe (300 blocks, 5 txs, 2,000,000 uqor) | `91A446FC7B553FD1EA4B1D14CED8CEC1948922BFA6C31E7ED71CE3ECAA37F8FD` | 11022513 | code 0 |
| S4 | verifyOrRevert valid, inside scoped window | `0xa43ef0e3fc10d0a1dd7e4805e9dfeddc45a063491e9e0e4b0fa3c898822cd8a5` | — | success, gas 257,700 |
| S4 | verifyOrRevert tampered, inside scoped window | `0x82109166e565bd3c3b0509689bbf7bfc69b3f1bf7991cd5fa55197b1bae2b625` | — | **reverted**, gas 250,336 |
| S4 | tx to fUSD (not an allowed target) | — (refused at broadcast, never mined) | — | refused: "the window does not list 0x9714… as an allowed recipient" |
| S6 | MsgConvertCoin 1,000 fUSD bank → ERC-20 (gas 300k attempt failed out-of-gas: `1E5AC240B9100934E5CA565BE26EB49A97150C37BAA9F9DF7DAE8252D265DD6C`) | `833BC02B018BBEA41665B083D1D2D47B69B0C203EC7A6D3283531E2EFA77A222` | 11022587 | code 0, gas 443,509; ERC-20 balance 0 → 1,000,000,000 |

PQProbe is a spike contract, not part of BRONT.

## BRONT contracts

Not deployed yet (Phase 2).
