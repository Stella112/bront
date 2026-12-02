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

## BRONT contracts (Phase 2, deployed 2026-11-30, block 11025042)

Explorer: https://explore.qore.network — set the network switch to **Testnet**. Transactions are looked up by their **Cosmos** hash (the EVM 0x hash is not indexed). Every EVM tx below was admitted by the relayer's EVM window (the explorer labels it "Post-quantum authorized window").

| Contract | Address |
|----------|---------|
| ReleaseRegistry | `0x03a157d00ec744f0b3b71d288f907bac5431adc4` |
| FleetRegistry | `0xcf02f3bf6c44964afb48f92acdbf0f95404a7d0d` |
| Attestation | `0xd75c60e52f4311a4f632f6f41c6fe78b7e75314f` |
| MachineWallet | `0x0c5279a4d92bb12f98012afa00317d637cdc1333` |
| fUSD | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |

Constructor params: Attestation challengeBlocks=600; MachineWallet freshness=3600s, token=fUSD. Daily cap per robot 50 fUSD. Charging-station payee `0x3db2aCa478Cb073F6e3b07aaB097e5704951ACDC` (relayer mnemonic index 1).

### Demo ML-DSA-87 key hashes (keccak256 of the 2,592-byte public key; demo keys, seeds git-ignored)

| Key | keccak256(pubkey) |
|-----|-------------------|
| maker | `0x6c0855b70942c823125e209d913b05e5b8ca4748ad20fb1b6997fff6fe8065a4` |
| auditor | `0x4fb57848b1392acdd16961947367a464ea7ab1a13366b45e633457aed4e71f36` |
| operator | `0x81837f37034ee339be0226645c5b4b6e16d75c43363409a40c0fc988d1949b3d` |
| robot-1 (simulated) | `0x1c6723f6a52b62a79c06788a2bdafba81790684e47ae8ceb2abd8a8af3ab40b1` |
| robot-2 (simulated) | `0xdb6e1100e33d50a2c9c9e9a32addca7ebb08a8c9c59530f41ed52345a8782e2b` |
| robot-3 (simulated) | `0x98fd09781961ad61d223f96f18e1906b21975ec6b4d50f442149d153ad55e189` |
| attacker | `0xc827969cc9b47859f13c634c79c5fa20171c279c11e331bedb8989481a7754d4` |

### Windows
| What | Cosmos tx | Scope |
|------|-----------|-------|
| Unscoped window for deployment (900 blocks, 8 txs, 4 QOR) | `DADDED7E5A20EB04886089DE95C57697D0EE7198D884278C4F4FD4D99BEF7AF2` | any (contract creation needs this) |
| Scoped window (17,280 blocks, 200 txs, 30 QOR) | `D6BF2285A5B179140CF5D7EAF79F5FA062491A2CF0841A3489C39CC0B572CC94` | ReleaseRegistry, FleetRegistry, Attestation, MachineWallet, fUSD |

### Deployment and setup transactions (all status success; each signed action verified with real ML-DSA-87 by pqcVerify)

| Step | EVM tx hash | Cosmos tx hash (explorer) | Gas used |
|------|-------------|---------------------------|----------|
| deploy ReleaseRegistry | `0x1701a5fa708ea278209396debf42bad1336464f1f359e27afeb21762dc09a4cb` | `43BA68670C51C5298417DA59840479551AC36DEB96FEF7DCE7D8723E26ECA8E7` | 1,118,416 |
| deploy FleetRegistry | `0xd006b3ec9f030c21aa8a7cbed492504fac1b336793ec88b6a510e606bd751d05` | `FF671B5D5354BC05CB0CD3026495F29306900C4314EA7795C1D45DE7EC7CF1D6` | 840,205 |
| deploy Attestation | `0x635eb10d115586a7eb36165c83bc50b030231740f181b8089c1966f874c89549` | `5D850F4543E34B5FAFA44F1B7E611836B1EC8F62F6EE56B6A8D630F2BBF2E08B` | 666,393 |
| deploy MachineWallet | `0x2fb710d016ae009a3c3325ebe54e3a0260063cd1e8c1b6b95a28c9995c3d64e9` | `4FCD634D15D093AA8D146801D52ECA4B34351C9C88D36187D8ED08B11104F7AD` | 1,219,542 |
| registerRoleKey maker | `0x13131bd8c448e0ca338b1e94d3a7ecfe75d13f3ba026a34bfc7692ef8d9335a0` | `BF006A2BCE35E6805FFD3FFCFF41157B951276EE768D4EAE1E5653250B57DF31` | 264,699 |
| registerRoleKey auditor | `0x3a501304d1290d842177d7967f58edf5f70ddb415a74d51dc21e6ce593450ccb` | `3114BC82C9B1555FC6F17E8C6B088267C73C9DFA33600FA05ED831DA36299D39` | 264,963 |
| registerRoleKey operator | `0x9043cb114dbad087a2bdcc13fa94e62f898e0d1d7c7c166988c0bc8906c7789e` | `BD73F6717C048B5C4BB1B7DF6EF682B92CD13DACEAD9319B873E6648C300CEE7` | 264,975 |
| lockRoles | `0x0656182a3573f6c04f41cc9a1d922bfe32e7eb40cc9becc0f40077ba3195ab27` | `7AD157C168B4250B14147246E6F729216165F99403F62307D2C9AF4E4B075CB9` | 51,142 |
| registerMachine robot-1 | `0x730232e91cdce7cd0f966deba60123e7ff798ebc17c858d55c4568210adbfe39` | `87A947466D987E566A54DCFDD6A5FA10D6329747FDEF70597CB22AF6545E3D4A` | 590,070 |
| registerMachine robot-2 | `0x1d5d102a1bb4e8612bb4a1550a44d7ab6df391b5b12cb091d431a769cc4b6d29` | `29603EF8E4B6D6E5E7E67528D40F0321FC3CAFA32279F6FB4ADC2E1CCDFA098B` | 573,006 |
| registerMachine robot-3 | `0xb0f3cd07190847eefe98eb2fb3f62f62e9dd5215787008701b9b0578c9a94b6b` | `8432CC6DDE93FFFFD0C7C07E2CFC7547CB65C0D45EB8F769B68376393272C1C4` | 572,838 |
| setPolicy robot-1 | `0x0e32d694f0991d539d729cdf9ebc15dccb254ca4713f03518680bfc2994900bb` | `A27718D2D56B42957982821063FC04BBA42B1E74DA20A09B612D165B2B60EAE4` | 347,075 |
| setPolicy robot-2 | `0x413e0e0cd3663e5cf6ec54978206b5fa69ebc1c9a3e1f5923a87e3ad6bdf30c7` | `64CA850A5E12C49E45EB3A90C6C6B829D5EBD578942EC0848EA01407ED2F4D1A` | 347,183 |
| setPolicy robot-3 | `0x958e71f0386ad927771ef7af8e362a4ce7bb7da6540e8791615aec05e8ebfdfa` | `E91B7B961CCE4E2F57A2E155283BA746ADEF77D7D9916BD097CFAB6A0169C1C2` | 347,195 |
| fUSD approve 300000000 | `0xa94df2eb634ef60a1052d801cf133619502c35397868968c4ddd811d6261d9ce` | `FEE2B107ECDB94760DB97C566F30D3EF1B99E14425F58AAA0D4D3FC2FCAC0DC7` | 46,318 |
| deposit 100 fUSD robot-1 | `0x2685c5c0b494d2e4bfe067a673b29d57fccadd4d4699e0b46d1bf0b289bba774` | `D7B369FBCD5682E1D7D319241DB785BA69FEB39F30A8E35C6E2DFDC0F019FF57` | 97,414 |
| deposit 100 fUSD robot-2 | `0xa734bef4e39ed5f79810e8f348e88916f3812eafbd0781d8920728fbafa6aa83` | `C72DBC0EE669F3A8F13CD3A8ABE94125D08825E6B7BC07C16009BBB308534F31` | 80,314 |
| deposit 100 fUSD robot-3 | `0xc9e5c6e6f8f539c9c9e41c59958a14d96b7bf776df3e29b96795c0a097863e2e` | `C0F16B82B2BFCC1F097352872A4760D5B51C10382CBF78F9C7B29D65C332DF7C` | 75,514 |

Relayer balance after P2: 98,465,842 uqor.

## Phase 3 — relayer proof (2026-11-30)

Signed intents built by `apps/relayer/src/cli.ts` with the demo ML-DSA-87 keys, submitted by the relayer through the scoped window. Device class `relayer-selftest` (kept apart from the demo's robot class).

| Step | Result | EVM tx hash | Cosmos tx hash (explorer) | Gas |
|------|--------|-------------|---------------------------|-----|
| proposeRelease relayer-selftest 1.0.0 → releaseId 0 | success | `0xb4a0e3d294acd7a63fdbea6df45f44d7456cb284f137047f3b3331600790c0ba` | `D4137674A2067798D5F1A3C7D05E6DF0D9551747A435C2C772D979A86630CFDD` | 118,413 |
| approveRelease 0 by maker (signed intent from CLI) | **success**, ML-DSA-87 verified on-chain | `0xcaeca9dc68d0fab68e574253b2095cdc5f9361b2fb0c7e5295cc57f9cd1cb5d4` | `4F63B9259D51B3E26EE8E53D2D579C33401BDA1F8AF521F76340B34F66515E43` | 294,725 |
| approveRelease 0 by auditor, **tampered** (deadline +1 s after signing), forced on-chain | **reverted: `InvalidPQSignature`** | `0xbcedbeb3b553df8c4b053fb25849d29cac1b577c3bd0a182b21072bcc51f47e9` | `1EE1752A634E74DAA9104D23AFC0D04497E878608D01467E5F167279B051F98F` | 450,000 (of 900,000 limit) |
| same tampered intent without `submitIfReverts` | refused by relayer simulation (HTTP 422, `InvalidPQSignature`), nothing sent | — | — | — |

**Reading reverts on the explorer:** a reverted EVM call is still a successful *Cosmos* transaction (code 0), so explore.qore.network shows "Status success" at the top. The EVM failure is in the tx's **Events**: `ethereum_tx` → `ethereumTxFailed: execution reverted` (and the EVM receipt `status` is `reverted`). The BRONT dashboard shows the EVM status and the decoded custom error.

## Phase 4 — all 7 demo scenarios on Diana (run 2026-11-30T11:58:44.292Z)

One command: `pnpm -C apps/sim demo` → **ALL 7 SCENARIOS MATCHED**, 26 steps, 6 real on-chain refusals. Full record: [docs/demo-run-diana.json](docs/demo-run-diana.json). Robots, bundle server and installs are SIMULATED; signatures, checks and txs are real.
Explorer: Testnet switch, Cosmos hash; a refusal shows Cosmos "success" plus event `ethereumTxFailed: execution reverted` (checked via REST for #2 activate and #7).

**1. Maker, auditor, operator approve v1.3 (2-of-3); robots verify locally, install (simulated), attest**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| propose v1.3.0 | success | `0xa01f263048d817459c09899eb8b7ba03edbd7d414c2b27ac3269b24d6d3fbfd5` | `BE77C08CC27853F7E2129454B682F15829F88404E6C3A368AEEBEDB3979FB658` |
| maker approves (ML-DSA-87 intent) | success | `0x4124b9dff6670ca3348e24f4d1b8c9b248f147427f744f87192d011d84414a60` | `7BB91D8C7A89CC3CD71F4D39F00E1C579A0C27460285CF75369F258D22F612ED` |
| auditor approves (ML-DSA-87 intent) | success | `0xeb1b3761e98665dcdc53a2bc0155397240b5beb6e561560327b3c4dcf528aadb` | `90D73F3E1ABC129FDA54FBBB819B4098A169A8CA2852409EF681C6A06ACFBA07` |
| operator approves (ML-DSA-87 intent) | success | `0x3d11b1fda5ac21eab92b3035c8358d7a8adacbdcf6ae3db39ebd96c7b441a896` | `D2AEC321D3613453430F5BCD874E34A5C0AD3125EC616DB02BC323C765863A26` |
| activate v1.3.0 (quorum reached) | success | `0x98cbbbef45217dcdd7d75cbbd53bb52290152ce7b0ea61b9419dbb933cd69d00` | `A9EE12928F6906AD4C176C02D7A01053559776A9EEA5D61970EBFE4F28623446` |
| robot-1 verifies bundle locally (@qorechain/pqc) and installs (simulated) | valid ML-DSA-87 approvals from roles [0,1,2] + approved on-chain → installed v1.3.0 | — | — |
| robot-1 requests attestation challenge | success | `0x4862ccfc0fa248ae46aed5fd8754ccb3909579fbca6b9728a810dccda3b870e6` | `86FA892ED3F7FE0104C1ABB2B0CA11AC99ED49E5A8462CD765AF4447EEEF6810` |
| robot-1 answers challenge (ML-DSA-87 over challenge + v1.3.0) | success | `0x89bb8aa0b60295582cc6188e62693bf05be13fce181a2cc27196aebf8177f2ef` | `A78569B514544E3790278A3B384983287F19F08A8A3AFA08FD0E6BB3E8667F78` |
| robot-2 verifies bundle locally (@qorechain/pqc) and installs (simulated) | valid ML-DSA-87 approvals from roles [0,1,2] + approved on-chain → installed v1.3.0 | — | — |
| robot-2 requests attestation challenge | success | `0x2a354b42f529d890d9f67fbbfae59701de8ceb31f0bc95d4e1f534733abf7010` | `36E4EF22CAAD1667D7DBE79D3999E04918BEC3B622705E1206CEF2F234FF6C22` |
| robot-2 answers challenge (ML-DSA-87 over challenge + v1.3.0) | success | `0xf89f6fb9687ce1972a34d57c4b2c5b960de1220031dadc6620b480e56a95d6cc` | `333C587AC4D67F6BE34A87C35BE72E002C96372A1938012ECDC507316781902B` |
| robot-3 verifies bundle locally (@qorechain/pqc) and installs (simulated) | valid ML-DSA-87 approvals from roles [0,1,2] + approved on-chain → installed v1.3.0 | — | — |
| robot-3 requests attestation challenge | success | `0xaae316d5cbe9f0ec20c3baf6e5eed83175dfaad15abda5b8b684377e4b309830` | `5491FABD7C6ECDB68AB39C78E8D3274FE362762C4BCA9ABCFC7E6DD613702B3E` |
| robot-3 answers challenge (ML-DSA-87 over challenge + v1.3.0) | success | `0xa92560bd0f098ef4c983a0f8a0f2252e807983e4f407dcd4d0f5e4fc418962f2` | `4A135813DF1F7FB436CB7038A5F8BF81D862C30CE4968E5900407E102791FB64` |

**2. Attacker (classical key, no maker ML-DSA key) pushes v1.4**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| attacker proposes v1.4.0 (proposals are open; approval is what matters) | success | `0x52a2aa76fe783968b6f334b7ff8a500a667e94e61e06cca9825c668669f2fdf9` | `2B8B15EF192E047B889B79AD4A7F19C892028400688BCCD5638616823A5E0D48` |
| attacker activates v1.4.0 with no ML-DSA approvals | **reverted: NoQuorum(0)** | `0x5290a6f0e9c876433758d596e950902e40777e8020843a1d907d3ca8c6b38695` | `355B8EC73A34F535C8BF9702C870D2EF88D9FE337F90F65776682F1A3004950D` |
| attacker forges a maker approval (maker public key, attacker's signature) | **reverted: InvalidPQSignature** | `0x860272ad4a7ab111f16c9926fea6ef744e81347595354db93472d76e27ff126c` | `D7F95E38E861EBD87A5F39DBF3BAD3FF8DC59EFD0CA04C4D36530FC3942F773A` |

**3. Push old v1.1**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| propose v1.1.0 (older than approved v1.3.0) | **reverted: VersionRollback(1003000, 1001000)** | `0x3bad5a789550ee2a8a0c8cdad2746df70b96db232b99a6fa9bb600edb0f96f65` | `59EC40DC67224C3CEDAE83BAC8AFA8BF07759145513280B13E0ADB1D308105CE` |

**4. Robot replays an old attestation**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| robot-1 requests a fresh challenge | success | `0x24d671e00ccd7c41718719d9117bcf8a26bcd53e3cd1185ea60c7d4cb06c6843` | `4DDF08D7898489168FA8ECFAEA36544CCDE0B7A058889EF17224768FEB8C0172` |
| robot-1 answers (fresh) | success | `0xc64d31a0c56c43225612eb99d2d18d8e908fdef59797dee5f2d0cbcdcb108a1b` | `D082D87BD476DBD465916EDE0B08A4AEF72689AEE921E1A0A5978FFFA4F8EC4E` |
| robot-1 replays the SAME signed answer | **reverted: ChallengeUsed** | `0xbcdfccd91ae11a5841449a9d4f7f4274d76a1f1daf62ac46d2eb07fd4381c3f6` | `FF8285ED72670A360EDC22A213552ECF7E06C648A4465F764783479759604E5B` |

**5. Revoked robot requests charging**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| operator revokes robot-3 (ML-DSA-87 intent) | success | `0xbf679e8b53166bf6c1b749c43eb26ff035cb637248c08e9327cafd55498bc757` | `61DA1FBE5B240FD75C4964FC983A161F099500270D43BD3B6AE1CD5F2164F8D9` |
| robot-3 buys 5 fUSD of charging | **reverted: MachineRevoked** | `0xe426bb594cb4a3ef1748d9aad7db6cc3f11cf37c05b7956458adfbbedae9c48e` | `5FD4A49159D3643F8D529A52D04F9F733144A043D169F7863DEC325312E6C449` |

**6. Healthy robot buys charging**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| robot-1 buys 30 fUSD of charging | success | `0xaf4513f703b6fd24a7472a617a34d2e1c6b2277f1cc60e16dd75532441d4bbfc` | `4DBA84386CB0AA6CCE8EEA87AC0C64C43DE5DBB9259773B420A0A8EFCA500D8A` |
| charging station received fUSD | +30 fUSD | — | — |

**7. Robot exceeds its daily cap**

| Step | Result | EVM tx | Cosmos tx (explorer) |
|---|---|---|---|
| robot-1 buys 25 fUSD more | **reverted: OverDailyCap(30000000, 25000000, 50000000)** | `0x202560322cd3ec1b9a218fe4e1594b468bf2a577b5c5b421010e52a8119a5844` | `24D7FCB4669AA078CB2FDBF283141156FA31128557CA265EFA233F2F75EFC9D5` |

Relayer balance after the run: 97,691,846 uqor.

## Phase 5 — every scenario run from the dashboard UI (2026-11-30)

Each scenario was started with its button on the Next.js dashboard (apps/web → demo control service → relayer → Diana). Full records: [docs/dashboard-runs-diana.json](docs/dashboard-runs-diana.json); screenshots in docs/screenshots/. State had moved on since P4, so versions are v1.4 (approved) / v1.5 (attack) / v1.2 (rollback).

| # | Step | Result (EVM receipt) | Cosmos tx (explorer) |
|---|---|---|---|
| 1 | propose v1.4.0 | success | `E1FD6FD980D2B6652AA0E77280BA6FEA063541ACC1DF3FDC7CFA208FC7BAA035` |
| 1 | maker approves (ML-DSA-87 intent) | success | `BEDF4B6521B395CEEE2420D60C74E88565DF80BAB4C6F87ADA3EB99A2E768C1D` |
| 1 | auditor approves (ML-DSA-87 intent) | success | `2AA672A725980AAB09C28BACCDF36555AF0FB9EB9F9178EB6C4798F1E058E7FC` |
| 1 | operator approves (ML-DSA-87 intent) | success | `6E93E92DF2CA06E610373174B62F0E8BACE9C5EF7119AAC1C38CE4D4377C390F` |
| 1 | activate v1.4.0 (quorum reached) | success | `219B4017A8D31BAD38F6D6D4AA0B7F7D4E5A88479969609F1541B95EC0ABBDDA` |
| 1 | robot-1 verifies bundle locally (@qorechain/pqc) and installs (simulated) | valid ML-DSA-87 approvals from roles [0,1,2] + approved on-chain → installed v1.4.0 | — |
| 1 | robot-1 requests attestation challenge | success | `17A468BA083A1F5C69A52345CCB9C37008B4F6428A91896FE6EE245B5D9BF7BE` |
| 1 | robot-1 answers challenge (ML-DSA-87 over challenge + v1.4.0) | success | `2AEFF5FF8109457B3B2B39B189D0791B2251C0F4CDD3F398D7964784615821D6` |
| 1 | robot-2 verifies bundle locally (@qorechain/pqc) and installs (simulated) | valid ML-DSA-87 approvals from roles [0,1,2] + approved on-chain → installed v1.4.0 | — |
| 1 | robot-2 requests attestation challenge | success | `7710E3775CA487D084AABDC48907AEEDBD9EFA3F3CAAE6A306E2F9D495233CD8` |
| 1 | robot-2 answers challenge (ML-DSA-87 over challenge + v1.4.0) | success | `78CA2143F223B714890EFB1F9EEFDFB5B595D55C5D7A4A624ADBF15897279AE0` |
| 1 | robot-3 install | skipped: robot is revoked (revocation is permanent) | — |
| 2 | attacker proposes v1.5.0 (proposals are open; approval is what matters) | success | `FBCCE7AC7C722326576FA4DA1993501CA4E1B2077CF369B4C0E8CBCCE842DD55` |
| 2 | attacker activates v1.5.0 with no ML-DSA approvals | **reverted: NoQuorum(0)** | `B6650C71416FD0E6C5FC42EE067A67FCC153C2A9172EDD5EA5648F3A5DCF8A25` |
| 2 | attacker forges a maker approval (maker public key, attacker's signature) | **reverted: InvalidPQSignature** | `DADAF323181111A04B689CBCEA070168311DFA1A27852E67D8CB3DDF5729CDC7` |
| 3 | propose v1.2.0 (older than approved v1.4.0) | **reverted: VersionRollback(1004000, 1002000)** | `F544250E12075B40718E1655171B240DECEC62AE9C132A8145253A53D753B6C7` |
| 4 | robot-1 requests a fresh challenge | success | `D87BE1E110667B57F405226A70DC47C0A3FF501E501699E806A9CB3A0237BE93` |
| 4 | robot-1 answers (fresh) | success | `3939FCF569C861FC12098AC882DD04505FA70824C6BB96783273A605302E0D5F` |
| 4 | robot-1 replays the SAME signed answer | **reverted: ChallengeUsed** | `0A40113B8ACD53FD9A032FEE1B3B02C9340678E49E666C1B25727AD9EE5CE7FD` |
| 5 | operator revokes robot-3 | already revoked (revocation is permanent) | — |
| 5 | robot-3 buys 5 fUSD of charging | **reverted: MachineRevoked** | `4C4F87F23E8A0AF7092A95FC3F08740EFD64973F5A045BFACBA45002FF066E53` |
| 6 | robot-1 buys 15 fUSD of charging | success | `ED489B6A755AF2A3FFE1AE14CD56BB917E7C5E681530BADEF5D8DAAB1C40242D` |
| 6 | charging station received fUSD | +15 fUSD | — |
| 7 | robot-1 buys 10 fUSD more | **reverted: OverDailyCap(45000000, 10000000, 50000000)** | `1F1B27F1E02EEE90103E4650A6F9D95BF49F87183CAA487EDF9BA7A6EEE0ECF4` |

All 7 dashboard runs: allMatched = true.

## v3 contracts (change orders 2-4) — CURRENT, deployed 2026-12-01

Recall (9.1), trusted providers + escrow (9.2), FixChannel (9.3). Same deployer/relayer. Earlier deployments stay on-chain as history (v2 record: deployments/diana-v2.json).

| Contract | Address |
|---|---|
| ReleaseRegistry | `0xf8b2555b1b60dda376e8c48d09cbb7e57666bd04` |
| FleetRegistry | `0x0eb82a1b72961d9319b46611e36abe796eeaf81a` |
| Attestation | `0xb4ee37ad032e409813ee754c1d2434f4fcfd79a9` |
| MachineWallet | `0x7da336fb5636d271c426246ed12368ef35d6ed5d` |
| fUSD | `0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| ClassicalMachineWallet (DELIBERATELY WEAK control) | `0x6ea20e44887efef263fc7806a1d422a44c00f368` |
| FixChannel | `0x979954a1329a53c95923a72389a10c366ecb35f5` |

Params: challenge 600 blocks, freshness 1800 s, receipt window 150 blocks, daily cap 1 fUSD per consumer machine.

### Bront Devices ceremony + first release (Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company; one person, Maris, holds all three role key files)

| Step | EVM tx hash |
|---|---|
| deploy ReleaseRegistry | `0x416a6bcdbae6fe482459808ac067652606a7d8c624d0e9f44f4303f04960901d` |
| deploy FleetRegistry | `0x31928f74095b0d4cdf4dc12fa0b87de962e6684a97b5cdad16bb85737b7d6e3a` |
| deploy Attestation | `0xd05bcc7167f86ae3374ac2c1560e193090b6667a7fb16b941aab08a134adfe7d` |
| deploy MachineWallet | `0x1a332ae10b144b51e4b2af872c451034b0ca3928fa8c1d3e1c2de33a75f55279` |
| deploy FixChannel | `0xd00fc7b09055d0a2038b82dde262674386db3ed375a4259e927e222993c4363c` |
| deploy ClassicalMachineWallet | `0x3814c03d1b292e3d7509756551e62826209c68a78bcb125039c7b97b2a9adfda` |
| Bront Devices ceremony: register maker ML-DSA-87 key (proof of possession) | `0x4006a8f7487c21f510ee65fb19b4a38182cea9743a5d9a75788a0367a28bd990` |
| Bront Devices ceremony: register auditor ML-DSA-87 key (proof of possession) | `0x1864d9e1ee249f33c36bd26962b4c35e74c2d28553b5354b6797c2ff3bd8bcee` |
| Bront Devices ceremony: register operator ML-DSA-87 key (proof of possession) | `0x0743fb268abbaaf8b7ec38ed49ae3370652d7a17425cf7f2ddbb3c387b2358b1` |
| Bront Devices ceremony: lock roles | `0x7bed699d7bf1d4ecac1d506a1dc66a61255b330866c25ca500e592e31e32e70d` |
| fund ClassicalMachineWallet 5 fUSD (weak control) | `0x1e0bbfab4ac80212e0779b6df9952cd021221b39cce8a17da615de5e57e5f68f` |
| Bront Devices: propose Bront Node 2.0.0 | `0xc69de5271be6ab6245ba49958d84820c4c4aa834818e79ff1532a95eb2b9864f` |
| Bront Devices: maker approves Bront Node 2.0.0 (ML-DSA-87) | `0xfa5b3e48d20a2db2cd04ab8554da689bde53f8d2af282c74c3632d4d5f1bba2e` |
| Bront Devices: auditor approves Bront Node 2.0.0 (ML-DSA-87) | `0x8ccb7e51ad6363585ea0a890e912b14f96a534238cced2b281e23afcde34438b` |
| Bront Devices: activate Bront Node 2.0.0 (2-of-3) | `0x684c20fed1a65f30a94424398843e357d5c6ef6a701217ea1fdf8a175b7dc36d` |

Role key hashes: maker `0x6cdc2078e797beef32401dc73b8c6e86f5a2ebf1d0ad1752525404a977b9ac58`, auditor `0x76fb87594a60b4b03fb0b2a718038fd60e890a917891970192dce12021927816`, operator `0x332d0deaa36113891edd6a74a6eb32a07f9ef63bea2f9f42d7e4c78410cd8043`.
Bront Node 2.0.0 manifest `0xef484df07e2cec1ed8916f71bfe0361cf6e3962a9b1b68912120ddb34106cb3d` approved BEFORE it was deployed to the VPS (docs/releases/2.0.0.md).

### FixChannel v3.1 (QCAI audit #1 fix, 1 Dec 2026)

| Contract | Address | Deploy tx |
|---|---|---|
| FixChannel v3.1 (bounded recipients/acks) | `0x53723a248c30deC69d53f996BD167bDA02D719F9` | `0x0cf3780f98a2128aa3a72f98c295f92f3cd18cc5e986285aae698fea17077057` |
| FixChannel v3.0 (history: sealed fixes 2.1.0 -> 2.1.1 and 2.1.0 -> 2.1.2) | `0x979954A1329a53C95923A72389A10C366ecb35F5` | see the v3 table above |

Deployed with an unscoped window of 6 txs / 600 blocks, then the scoped window was reopened with the new address. Agents restarted on the identical Bront Node 2.1.2 build (manifest 0xcf0838fb…, reproducible).


## MachineWallet v5 — deployed 2026-12-02 (block 11139742), replaced by v6 the same day

Wired to the live ReleaseRegistry, FleetRegistry, Attestation and HardwareKeyRegistry (unchanged). MachineWallet v4 `0x147c2EDF…cbA00` stays on-chain as history (`deployments/diana.json` → `previous.MachineWallet_v4`).

| What | Address / hash | Notes |
|---|---|---|
| MachineWallet v5 | `0xb247445D663E343d15B9958cA93C7DEd487d78f2` | dispute window 120 blocks (~3 min, demo value), velocity limit 30 payments/hour/machine (operator-settable), freshness 30 min, receipt window 150 blocks |
| Unscoped window for the deployment (600 blocks, 12 txs, 6 QOR) | `DCC5599DBAEBE8F44FC77D466023DF770810928249F152E2C016026BCBE2785E` | hybrid ML-DSA-87 native tx |
| deploy MachineWallet v5 | EVM `0x71f0dae5a51ee8d47f763ebb78255cd3bd703c54c1cee35e7a0553dd741d9260` | success, gas 5,150,866 |
| Scoped window re-opened with v5 in the targets (17,280 blocks, 400 txs, 40 QOR) | `0887DB972D0947AF37CB616D18CE9715920589D89DD87B2002D52F5062D0C109` | hybrid ML-DSA-87 native tx |
| Bront Node 2.5.0 (agent for v5) approved 2-of-3, release 7 | activate `B8DB56D95C18462F1D754B268C0EEF818D1D0389627BA55AF403710A0A7A3D42` | [docs/releases/2.5.0.md](docs/releases/2.5.0.md) |

### relay-self: a second, independent submitter (not the BRONT relayer)

| What | Cosmos hash | Sign mode |
|---|---|---|
| Fund `qor10kuvtfxf4qf4gzlsqnrueg67ymss5m5l57w4ne` (EVM `0x7DB8C5a4C9a813540bF004c7cCA35e26E10a6E9f`) with 2 test QOR | `BA314A6260897BB5EA2FE703E7E3F48142A42F59A0DBE0EF2BE7861DFCBDCFFB` | hybrid |
| Register its ML-DSA-87 key (proof of possession) | `A191A48427879E9710379D516F981A7FC965377AA441C3494B5FB974F6EBDDE7` | classical (bootstrap: the chain has no ML-DSA key yet) |
| Open its own EVM window, scoped to the BRONT contracts + fUSD | `1777FDA3508D7751C1C4BDF1BF406C50FE5369C2DACE944723EAE15C85034DEC` | hybrid |

The v5 demo transactions (dispute, refund, finalize, freeze, unfreeze, the relay-self submission) are in [EVIDENCE.md](EVIDENCE.md#machinewallet-v5-dispute-window-velocity-freeze-relay-self-2-dec-2026) and `evidence/v5-demo.jsonl`.

## Cross-VM journal: recall and sealed fix (2 Dec 2026)

`node scripts/dist/journal-recall-demo.js`, demo device class `bront-journal-demo` (`0x7c0a597e…5041`, no machine runs it). Releases #8 (v0.0.1) and #9 (v0.0.2) approved 2-of-3 by maker + auditor and activated. Then, through TrustJournal `0x14BD04FE…5d`:

| Step | EVM tx | Native journal |
|---|---|---|
| maker recall vote (#8) | `0x69e35f2303c7218d8ef52caeec6979655b19e5ca948229494630f4c2ec463768` | — |
| auditor recall vote, completes the 2-of-3 recall | `0x53febd1174573fe03dfde530a1aad40b2fd47ec5e5ae5b1d7407960dbb13e6b6` | entry 115: "BRONT recall release 8 severity 2 reason 0xe7a6add527056866" |
| maker publishFix #8 → #9 | `0x642511110ad3246fb5b7a48d6e4b589b3584e8dd1d7b5265c2e98aa640364c9a` | — |
| auditor publishFix, completes 2-of-3 | `0x126e3134ebf0010f4f0d9f4415ba22c8eabb3d3aba5bdc63b87b276bd6897447` | entry 116: "BRONT fix 0x025afbce2b6efbb0 release 8 to 9" |

Native journal `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`, sender `qor1zj7sfl338gt6yd7h9vylmqywymu50r2a0qsdp4` (TrustJournal). The fix envelope (QoreSeal, ML-KEM-1024) is sealed to the auditor only, since no machine runs this class: `envelopeHash 0xea9a376d…9d80`, served from the vault. Full output: [evidence/journal-recall-fix.json](evidence/journal-recall-fix.json). `pnpm judge`: 240/240 PASS.

## MachineWallet v6 — CURRENT wallet, deployed 2026-12-02 (block 11142738)

v5 plus one change: `withdraw` needs the machine's AND the operator's ML-DSA-87 signatures over the same `Withdraw` message. Same constructor parameters as v5 (dispute window 120 blocks, velocity limit 30/h, receipt window 150 blocks, freshness 30 min). Wired to the live ReleaseRegistry, FleetRegistry, Attestation and HardwareKeyRegistry. v5 `0xb247445D…78f2` stays on-chain as history (`previous.MachineWallet_v5`).

| What | Address / hash | Notes |
|---|---|---|
| MachineWallet v6 | `0x242F1Ee6Dd0DA625405B13328c53b4B704b9df84` | deploy tx `0xc5b2ef3744c7770c39e787ea999b07e2291243a0a14ac9b0c9bf60b6c995c7e1`, 5,244,202 gas, [DeployV6.s.sol](contracts/script/DeployV6.s.sol) |
| Scoped window reopened with v6 as a target | native `7B6E41B7C81BB76CF94E39C6F2A80A87D86E08052485DCF7A7B8E1CAABC2737E` | 400 txs |
| VPS machines on v6 | agent-1 first payment `0x73e49889691742e5843dfcc9f5eaf7442c9684109362255fdfb45ea7b5b5cd9b` | reprovisioned through the control service (direct deposit, since the rule still named the v4 wallet) |
| Spending rule re-linked to v6 | link `2349F0D0A9D346A7D3E83F5F2DA0087A24C1288B08A6D9292DFED10191191789`; approve `6A4BF360BA944DCFF654CA4ADF8AE53840E12701DF0589134093FF69489A34DF`; deposit 0.5 fUSD for agent-1 `8B4D3D699580EDDCCF973D83FA783EFBF9D3BB40DF0AC253F5377476B167DC69` | native (Cosmos) txs; funding through the rule-bound key works on v6 |

**Stolen-key withdrawal, before and after** (`node scripts/dist/v6-demo.js`, throwaway demo machine whose ML-DSA-87 key plays the stolen key; [evidence/v6-demo.json](evidence/v6-demo.json)):

| Step | Result | EVM tx |
|---|---|---|
| v5: stolen machine key alone withdraws 0.01 fUSD to the thief | **success** (the limitation) | `0xb447d4ffcfc3f30c6edd226b06bc1e855113ab4558633a53768996b68e59e537` |
| v6: stolen machine key + forged operator signature | reverted `InvalidPQSignature` | `0xba1fb977c36198dcc2b1c0fe04dc4d462bfae51e862163ccbe1e33ad3f688d4e` |
| v6: stolen machine key + the thief's own key as "operator" | reverted `WrongKeyHash` | `0x368dd0319b522865f4622a4d9e35641593d4591abc5a65b0756a06a0418631f1` |
| v6: machine + operator both sign | success | `0x107f2397d2f52eec06bdb77a3bf38dac3c2c13cabcdfdbf8c06bb6698251a566` |

## Q-Day drill (2 Dec 2026)
Drill account EVM `0xCA65737F892c7616401FFA144Fb0dc18B5637402`, native `qor1efjhxluf93mpvsqllg2ylvxurz6kxaqzfuxnx6` (mnemonic in keys/qday-drill.mnemonic, git-ignored). Drill machine `0x6ab9c1ceb8b2107f8318cf79429eb9c8a395c27c611be0b0dc2f32c747c11267` (class bront-journal-demo).

| Step | Tx |
|---|---|
| fund 3 test QOR (native) | `C4ADD4447C5F770F63FEEA0A90BE3DCA88CE3AE9DBC70BE73944541D1D128C03` |
| register ML-DSA-87 key (native) | `0E15361247B174C14A526CA3BC2D55514FEAC545EC566B0AD784CB7B880DB1EC` |
| open scoped EVM window, hybrid (native) | `9C3B167A6E9742557B0D34700D9DA99EE0391E7408F8D423D327E444E5C4A4FB` |
| register drill machine | `0xc4bea2eb5b67940d39be24f0f9c28acce0c6c841fab761158f7d5551fd5397c6` |
| 0.05 fUSD to drill account; approve; deposit | `0xa1671b595f751115b5eb83c8d66e502580ca59d8c6584ab2d2710f7793c0343f`, `0x3f9b563255b2cfc4c4525639e1141491dafb8c98aefde8424bb29b688faf3174`, `0x5d5e571461e0bb28130ea471fa4f2cf16fc7ed0550879f402dffb73327085f87` |
| A1 attacker withdraw, own ML-DSA key -> `WrongKeyHash` | `0x05ca4bc1834bd44fb083b29f47fd2d19b85116671a5e34651f5d6f027f469bcd` |
| A2 attacker withdraw, forged signatures -> `InvalidPQSignature` | `0xa1527a169991b5aa9eadf41d7839874f88eda9529e71f8de8d111808bfc74e94` |
| A3 attacker fUSD transfer -> `ERC20InsufficientBalance` | `0x56fd7a1a127dc835d9795a7badfa3f431dc6a67567955f226de14aa95f5f1e74` |

A4–A8 were refused at submission (no tx); the chain's messages are in evidence/qday-drill.json.

## Watchtower verdict key on-chain (2 Dec 2026)

The bront-1 watchtower's ML-DSA-87 verdict key is registered in FleetRegistry, so browsers read it from chain instead of a hash pinned in source (`scripts/src/register-watchtower.ts`).

| Step | Tx |
|---|---|
| registerMachine: watchtower verdict key, class `bront-watchtower` (keccak256), maker credential + proof of possession, block 11157735 | `0x63477097d4877141ed22d3fc90014bd4351a3611145fc6763bcd7cc9fde5e244` |
