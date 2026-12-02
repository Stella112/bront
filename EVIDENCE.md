# EVIDENCE — every claim mapped to a transaction or a file

Live network: **QoreChain Diana testnet** (EVM chain id 9800). Explorer: https://explore.qore.network. Set the network switch to **Testnet**; links use the **Cosmos** tx hash. Run `pnpm judge` to re-check everything below against the live chain (it prints PASS/FAIL and re-derives every refusal reason by replaying the tx at its parent block).

Contracts (v2): see [deployments/diana.json](deployments/diana.json) and [DEPLOYMENTS.md](DEPLOYMENTS.md).

## Category requirements (Post-Quantum dApp)

| Requirement | Evidence |
|---|---|
| **Scoped EVM window** | The relayer's window is opened by a hybrid (secp256k1 + ML-DSA-87) native tx, limited to the 5 BRONT contracts + fUSD: [`C774EFA2B8…`](https://explore.qore.network/tx/C774EFA2B8AF0A62F75D2CE5EB87C6270A8FC109C36E0BCDF32B551B037E3DEA) (400 txs, 17,280 blocks). Renewed every 5 h by a systemd timer ([scripts/vps/systemd/bront-window-renew.timer](scripts/vps/systemd/bront-window-renew.timer)). `pnpm judge` checks it's live and scoped. Out-of-scope recipients are refused at broadcast (Phase 0 spike S4, DEPLOYMENTS.md). |
| **pqcVerify used meaningfully** | Every sensitive action (role registration, release approval and revocation, machine registration and revocation, attestation, policy, payment) carries an ML-DSA-87 signature checked by `pqcVerify` in [PQAuth.sol](contracts/src/PQAuth.sol). Forged signatures are refused on-chain (`InvalidPQSignature`, below). The machine's own attestation and payment are signed on the VPS or **in the phone browser**. |
| **Two-stage QCAI audit** | audits/ — links in README "Security audits" |
| **Foundry tests** | [contracts/test](contracts/test): `forge test` → 61 passed (+3 live tests with `BRONT_LIVE=1`); CI runs them on every push — first run green ([.github/workflows/ci.yml](.github/workflows/ci.yml)). |

## Must-haves, live on Diana

| Must-have | Evidence |
|---|---|
| 1. Release Registry, 2-of-3 ML-DSA-87 | `bront-edge-node v1.0.0`: propose [`72C33CD0F0…`](https://explore.qore.network/tx/72C33CD0F00EBDC0326A211285D6EA92FB40EECF984AD67F531C9597EB2F2A29) · maker [`0922534BE5…`](https://explore.qore.network/tx/0922534BE54293ECAA8E2C80AE076141B9A77D6EE911F38D2117E17B187590ED) · auditor [`F241C31B47…`](https://explore.qore.network/tx/F241C31B474B9949968097E8818355FF96DA6537D7C85DB57CD6A62CBC47B2F5) · activate [`E500E831C6…`](https://explore.qore.network/tx/E500E831C695D269234392CEC2803255F0408E53C55BE52044E25148FCFF6E19) |
| 2. Fleet Registry, maker credential + machine PoP | agent-1 [`75CFFF9A40…`](https://explore.qore.network/tx/75CFFF9A402AC8015CB5A665FAB2EDAAFCEEA1502127FA39CF404C2AAB553743) · agent-2 [`6D67DB2A02…`](https://explore.qore.network/tx/6D67DB2A0295287101B7B079EFEC913CCDB691DC9EB28FADABE95EF4CEEFA750) · phone [`A5D595F1E4…`](https://explore.qore.network/tx/A5D595F1E41E05327C7C27E1E761388A402FF2477C430AC8814AB28B8C30AFEC); operator revokes the phone [`FA55021376…`](https://explore.qore.network/tx/FA55021376119DE27656FD18F9728F1C2B5C8712C07CD581CF7183B1C60B8D80) |
| 3. Attestation (challenge, expiry, replay) | Agents attest every 15 min (live: https://bront.38-49-209-149.sslip.io/agents/1/status). Replay refused (`ChallengeUsed`, below). |
| 4. Trust Gate + Machine Wallet | Agent payments succeed after attestation (agent-1 [`21FA40D023…`](https://explore.qore.network/tx/21FA40D0233E02899F6CF6590324EF364640394628125B8A92D4A1154B405778), agent-2 [`36537A52ED…`](https://explore.qore.network/tx/36537A52ED74440A7401F6022F874C833A7DA0B28BD1AC57575FE0A8322B3905)). The five checks and the cap refuse on-chain (below). |
| 5. Relayer through a scoped window | [apps/relayer](apps/relayer); window above. Public callers can only submit a machine's own actions. |
| 6. Real machines verify their release locally | [apps/agent](apps/agent/src/agent.ts) verifies its release's 2-of-3 ML-DSA-87 approvals from chain calldata with `@qorechain/pqc` (`/status` → `localReleaseVerification`). |
| 7. Dashboard | https://bront.38-49-209-149.sslip.io/ · phone: https://bront.38-49-209-149.sslip.io/machine |

## Every refusal is a real reverted transaction

These come from [evidence/refusals.json](evidence/refusals.json). `pnpm judge` re-derived each reason from the chain (25/25 PASS, 30 Nov 2026).

| Refusal | Contract error | Explorer (Testnet) | EVM tx |
|---|---|---|---|
| machine attests an UNAPPROVED build | `FirmwareNotApproved` | [`D978BB4D3E…`](https://explore.qore.network/tx/D978BB4D3E72803BAB7879EEA2BC065AE99A14D596027689E01CBE51F81F7F08) | `0xaddf47466ba45bec248850b464a895037342153f626ea6f42ee1a0c6abd65591` |
| machine pays without a fresh attestation | `AttestationStale` | [`60CECA4D8E…`](https://explore.qore.network/tx/60CECA4D8E6F9DA0D5B1F15AB7F6BC91D848205FB3EC07D37D59CA876D72A38F) | `0x2b623cdc4d1849f83b3110a2fe8dff1aa63b836f459b31005e102c3c58ad0344` |
| revoked machine (phone) tries to pay | `MachineRevoked` | [`75021C5DE2…`](https://explore.qore.network/tx/75021C5DE28C734C7CAC0EB3D596B795FC8275B877065AE86BFAA79A14FEEF4E) | `0x8ad8fc8a3d2349be4299e2a14a6a79ec8ae6ef1276aed5ee97aaf7a2cb4e2307` |
| attacker activates a release with a classical key only (no ML-DSA quorum) | `NoQuorum` | [`4F6018962F…`](https://explore.qore.network/tx/4F6018962F555E569FCDEF679C787FA5BC915180F0115DFCA07CAF5D176F5D55) | `0x5997ab5a3ed85a92174320161f385a61cd0817cd1fabb1e6cc4ee0cb5aa44046` |
| attacker forges a maker ML-DSA-87 approval | `InvalidPQSignature` | [`CBF5550B15…`](https://explore.qore.network/tx/CBF5550B157F065CB129D0EDBCE85D8D3C8C10976AB1747E0EE0BF277B6C6994) | `0xa50a9e9be456ae6fe91ad1751e33f53fe802cd3c31a2a58f48cbec8a80ef983f` |
| push an older version (rollback) | `VersionRollback` | [`1B8C310479…`](https://explore.qore.network/tx/1B8C31047966971759BED6F1B328B35B949D5B78E506088249EC6A3C87C78D43) | `0x08698f9e036f40ff6b7b28d784032b754a2f2bed1e3d67c02d462f297c929f33` |
| replay of a REVOKED phone's old attestation (copied from the chain) | `MachineRevoked` | [`82D1729E96…`](https://explore.qore.network/tx/82D1729E9676AA429D3C3797C422A913A001A33AEC38DE89FE52F35467C7E43B) | `0x11aba51516f56c32a3c85a71a10aa7be56e927c873aaf3bd3b4e7283818102a7` |
| machine exceeds its daily cap | `OverDailyCap` | [`594F7F9D4F…`](https://explore.qore.network/tx/594F7F9D4FEF7B141F841C9E4E9D2E24C01D5491FB6BCEA8D5609C26CD4CBDF2) | `0xd104d93781bdd7f303673e5a8361b99f801aecf9c30a0303ad10abd602458ec0` |
| stolen classical key forges the operator's ML-DSA-87 signature on BRONT | `InvalidPQSignature` | [`6B9B1DD423…`](https://explore.qore.network/tx/6B9B1DD4238A34C63F9C38E0984C248601639BF231A85107DB08CA6E426DBABF) | `0x4614fa179ecc6b1bc346957bb1a61c9bcbf01fb3da693a0bc3d7f66f3545537c` |
| replay a real attestation copied from the chain | `ChallengeUsed` | [`E7CDA1828E…`](https://explore.qore.network/tx/E7CDA1828E5CA43A6324EAF3902A7F1F3D4276A92EC47A46E81E15C80A712AD0) | `0xc1815ecbb8c9b89bf0201f5c04dd71a843ccb40711e6e122c6073c0d18549a42` |

## Classical control vs BRONT (same stolen classical key)

| | Result |
|---|---|
| `ClassicalMachineWallet` (deliberately weak, trusts msg.sender) | **drained**: [`B42F8D9FC7…`](https://explore.qore.network/tx/B42F8D9FC7F7E36DAB48D44FDF9C3A0FCBA12898A4027EF5235A202CE743410B) |
| BRONT `MachineWallet` (same key forges the operator's signature) | **refused**, `InvalidPQSignature` (table above) |

## Killer demo: an unapproved update (change order 8.4), 30 Nov 2026 22:02–22:19 UTC

`scripts/demo/unapproved-update.sh 1.1.0` shipped agent v1.1.0 (a real code change, manifest `0x08be69a1…49e7`) to the VPS **without approval**:

| Step | Result | EVM tx |
|---|---|---|
| agent-1 attests v1.1.0 | **reverted `FirmwareNotApproved`** | `0x348a8391b19b1580532a5593fd24c95ea3140a0b73c0276095aa769843d8254e` |
| agent-1 pays (running v1.1.0, attested v1.0.0) | **reverted `FirmwareMismatch`** | `0x2e883b7068ffe70a24764fbc35e1b35ccf34e85920cb8b380021f4ae58a14b9e` |
| agent-2 attests v1.1.0 | **reverted `FirmwareNotApproved`** | `0xe5fe0e391fd137903b37a56fa28d371791044099d1b43c32130c292c53debd2b` |
| agent-2 pays | **reverted `FirmwareMismatch`** | `0xa34049c08320ed68b46de11c64268544a12d8f72934ecad15007154759dd5c56` |
| maker + auditor approve v1.1.0 (2-of-3 ML-DSA-87) | success: propose [`94CCDFE811…`](https://explore.qore.network/tx/94CCDFE8110C0D424A4B0670B2BA02F0A92597537EE9DE7B87ED4F06857F1540) · maker [`610C2D9395…`](https://explore.qore.network/tx/610C2D93954D0C0A644925A32109976B0F4C4D16A59F90ACFBC226C46F1BF665) · auditor [`4646153F82…`](https://explore.qore.network/tx/4646153F82F65208B3E02F2CE9BE4B12C0A557A68C7BD877885180BA2B43B263) · activate [`AF0187361C…`](https://explore.qore.network/tx/AF0187361C74176A0E6007BA43232FFB8256C68DCBFB44929A14EB1A304A5F2A) | |
| agent-1 resumes **by itself** at its next cycle (22:18:56) | attest success, pay success | `0x970607ccd5de393ca02a11773c341ae463f008b5b1dbe23927a5fae29aeb8bed`, `0x5767e6d92fe754a72b8a331d9f5f05f8d5c3266ff4624a11abe275b45704b0cb` |
| agent-2 resumes by itself (22:18:58) | attest success, pay success | `0x5e78512dd67dafa6b5845efcb915271969712c7f809fb5988bd5de493e55a3f1`, `0x07c0c974ea59ed17fcf1714deea59aa2c633593c55b9fbe966953b4af91ab916` |

**The right way, for contrast: approve first, then deploy (zero downtime).** v1.2.0 was built locally (builds are reproducible: the local and VPS v1.1.0 manifests matched exactly), its manifest `0x0b272770…eec0` was approved 2-of-3 ([`6D7AD19567…`](https://explore.qore.network/tx/6D7AD195671A29AA2A249ABFD5C2C229FADCD0F72AC08289FC50A572B2CD54A8), [`84474B5A5C…`](https://explore.qore.network/tx/84474B5A5CFE0CC5E19D0057822115761064BD06F1C2C7FA38C9517F8FC39DBB), [`9CEF67DBA6…`](https://explore.qore.network/tx/9CEF67DBA61C6E91515C6799768AC4F64C60E3C1C5C44F0FDA5E49C6EFF73A3C), [`7F93AEE742…`](https://explore.qore.network/tx/7F93AEE74209A9B8C63BC0E4DFF91BE1087407768F20E3E6CBEBE2624FF40F23)) and then deployed. Both agents attested and paid on the first cycle (agent-1 `0xee2a8148…5fca` / `0xdc95cef8…b16a`, agent-2 `0x066ab8f6…e57a` / `0x8bdbe4f4…5a6b`), and agent-2 reported *"2-of-3 ML-DSA-87 approvals verified locally with @qorechain/pqc"* (maker + auditor, release 4).

## MachineWallet v5: dispute window, velocity freeze, relay-self (2 Dec 2026)

Wallet `0xb247445D663E343d15B9958cA93C7DEd487d78f2` (deploy `0x71f0dae5…9260`, [DEPLOYMENTS.md](DEPLOYMENTS.md#machinewallet-v5--current-wallet-deployed-2026-12-02-block-11139742)). Run with the real VPS machines on Bront Node 2.5.0 (release 7, approved 2-of-3): [scripts/demo/v5.sh](scripts/demo/v5.sh), transcript [evidence/v5-demo.jsonl](evidence/v5-demo.jsonl). Explorer: switch the network to Testnet.

| Step | Result | Tx (Cosmos hash) |
|---|---|---|
| agent-1 pays agent-2 for a job (escrow) | success | [1932F9FE…](https://explore.qore.network/tx/1932F9FEB820B53329CD6FA34AFA3C2E3A7533935C891A3E406F38EFEB9DBEDC) |
| agent-2 answers with a **deliberately wrong** result (demo flag, labelled) and signs a receipt for it | success, **held** for the dispute window (not paid) | [2324DB14…](https://explore.qore.network/tx/2324DB14ADA9BDC3596DB70160C7354571CC7DD335A960D67033086773ACFBEB) |
| agent-1 sees the SHA-256 mismatch and **disputes by itself** (ML-DSA-87) | success | [FFC3F6AA…](https://explore.qore.network/tx/FFC3F6AA443F785C1FED518460412AE43D54D58878FCF9EB4A1B480948ADDD14) |
| operator decides: **refund** agent-1 (ML-DSA-87) | success | [085CBEF9…](https://explore.qore.network/tx/085CBEF9E9690091B479ED39DD47D079835C0541B947A15D5FFE149B717B2230) |
| honest job: escrow, then receipt held | success | [43611E79…](https://explore.qore.network/tx/43611E7965166F91A5203ECE4CE95D4F992BDA3AF488BE82ABC329AC7EDC5113), [012F8128…](https://explore.qore.network/tx/012F81287B9B788B4F1D389FCE6D91B1B3663A64EBC60633E379E36FAB704F1A) |
| after 120 blocks, `finalize` pays the provider (no signature needed) | success | [5E97D93C…](https://explore.qore.network/tx/5E97D93CFA9A6B585FAB8C35432DB5B52D2D9253464A6A0ACA2A3C8278D0BFEC) |
| operator sets agent-1's velocity limit to 1 payment/hour | success | [01D4A2FD…](https://explore.qore.network/tx/01D4A2FD5689E0182A347B4AAA3EB1A73209B7B9C51B68C38AB0E2A97D904320) |
| agent-1's 4th payment this hour: **not made, machine frozen** (event `MachineFrozenByVelocity`, tx succeeds so the freeze is recorded) | success (no payment) | [5E0BDCA1…](https://explore.qore.network/tx/5E0BDCA1BBD5DA6E3DDE7642426749FE84ED7DEC27D3E7F9D057243E516EB7CF) |
| agent-1 pays while frozen | **reverted `MachineFrozen`** | [316EC30B…](https://explore.qore.network/tx/316EC30BA5F94D23A9D6FC0186810CEE4B961D1750A762D1E9C080E9A2F34A9F) |
| operator unfreezes (ML-DSA-87) | success | [62BD286F…](https://explore.qore.network/tx/62BD286FCB5CCA14FE22C30818422399E7BCB0A32F456DE66FE50DC4D4900EAA) |
| **relay-self**: the operator-signed `setVelocity` (back to default) submitted by `0x7DB8C5a4…6E9f`, **not** the BRONT relayer | success | [6B56C4A9…](https://explore.qore.network/tx/6B56C4A908696A67BB50E12D326BFC32B4B081F5FF1E1F403ED7108060609191) |
| agent-1 pays again after the unfreeze | success | [19863D42…](https://explore.qore.network/tx/19863D42A527C1A16731018E613AB8F0D14D5BC22C9E7E9256F9A9FC099F088D) |

Self-relayer setup (its own ML-DSA-87 key + its own hybrid-opened window): [evidence/self-relayer-setup.json](evidence/self-relayer-setup.json). Tests: `contracts/test/WalletV5.t.sol` (24).

## Q-Day drill: an attacker with the drill account's stolen ECDSA key (2 Dec 2026)

`node scripts/dist/qday-drill.js setup|attack` ([scripts/src/qday-drill.ts](scripts/src/qday-drill.ts)), full output in [evidence/qday-drill.json](evidence/qday-drill.json) and [evidence/qday-drill-setup.json](evidence/qday-drill-setup.json).

**Drill account** (a BRONT account set up like the relayer): EVM `0xCA65737F892c7616401FFA144Fb0dc18B5637402`, native `qor1efjhxluf93mpvsqllg2ylvxurz6kxaqzfuxnx6`. Setup: 3 test QOR from the relayer (`C4ADD444…8C03`), ML-DSA-87 key registered (`0E153612…B1EC`), EVM window opened by a hybrid tx, scoped to ReleaseRegistry, FleetRegistry, Attestation, MachineWallet v6 and fUSD (`9C3B167A…A4FB`). It then deposited all its fUSD (0.05) for a drill machine (`0x6ab9c1ce…1267`, demo class nobody runs) in MachineWallet v6.

**Attacker:** has only the drill account's secp256k1 private key (what a quantum computer would recover from its public key), plus public chain data and its own ML-DSA-87 key.

| # | Attack | Result |
|---|---|---|
| A1 | Withdraw the drill machine's balance, signing as machine and operator with its own ML-DSA-87 key | reverted on-chain `WrongKeyHash` ([tx](https://explore.qore.network/tx/2281CAEA5A56E4B8397A308EFB23EF3EFC4E88D9526B2D9CD52E2E8BD535320A)) |
| A2 | Withdraw using the real machine and operator public keys with forged signatures | reverted on-chain `InvalidPQSignature` ([tx](https://explore.qore.network/tx/7E069A7D29F295B20AAC5E696E170813280B4EE801B576F8A0F085C64D1ADF0F)) |
| A3 | Transfer fUSD held by the drill account itself | reverted on-chain `ERC20InsufficientBalance`: nothing is kept in the classical account ([tx](https://explore.qore.network/tx/1569F616CBEC7C941DF1105FAC86770D80B051C211FC18D5C48CABDD855B1071)) |
| A4 | Send QOR over EVM to its own address | refused by the chain before execution: the EVM window does not list that target (no tx) |
| A5 | Bank-send QOR, signed with the ECDSA key only | refused by the chain, code 20 (pqc): the account has a registered PQC key and must include the hybrid signature (no tx) |
| A6 | Open an unscoped EVM window, ECDSA only | refused, code 20 (pqc), same reason (no tx) |
| A7 | Bank-send QOR, hybrid-signed with the attacker's own ML-DSA-87 key | refused, code 21 (pqc): hybrid PQC signature verification failed (no tx) |
| A8 | Replace the account's ML-DSA-87 key with its own, ECDSA only | refused, code 234 (pqc): key maintenance from a keyed account needs its hybrid signature (no tx) |

Balances before → after: drill machine 0.05 → **0.05 fUSD**; drill account fUSD 0 → 0; attacker **0 QOR, 0 fUSD**. The drill account's QOR fell from 2.826664 to 2.573539: gas the attacker burned on A1–A3 inside the scoped window. That is the one thing a stolen ECDSA key can do here: spend the window's remaining gas and tx budget on calls that revert. It cannot move value. A1–A3 are re-checked by `pnpm judge` (270/270 PASS). A4–A8 were refused at submission, so they have no tx hash; the exact chain messages are in evidence/qday-drill.json.

## Claims ledger (v3)

<!-- claims:start (generated by node scripts/dist/evidence.js; do not edit by hand) -->

### Every claimed transaction (252 rows; `pnpm judge` re-checks each against the live chain)

| # | era | feature | what it proves | expected | EVM tx | source |
|---|---|---|---|---|---|---|
| 1 | v3 | deploy | deploy ReleaseRegistry | success | `0x416a6bcdba…` | deployments/diana.json |
| 2 | v3 | deploy | deploy FleetRegistry | success | `0x31928f7409…` | deployments/diana.json |
| 3 | v3 | deploy | deploy Attestation | success | `0xd05bcc7167…` | deployments/diana.json |
| 4 | v3 | deploy | deploy MachineWallet | success | `0x1a332ae10b…` | deployments/diana.json |
| 5 | v3 | deploy | deploy FixChannel | success | `0xd00fc7b090…` | deployments/diana.json |
| 6 | v3 | deploy | deploy ClassicalMachineWallet | success | `0x3814c03d1b…` | deployments/diana.json |
| 7 | v3 | maker | Bront Devices ceremony: register maker ML-DSA-87 key (proof of possession) | success | `0x4006a8f748…` | deployments/diana.json |
| 8 | v3 | maker | Bront Devices ceremony: register auditor ML-DSA-87 key (proof of possession) | success | `0x1864d9e1ee…` | deployments/diana.json |
| 9 | v3 | maker | Bront Devices ceremony: register operator ML-DSA-87 key (proof of possession) | success | `0x0743fb268a…` | deployments/diana.json |
| 10 | v3 | maker | Bront Devices ceremony: lock roles | success | `0x7bed699d7b…` | deployments/diana.json |
| 11 | v3 | classical-control | fund ClassicalMachineWallet 5 fUSD (weak control) | success | `0x1e0bbfab4a…` | deployments/diana.json |
| 12 | v3 | release | Bront Devices: propose Bront Node 2.0.0 | success | `0xc69de5271b…` | deployments/diana.json |
| 13 | v3 | release | Bront Devices: maker approves Bront Node 2.0.0 (ML-DSA-87) | success | `0xfa5b3e48d2…` | deployments/diana.json |
| 14 | v3 | release | Bront Devices: auditor approves Bront Node 2.0.0 (ML-DSA-87) | success | `0x8ccb7e51ad…` | deployments/diana.json |
| 15 | v3 | release | Bront Devices: activate Bront Node 2.0.0 (2-of-3) | success | `0x684c20fed1…` | deployments/diana.json |
| 16 | v3 | release | Bront Devices: propose Bront Node 2.1.0 | success | `0x3e2949acec…` | deployments/diana.json |
| 17 | v3 | release | Bront Devices: maker approves Bront Node 2.1.0 (ML-DSA-87) | success | `0x3e53411993…` | deployments/diana.json |
| 18 | v3 | release | Bront Devices: auditor approves Bront Node 2.1.0 (ML-DSA-87) | success | `0xd8c4023de7…` | deployments/diana.json |
| 19 | v3 | release | Bront Devices: activate Bront Node 2.1.0 (2-of-3) | success | `0x12544d7867…` | deployments/diana.json |
| 20 | v3 | release | Bront Devices: propose Bront Node 2.1.1 | success | `0x9bbfd5befb…` | deployments/diana.json |
| 21 | v3 | release | Bront Devices: maker approves Bront Node 2.1.1 (ML-DSA-87) | success | `0x06f4722ae2…` | deployments/diana.json |
| 22 | v3 | release | Bront Devices: auditor approves Bront Node 2.1.1 (ML-DSA-87) | success | `0x9fd8030211…` | deployments/diana.json |
| 23 | v3 | release | Bront Devices: activate Bront Node 2.1.1 (2-of-3) | success | `0xfd3b81da9c…` | deployments/diana.json |
| 24 | v3 | fix | Bront Devices: maker publishes sealed fix 2.1.0 -> 2.1.1 (ML-DSA-87) | success | `0x96f5eff9f0…` | deployments/diana.json |
| 25 | v3 | fix | Bront Devices: auditor publishes sealed fix 2.1.0 -> 2.1.1 (ML-DSA-87) | success | `0x93db06b272…` | deployments/diana.json |
| 26 | v3 | release | Bront Devices: propose Bront Node 2.1.2 | success | `0x74886b80bf…` | deployments/diana.json |
| 27 | v3 | release | Bront Devices: maker approves Bront Node 2.1.2 (ML-DSA-87) | success | `0x98ea392bbd…` | deployments/diana.json |
| 28 | v3 | release | Bront Devices: auditor approves Bront Node 2.1.2 (ML-DSA-87) | success | `0x3a8d44b1a9…` | deployments/diana.json |
| 29 | v3 | release | Bront Devices: activate Bront Node 2.1.2 (2-of-3) | success | `0xa6c38795fe…` | deployments/diana.json |
| 30 | v3 | fix | Bront Devices: maker publishes sealed fix 2.1.0 -> 2.1.2 (ML-DSA-87) | success | `0x064858999e…` | deployments/diana.json |
| 31 | v3 | fix | Bront Devices: auditor publishes sealed fix 2.1.0 -> 2.1.2 (ML-DSA-87) | success | `0x26a1329601…` | deployments/diana.json |
| 32 | v3 | deploy | deploy FixChannel v3.1 (QCAI audit #1 fix: bounded recipients/acks) | success | `0x0cf3780f98…` | deployments/diana.json |
| 33 | v3 | deploy | deploy HardwareKeyRegistry (v4) | success | `0xb76e531de3…` | deployments/diana.json |
| 34 | v3 | deploy | deploy MachineWallet (v4) | success | `0x93fe4ce148…` | deployments/diana.json |
| 35 | v3 | deploy | deploy IncidentFeed (v4) | success | `0xd44636794e…` | deployments/diana.json |
| 36 | v3 | maker | demo insurer ceremony: register insurer ML-DSA-87 key (proof of possession) + ML-KEM-1024 key hash on IncidentFeed | success | `0xd1f0ba534a…` | deployments/diana.json |
| 37 | v3 | release | Bront Devices: propose Bront Node 2.2.0 | success | `0xff95bc6985…` | deployments/diana.json |
| 38 | v3 | release | Bront Devices: maker approves Bront Node 2.2.0 (ML-DSA-87) | success | `0xcc87be8168…` | deployments/diana.json |
| 39 | v3 | release | Bront Devices: auditor approves Bront Node 2.2.0 (ML-DSA-87) | success | `0x1347b8b47f…` | deployments/diana.json |
| 40 | v3 | release | Bront Devices: activate Bront Node 2.2.0 (2-of-3) | success | `0x8dac874aea…` | deployments/diana.json |
| 41 | v3 | deploy | deploy TrustJournal (cross-VM trust journal, 10.5) | success | `0x85a673f959…` | deployments/diana.json |
| 42 | v3 | fleet | journal demo: register a throwaway demo machine (maker credential) | success | `0x4a9a2431c8…` | deployments/diana.json |
| 43 | v3 | fleet | journal demo: revoke + forced Native failure -> whole tx reverts (atomic) | revert JournalWriteFailed | `0xf323986395…` | deployments/diana.json |
| 44 | v3 | fleet | journal demo: TrustJournal.revokeMachine -> EVM revocation + Native journal receipt in one tx | success | `0x2f5b0a3431…` | deployments/diana.json |
| 45 | v3 | release | Bront Devices: propose Bront Node 2.3.0 | success | `0x013e190c46…` | deployments/diana.json |
| 46 | v3 | release | Bront Devices: maker approves Bront Node 2.3.0 (ML-DSA-87) | success | `0x555f1e1d8c…` | deployments/diana.json |
| 47 | v3 | release | Bront Devices: auditor approves Bront Node 2.3.0 (ML-DSA-87) | success | `0x12917b2ca7…` | deployments/diana.json |
| 48 | v3 | release | Bront Devices: activate Bront Node 2.3.0 (2-of-3) | success | `0xd9a499bf26…` | deployments/diana.json |
| 49 | v3 | release | Bront Devices: propose Bront Node 2.4.0 | success | `0xe21779a0d1…` | deployments/diana.json |
| 50 | v3 | release | Bront Devices: maker approves Bront Node 2.4.0 (ML-DSA-87) | success | `0xcad864ac0b…` | deployments/diana.json |
| 51 | v3 | release | Bront Devices: auditor approves Bront Node 2.4.0 (ML-DSA-87) | success | `0x09e927ace8…` | deployments/diana.json |
| 52 | v3 | release | Bront Devices: activate Bront Node 2.4.0 (2-of-3) | success | `0x6e0f01354c…` | deployments/diana.json |
| 53 | v3 | deploy | deploy RollupTrustCourt (change order 11.4, bond fUSD, min 5) | success | `0x4bda4a2bde…` | deployments/diana.json |
| 54 | v4 | trust-court | trust court: bront-1 gateway submitter registers its ML-DSA-87 key (proof of possession) | success | `0xcbebb9b8ed…` | deployments/diana.json |
| 55 | v4 | trust-court | trust court: approve fUSD for bront-1 gateway submitter's bond | success | `0xf2331252ca…` | deployments/diana.json |
| 56 | v4 | trust-court | trust court: bront-1 gateway submitter posts a 5 fUSD bond | success | `0x7793d74b9d…` | deployments/diana.json |
| 57 | v4 | trust-court | trust court: TEST submitter (will commit a deliberately bad batch) registers its ML-DSA-87 key (proof of possession) | success | `0x0efcc6a3c7…` | deployments/diana.json |
| 58 | v4 | trust-court | trust court: approve fUSD for TEST submitter (will commit a deliberately bad batch)'s bond | success | `0x4e0ba86971…` | deployments/diana.json |
| 59 | v4 | trust-court | trust court: TEST submitter (will commit a deliberately bad batch) posts a 5 fUSD bond | success | `0x5f69d97dc9…` | deployments/diana.json |
| 60 | v4 | trust-court | trust court: bront-1 gateway submitter commits batch 1 (PAY root 0x5e945dfd…, ML-DSA-87 signed) | success | `0xd3f6d26219…` | deployments/diana.json |
| 61 | v4 | trust-court | trust court: challenge a CLEAN payment of real bront-1 batch 1 (payer on release 5, not recalled) -> reverts RuleNotBroken | revert RuleNotBroken | `0xa7d287ead4…` | deployments/diana.json |
| 62 | v4 | trust-court | trust court: TEST submitter commits batch 1085150 (PAY root 0x58064a29…, ML-DSA-87 signed) | success | `0xc13b2dbc37…` | deployments/diana.json |
| 63 | v4 | trust-court | trust court: anyone proves the TEST batch included a PAY from a machine on recalled release 0 -> bond slashed | success | `0x6c7ddea307…` | deployments/diana.json |
| 64 | v4 | trust-court | trust court: double slash of the same payment -> reverts AlreadySlashed | revert AlreadySlashed | `0xb468827999…` | deployments/diana.json |
| 65 | v4 | trust-court | trust court: the bad payment's proof moved to a different (real) batch -> reverts InvalidProof | revert InvalidProof | `0xc56dcd8b39…` | deployments/diana.json |
| 66 | v3 | release | Bront Devices: propose Bront Node 2.5.0 | success | `0x67166baee3…` | deployments/diana.json |
| 67 | v3 | release | Bront Devices: maker approves Bront Node 2.5.0 (ML-DSA-87) | success | `0x446517a428…` | deployments/diana.json |
| 68 | v3 | release | Bront Devices: auditor approves Bront Node 2.5.0 (ML-DSA-87) | success | `0x231cbd2ad2…` | deployments/diana.json |
| 69 | v3 | release | Bront Devices: activate Bront Node 2.5.0 (2-of-3) | success | `0xc0a43f3c5b…` | deployments/diana.json |
| 70 | v3 | deploy | deploy MachineWallet (v5: dispute window 120 blocks + velocity freeze 30/h) | success | `0x71f0dae5a5…` | deployments/diana.json |
| 71 | v3 | release | journal demo: propose bront-journal-demo release A (v1) | success | `0x162fe39441…` | deployments/diana.json |
| 72 | v3 | release | journal demo: maker approves release A (ML-DSA-87) | success | `0xe1d3be0634…` | deployments/diana.json |
| 73 | v3 | release | journal demo: auditor approves release A (ML-DSA-87) | success | `0xaf13040f0f…` | deployments/diana.json |
| 74 | v3 | release | journal demo: activate release A (2-of-3) | success | `0x6ec6a6d192…` | deployments/diana.json |
| 75 | v3 | release | journal demo: propose bront-journal-demo release B (v2) | success | `0x3cad41d36b…` | deployments/diana.json |
| 76 | v3 | release | journal demo: maker approves release B (ML-DSA-87) | success | `0x870be6cddc…` | deployments/diana.json |
| 77 | v3 | release | journal demo: auditor approves release B (ML-DSA-87) | success | `0x99039813ec…` | deployments/diana.json |
| 78 | v3 | release | journal demo: activate release B (2-of-3) | success | `0x38331ecc12…` | deployments/diana.json |
| 79 | v3 | cross-vm | journal demo: maker signs the recall of release A via TrustJournal (ML-DSA-87) | success | `0x69e35f2303…` | deployments/diana.json |
| 80 | v3 | cross-vm | journal demo: auditor signs the recall of release A via TrustJournal (ML-DSA-87) | success | `0x53febd1174…` | deployments/diana.json |
| 81 | v3 | cross-vm | journal demo: maker signs publishFix A -> B via TrustJournal (ML-DSA-87) | success | `0x642511110a…` | deployments/diana.json |
| 82 | v3 | cross-vm | journal demo: auditor signs publishFix A -> B via TrustJournal (ML-DSA-87) | success | `0x126e3134eb…` | deployments/diana.json |
| 83 | v3 | deploy | deploy MachineWallet (v6: withdraw needs the machine AND the operator, ML-DSA-87) | success | `0xc5b2ef3744…` | deployments/diana.json |
| 84 | v3 | v6-withdraw | v6 demo: register a throwaway demo machine (maker credential) | success | `0x1fdde79440…` | deployments/diana.json |
| 85 | v3 | v6-withdraw | v6 demo: v5: approve 0.01 fUSD | success | `0x7b6328eddb…` | deployments/diana.json |
| 86 | v3 | v6-withdraw | v6 demo: v5: deposit 0.01 fUSD for the demo machine | success | `0xc927b7f8ad…` | deployments/diana.json |
| 87 | v3 | v6-withdraw | v6 demo: v5 (before): stolen machine key ALONE withdraws the balance to the thief | success | `0xb447d4ffcf…` | deployments/diana.json |
| 88 | v3 | v6-withdraw | v6 demo: v6: approve 0.01 fUSD | success | `0x19103e7199…` | deployments/diana.json |
| 89 | v3 | v6-withdraw | v6 demo: v6: deposit 0.01 fUSD for the demo machine | success | `0xd038daa8af…` | deployments/diana.json |
| 90 | v3 | v6-withdraw | v6 demo: v6: stolen machine key + forged operator signature -> refused -> reverts InvalidPQSignature | revert InvalidPQSignature | `0xba1fb977c3…` | deployments/diana.json |
| 91 | v3 | v6-withdraw | v6 demo: v6: stolen machine key + the thief's own key as operator -> refused -> reverts WrongKeyHash | revert WrongKeyHash | `0x368dd0319b…` | deployments/diana.json |
| 92 | v3 | v6-withdraw | v6 demo: v6: machine + operator (ML-DSA-87) both sign -> withdrawn | success | `0x107f2397d2…` | deployments/diana.json |
| 93 | v3 | qday-drill | qday drill setup: register the drill machine (demo class, maker credential) | success | `0xc4bea2eb5b…` | deployments/diana.json |
| 94 | v3 | qday-drill | qday drill setup: relayer sends 0.05 fUSD to the drill account | success | `0xa1671b595f…` | deployments/diana.json |
| 95 | v3 | qday-drill | qday drill setup: drill account approves 0.05 fUSD for MachineWallet | success | `0x3f9b563255…` | deployments/diana.json |
| 96 | v3 | qday-drill | qday drill setup: drill account deposits 0.05 fUSD for the drill machine | success | `0x5d5e571461…` | deployments/diana.json |
| 97 | v3 | qday-drill | qday drill: attacker with the stolen ECDSA key withdraws the drill machine's balance, signing as machine and operator with its own ML-DSA-87 key -> reverts WrongKeyHash | revert WrongKeyHash | `0x05ca4bc183…` | deployments/diana.json |
| 98 | v3 | qday-drill | qday drill: attacker with the stolen ECDSA key withdraws using the machine's and operator's real public keys with forged signatures -> reverts InvalidPQSignature | revert InvalidPQSignature | `0xa1527a1699…` | deployments/diana.json |
| 99 | v3 | qday-drill | qday drill: attacker with the stolen ECDSA key transfers fUSD held directly by the drill account -> reverts ERC20InsufficientBalance | revert ERC | `0x56fd7a1a12…` | deployments/diana.json |
| 100 | v3 | fleet | register the bront-1 watchtower verdict key (class bront-watchtower, maker credential + proof of possession) | success | `0x63477097d4…` | deployments/diana.json |
| 101 | v3 | release | dashboard-v6 demo, step dashboard attacker-push (MachineWallet v6) — attacker proposes v2.6.0 (proposals are open; approval is what counts) | success | [0x611dbce6f3…](https://explore.qore.network/tx/A8556CBF1A64363FD9D101F989991B0BFECA9ED26578AE3A2D91A610C6E92B1E) | evidence/dashboard-v6-demo.jsonl |
| 102 | v3 | release | dashboard-v6 demo, step dashboard attacker-push (MachineWallet v6) — attacker activates v2.6.0 with a classical key only | revert NoQuorum | [0xebda9a7278…](https://explore.qore.network/tx/F7D82B6E72469EECF42A23F94645DFC986153730B1673F7583902FB405F69F59) | evidence/dashboard-v6-demo.jsonl |
| 103 | v3 | other | dashboard-v6 demo, step dashboard attacker-push (MachineWallet v6) — attacker forges a maker approval (maker public key, attacker signature) | revert InvalidPQSignature | [0x722e23efbf…](https://explore.qore.network/tx/7E7940A4D3AA9B07AA1000093B119415B8CC8EA06A8E01CB290174E575BEE068) | evidence/dashboard-v6-demo.jsonl |
| 104 | v3 | release | dashboard-v6 demo, step dashboard rollback (MachineWallet v6) — push older v2.4.0 (approved is v2.5.0) | revert VersionRollback | [0x2067b5c5c3…](https://explore.qore.network/tx/9304B95393E8EDBD7B185C45AFA313BA95F9A932C964B0CDBC0915AF472DCCF7) | evidence/dashboard-v6-demo.jsonl |
| 105 | v3 | attestation | dashboard-v6 demo, step dashboard replay (MachineWallet v6) — replay the attestation from tx 0x206106e6c6… (copied from public calldata) | revert ChallengeUsed | [0x770275ddc6…](https://explore.qore.network/tx/940C8F7B663FB16F87B8F57F0E36841FCB4C6A3885EEA5F358577B9F2A932EF0) | evidence/dashboard-v6-demo.jsonl |
| 106 | v3 | payment | dashboard-v6 demo, step dashboard agent-pay-now (MachineWallet v6) — agent pays the service provider now | success | [0xaa4c3c4a21…](https://explore.qore.network/tx/9B4E12F214EEADC876A3A80568CC654C0D13DB89750D12835881CD1EC13BC803) | evidence/dashboard-v6-demo.jsonl |
| 107 | v3 | payment | dashboard-v6 demo, step dashboard agent-overspend (MachineWallet v6) — agent tries to spend over its per-payment maximum | revert OverPerTxMax | [0x29ecd58ed7…](https://explore.qore.network/tx/CCB10EC28C8E168BE669F3DCDB87CB1F820A6AFE1114CAC97D34CC15E24D6E2F) | evidence/dashboard-v6-demo.jsonl |
| 108 | v3 | payment | dashboard-v6 demo, step dashboard agent-override (MachineWallet v6) — agent pays ABOVE its per-payment maximum with a single-use operator override (ML-DSA-87) | success | [0x4e5b0dbb6d…](https://explore.qore.network/tx/B03DB9A3A33EAF408409676B0AF5D46A93CC5E7A5284688EF8697B5D261C34BF) | evidence/dashboard-v6-demo.jsonl |
| 109 | v3 | classical-control | dashboard-v6 demo, step dashboard classical (MachineWallet v6) — stolen classical key drains the WEAK control wallet (0.25 fUSD to attacker) | success | [0x5e49bb6c94…](https://explore.qore.network/tx/F66A9CCF799C29A8FC1B05CA9371E9B9C3073BC513BB00E1C179DD98179C257D) | evidence/dashboard-v6-demo.jsonl |
| 110 | v3 | classical-control | dashboard-v6 demo, step dashboard classical (MachineWallet v6) — same stolen key tries to rewrite the machine's spending policy on BRONT (forged operator signature) | revert InvalidPQSignature | [0xcd93f5ba7d…](https://explore.qore.network/tx/87B7EE337F18C0F010CC36B83DFA364FC7D305692C786D566EB5F0FF8E089E35) | evidence/dashboard-v6-demo.jsonl |
| 111 | v3 | payment | policy demo, step agent-overspend — agent tries to spend over its per-payment maximum | revert OverPerTxMax | [0xf73bddd0af…](https://explore.qore.network/tx/A4FF16CFEC98DB6A0CDA9AD10651160CA1DFB05520633141FD2ECFC04DC681EB) | evidence/policy-demo.jsonl |
| 112 | v3 | payment | policy demo, step agent-override — agent pays ABOVE its per-payment maximum with a single-use operator override (ML-DSA-87) | success | [0x0091cb038d…](https://explore.qore.network/tx/E7357B76021795695EB54A42D69751974643B9D54482A11CE75CC5E45D2DDA02) | evidence/policy-demo.jsonl |
| 113 | v3 | payment | provider demo, step a-pay-job — payService | success | [0x2a46d3e5b2…](https://explore.qore.network/tx/6B4E17E98868B6BC1C7440857B02119BD41C021646AF67F9BD7F2783B35620BE) | evidence/provider-demo.jsonl |
| 114 | v3 | release | provider demo, step a-pay-job — provider receipt (confirmDelivery) releases escrow | success | [0xc544a4bd49…](https://explore.qore.network/tx/085952D5AAF7C2DE8534BF70F11CB2EDBF65C327CE4A9AAA26C0ACE552CC7D6E) | evidence/provider-demo.jsonl |
| 115 | v3 | payment | provider demo, step c-pay-provider-down — payService | success | [0xeff56ddd29…](https://explore.qore.network/tx/D7ED2C98E72FB74C4B2C5FA868C7C21F1701D422FFA9B81278627336CF9521A4) | evidence/provider-demo.jsonl |
| 116 | v3 | payment | provider demo, step c-reclaim | success | [0x15fb6f45d1…](https://explore.qore.network/tx/5BBDA67B57B1BA2492B9CA6CD4361124C0F756C985166EEF4AB0F9E6235BD73E) | evidence/provider-demo.jsonl |
| 117 | v3 | fleet | provider demo, step b-revoke-provider — operator revokes the machine (ML-DSA-87) | success | [0xe25a95d2d2…](https://explore.qore.network/tx/173FBDA2A3CDA4A10F31F9F1570C41FEBBB2D345016B331009D60576759FF91A) | evidence/provider-demo.jsonl |
| 118 | v3 | payment | provider demo, step b-pay-revoked-provider — payService | revert ProviderNotTrusted | [0x5d41bf0488…](https://explore.qore.network/tx/9D7F9CD932FBDE2313909463F17DAD9459ED66B52F2CCCC8EB570ABD37819AB0) | evidence/provider-demo.jsonl |
| 119 | v3 | payment | recall demo, step 1-pay-before-recall — payService | success | [0x66beb29428…](https://explore.qore.network/tx/2A9A80836D1820E82791BEFB55146DC45AA784251D19992AE6555847BA2107F8) | evidence/recall-demo.jsonl |
| 120 | v3 | recall | recall demo, step 1-pay-before-recall — provider receipt (confirmDelivery) releases escrow | success | [0xa3be628a3f…](https://explore.qore.network/tx/AA190E5C8815A1FEA6C515F0872DF6BDF433B1590C6D1E0699C39E93A5D9BB50) | evidence/recall-demo.jsonl |
| 121 | v3 | recall | recall demo, step 2-recall — maker signs the recall of release #0 (severity 2, ML-DSA-87) | success | [0xf25f76bfbe…](https://explore.qore.network/tx/E2EF88A7CC3E74A9E43451F636D1E33C808F56E9A7E88D4E18B958DF1EE00B10) | evidence/recall-demo.jsonl |
| 122 | v3 | recall | recall demo, step 2-recall — auditor signs the recall of release #0 (severity 2, ML-DSA-87) | success | [0x657e469fbc…](https://explore.qore.network/tx/795473C43BF3FA68E580593DCA1E125229F195EE0FBBFED25AF4B9C27E9396A1) | evidence/recall-demo.jsonl |
| 123 | v3 | payment | recall demo, step 3-pay-after-recall — payService | revert ReleaseRecalled | [0x22a311fd3c…](https://explore.qore.network/tx/C0847472DB78CB223F37336C5BD6851AC16F049365EFDFDD0972572E91B8B20A) | evidence/recall-demo.jsonl |
| 124 | v3 | recall | recall demo, step 3-provider-attest-after-recall | revert ReleaseRecalled | `0xf76a3d4232…` | evidence/recall-demo.jsonl |
| 125 | v3 | recall | recall demo, step 5-agent-1-status-after-fix | success | `0xc50682f5e2…` | evidence/recall-demo.jsonl |
| 126 | v3 | recall | recall demo, step 5-agent-1-status-after-fix | success | `0xd211af98bb…` | evidence/recall-demo.jsonl |
| 127 | v3 | recall | recall demo, step 5-agent-1-status-after-fix — provider receipt (confirmDelivery) releases escrow | success | [0xbc358e231c…](https://explore.qore.network/tx/251247B47633615ADE7A5EDDA06E70B50349DF41D9981B18EE7E85AD6ED7B9FC) | evidence/recall-demo.jsonl |
| 128 | v3 | attestation | recall demo, step 5-agent-1-status-after-fix — requestChallenge | success | [0x1757ae4f09…](https://explore.qore.network/tx/0B037F08D7C5005364B0894CB6DE9DC8895D122E2B468C3E3D3D842C495BBA74) | evidence/recall-demo.jsonl |
| 129 | v3 | recall | recall demo, step 5-agent-2-status-after-fix | success | `0xe14e1ceff4…` | evidence/recall-demo.jsonl |
| 130 | v3 | fleet | recall demo, step 5-agent-2-status-after-fix — bindKemKey | success | [0x69625e8c5a…](https://explore.qore.network/tx/9CBFE95927993D78813D2892FE3FB157BE36BC1EE4F617624041AB4D1938B486) | evidence/recall-demo.jsonl |
| 131 | v3 | attestation | recall demo, step 5-agent-2-status-after-fix — requestChallenge | success | [0x7c18ff4c49…](https://explore.qore.network/tx/F5DAB0C1B9F5BB9CF3F1D5FC483BC2F037A2287A8B0088EB1E510888A9FA3703) | evidence/recall-demo.jsonl |
| 132 | v3 | recall | sealed-fix demo, step 2-recall — maker signs the recall of release #1 (severity 2, ML-DSA-87) | success | [0x660b0b3e20…](https://explore.qore.network/tx/0E956DE0768C47A727E731C88B27AA209920977F8BB366D4F6869A3F3FD4A5CF) | evidence/sealed-fix-demo.jsonl |
| 133 | v3 | recall | sealed-fix demo, step 2-recall — auditor signs the recall of release #1 (severity 2, ML-DSA-87) | success | [0x8c5cf42074…](https://explore.qore.network/tx/F6E787955B1864907B5AAB4A70C91EF6F7159117D898D1A6270414B68A0BA888) | evidence/sealed-fix-demo.jsonl |
| 134 | v3 | payment | sealed-fix demo, step 2-pay-after-recall — payService | revert ReleaseRecalled | [0x04ff2e9414…](https://explore.qore.network/tx/4655D7D1E966D91C7B75BC65A7E50758BB9D98EFA8393351C849D5369D9C3657) | evidence/sealed-fix-demo.jsonl |
| 135 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-1 | success | `0x64cd0a3b29…` | evidence/sealed-fix-demo.jsonl |
| 136 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-1 | success | `0x112dbe128f…` | evidence/sealed-fix-demo.jsonl |
| 137 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-1 — provider receipt (confirmDelivery) releases escrow | success | [0xeba674e1e4…](https://explore.qore.network/tx/5265CD012C7F55FD5D09E3546730037A0606A69815B40F10E990DA4A09F801C6) | evidence/sealed-fix-demo.jsonl |
| 138 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-1 — ackFix (installed manifest acknowledged on-chain) | success | [0x94d2c629ec…](https://explore.qore.network/tx/2B3776C8D58044A1175475153F3933053FBCDC457936B1E8AF714E28DD4AD3C4) | evidence/sealed-fix-demo.jsonl |
| 139 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0x45686188e7…](https://explore.qore.network/tx/B849E9F7713CA8D0416830FF2F2073272D0520BD8BB8B1EBD62A00A37B8E28CB) | evidence/sealed-fix-demo.jsonl |
| 140 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0xac8378faea…](https://explore.qore.network/tx/4B72660468A9092E9DC892C2788B9545F36BF15504A08CA06099CE237DD1811C) | evidence/sealed-fix-demo.jsonl |
| 141 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0x7c5e10b6b5…](https://explore.qore.network/tx/7D5E9E52EF3E272B8DB162E846739E4ACC99DCF05F1ABF241AA1FFB124858783) | evidence/sealed-fix-demo.jsonl |
| 142 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0xabea358f9c…](https://explore.qore.network/tx/F160CE6AD9B4DE7F9701481B140C8AAB72C645F1460B3E7D8CD6D22B237C2FAB) | evidence/sealed-fix-demo.jsonl |
| 143 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0xb34a7737b8…](https://explore.qore.network/tx/C79C83B66C79998BA799C45F53A50DB2190347539B926413F83607CA69A8BC25) | evidence/sealed-fix-demo.jsonl |
| 144 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0xc685435d64…](https://explore.qore.network/tx/9C880F8199CB1378CE7AAFFE04941CEF96E40AAE17E3E429E8CCD79DA099F858) | evidence/sealed-fix-demo.jsonl |
| 145 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0x6f870a2653…](https://explore.qore.network/tx/056CC08DC152E3FD16EB2E7B6E9769D98FB2C7C4649F69BD27CA4466ED858E94) | evidence/sealed-fix-demo.jsonl |
| 146 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0xb86355b1c4…](https://explore.qore.network/tx/14F16E67EBF2D9FF9F1C629C7206A46585CD9644EE89AF354266912ECDC8B474) | evidence/sealed-fix-demo.jsonl |
| 147 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0xf9e362a02a…](https://explore.qore.network/tx/8548B12FE08FDB2DC3CBB3DD210302F972700EE08638BC8AD026716FD05A2FCC) | evidence/sealed-fix-demo.jsonl |
| 148 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0xec70d94ffa…](https://explore.qore.network/tx/9D82D9B99EFA76F1D538769CBC5090B8A4177343D3201CF23351B813B9CEACDD) | evidence/sealed-fix-demo.jsonl |
| 149 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0x0685fe597c…](https://explore.qore.network/tx/F301603CBAC998B09F545346D13891D7F10FB680FD12DD57A49C622CEBB1FCEA) | evidence/sealed-fix-demo.jsonl |
| 150 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0xbf5b8d5c8a…](https://explore.qore.network/tx/1860E569FDF54AD09810A6E83A2529E83958D50A12BF830831FCE83A7713729D) | evidence/sealed-fix-demo.jsonl |
| 151 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0x56e1d94335…](https://explore.qore.network/tx/33440EE57D85BA3ABFBDF0D688656FD067617FC44C50837EEC4FA0A930E73292) | evidence/sealed-fix-demo.jsonl |
| 152 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0xf1f32251ff…](https://explore.qore.network/tx/FB3826E6C84644B9BE0FD106DEF34FC192B4F5D84CBE8B5165D127009CE54450) | evidence/sealed-fix-demo.jsonl |
| 153 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0x2d36ef2962…](https://explore.qore.network/tx/FF8CABD5A401F72C6C7FEB0447816DEB836CF3C0AC4F362E0BDD4FC559762E3F) | evidence/sealed-fix-demo.jsonl |
| 154 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — requestChallenge | success | [0xcae5b681dc…](https://explore.qore.network/tx/908659806856D6B5B2447647E3A086B6951E35BDA54C9A1C2A0AE181E5D6902B) | evidence/sealed-fix-demo.jsonl |
| 155 | v3 | payment | sealed-fix demo, step 4-status-after-self-install-agent-1 — payService | success | [0x702c78e699…](https://explore.qore.network/tx/917F8C8E0F7F978BBA9A2AB3DA46B42CB803470B6C0C71C5C7ED14CB7435EA94) | evidence/sealed-fix-demo.jsonl |
| 156 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-1 — submitAttestation | success | [0x840bd83c0d…](https://explore.qore.network/tx/4A483D059F63E3FD76F9AD34790ADC49AA428B152E46E088DD773C904892144D) | evidence/sealed-fix-demo.jsonl |
| 157 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | `0x52e1ea1377…` | evidence/sealed-fix-demo.jsonl |
| 158 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 — ackFix (installed manifest acknowledged on-chain) | success | [0x9163eaab48…](https://explore.qore.network/tx/DC589FD49658987C49C86EEF8CB3AC74F7B1236FE2E6C4AD237DE3F97CBF0E04) | evidence/sealed-fix-demo.jsonl |
| 159 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x547d20d90b…](https://explore.qore.network/tx/784EA34529405767829B9A690A31988252537BE100E46C20DD0C1060FF1F6D24) | evidence/sealed-fix-demo.jsonl |
| 160 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x4c8fa9f1e7…](https://explore.qore.network/tx/09AE718C5DBC99FC22693B932641B7A5B070B1324EECB3B5DBDF934094FC1D1E) | evidence/sealed-fix-demo.jsonl |
| 161 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x982b9166d6…](https://explore.qore.network/tx/4BFA63886F9098DA7D634FE77DC38A3ADF8122D07E2C03F0FDCE813061F125BD) | evidence/sealed-fix-demo.jsonl |
| 162 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x2934fec87e…](https://explore.qore.network/tx/3961559EFF245D246C2C89C35229C4230611A82CCB41071B834DABB52A6FA144) | evidence/sealed-fix-demo.jsonl |
| 163 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x325c1f60c5…](https://explore.qore.network/tx/92D80A63D122DA537F0B48A918C7B8DE0D60E597231BB6AC4BD94F24D9F274A9) | evidence/sealed-fix-demo.jsonl |
| 164 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0xe133a3bd7a…](https://explore.qore.network/tx/461F6D51850C3796CE55C3055A60E752D751C3EA4A381BD99F9AB78B5C35A8D6) | evidence/sealed-fix-demo.jsonl |
| 165 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0xe18bd52186…](https://explore.qore.network/tx/9FA47C70EC6AC9629066B2011559FC8258226EF4F6DE4B21CC01A158501701D9) | evidence/sealed-fix-demo.jsonl |
| 166 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0x8fe2bb5df0…](https://explore.qore.network/tx/AB565E1CEAB0F954A6723579C10969958FDD6691202AA5323E554A5AEAF30757) | evidence/sealed-fix-demo.jsonl |
| 167 | v3 | fix | sealed-fix demo, step 4-status-after-self-install-agent-2 | success | [0xbe7b3ef005…](https://explore.qore.network/tx/AF6DA66FA30DB8B4C9E257E90E0A874CAB03A8B79BA88831EEAE941015D2F4A0) | evidence/sealed-fix-demo.jsonl |
| 168 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0x7cb6cd7db1…](https://explore.qore.network/tx/D1E59BA361588A7D26C63786F148BFFB7145F6ECF34039E3C63216DA30015C00) | evidence/sealed-fix-demo.jsonl |
| 169 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0xbb0cf6afa7…](https://explore.qore.network/tx/5B9517282C64E1AEDA1BF1299E174F8086B70B12AC9A40DC2288F414936085BE) | evidence/sealed-fix-demo.jsonl |
| 170 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — submitAttestation | success | [0x91e1a22563…](https://explore.qore.network/tx/3DA62EAB62CECFE5ED6D5B7AE546EAE92BC67C6A46A1A913B24915F20AEE2FF2) | evidence/sealed-fix-demo.jsonl |
| 171 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0xe8f5169bec…](https://explore.qore.network/tx/5BF44B47D76EDE2DB2E6A60C62AD0704A05261B6BCFE149E001E66FFCA338361) | evidence/sealed-fix-demo.jsonl |
| 172 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — submitAttestation | success | [0x2aa1cf1c11…](https://explore.qore.network/tx/D40201D4AF3501D7AAB32516A1F920294AB1B51A1D721D23140F5E8FC19AACB6) | evidence/sealed-fix-demo.jsonl |
| 173 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0x7b8f4aad84…](https://explore.qore.network/tx/08FC9261D6D60215E5E09DD035305C75BE8C90A190FFA079D211EF533DE0CC9E) | evidence/sealed-fix-demo.jsonl |
| 174 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — submitAttestation | success | [0xad13bae73d…](https://explore.qore.network/tx/B241B1A64AC68AAF5CF032A8FC74FBFE569BA4DCA1C227F0A49A9ED56F9AF5CF) | evidence/sealed-fix-demo.jsonl |
| 175 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0xa3bd7c847f…](https://explore.qore.network/tx/5F107CDCE804799A92EDAB8B684123A2056F77E7468B81713487FC370DC0C8FA) | evidence/sealed-fix-demo.jsonl |
| 176 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — submitAttestation | success | [0x863f86d813…](https://explore.qore.network/tx/90947C1262679FD5C36BFC05A91CE14DFE1B6016369A6BC4D0A2B031C3F139AE) | evidence/sealed-fix-demo.jsonl |
| 177 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0x23dc4c7e74…](https://explore.qore.network/tx/32621131775A757DD29EE2A1F863171FB9DFC145C7CAB8C9B54C59E90486E22C) | evidence/sealed-fix-demo.jsonl |
| 178 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — submitAttestation | success | [0xc91cc62ccd…](https://explore.qore.network/tx/3D8FB2CD3A93E23EF0B31A9E050194E2869B0EC287AAA15EDCF78A1C3CA0971E) | evidence/sealed-fix-demo.jsonl |
| 179 | v3 | attestation | sealed-fix demo, step 4-status-after-self-install-agent-2 — requestChallenge | success | [0x39af186d12…](https://explore.qore.network/tx/8BBECE0668161A196538E3422F91EDBFF1AAFDB12793C6FAD4088C3C54C60493) | evidence/sealed-fix-demo.jsonl |
| 180 | v3 | payment | v5 demo, step a-pay-job — payService | success | [0x8dc0345b14…](https://explore.qore.network/tx/1932F9FEB820B53329CD6FA34AFA3C2E3A7533935C891A3E406F38EFEB9DBEDC) | evidence/v5-demo.jsonl |
| 181 | v3 | payment | v5 demo, step a-pay-job | success | [0xb9d60c8076…](https://explore.qore.network/tx/FFC3F6AA443F785C1FED518460412AE43D54D58878FCF9EB4A1B480948ADDD14) | evidence/v5-demo.jsonl |
| 182 | v3 | payment | v5 demo, step a-resolve-refund — operator decides the disputed payment: refunds the payer (ML-DSA-87) | success | [0xd665611a6f…](https://explore.qore.network/tx/085CBEF9E9690091B479ED39DD47D079835C0541B947A15D5FFE149B717B2230) | evidence/v5-demo.jsonl |
| 183 | v3 | payment | v5 demo, step b-pay-job — payService | success | [0x4ef24995df…](https://explore.qore.network/tx/43611E7965166F91A5203ECE4CE95D4F992BDA3AF488BE82ABC329AC7EDC5113) | evidence/v5-demo.jsonl |
| 184 | v3 | release | v5 demo, step b-pay-job — provider receipt (confirmDelivery) releases escrow | success | [0x7e671155b3…](https://explore.qore.network/tx/012F81287B9B788B4F1D389FCE6D91B1B3663A64EBC60633E379E36FAB704F1A) | evidence/v5-demo.jsonl |
| 185 | v3 | other | v5 demo, step b-finalize | success | [0x2abde6c689…](https://explore.qore.network/tx/5E97D93CFA9A6B585FAB8C35432DB5B52D2D9253464A6A0ACA2A3C8278D0BFEC) | evidence/v5-demo.jsonl |
| 186 | v3 | payment | v5 demo, step c-set-velocity-1 — operator sets the machine's payment velocity limit: 1 per hour (ML-DSA-87) | success | [0xdadc9a30d4…](https://explore.qore.network/tx/01D4A2FD5689E0182A347B4AAA3EB1A73209B7B9C51B68C38AB0E2A97D904320) | evidence/v5-demo.jsonl |
| 187 | v3 | payment | v5 demo, step c-pay-1 — payService | success | [0xd7df334c0f…](https://explore.qore.network/tx/5E0BDCA1BBD5DA6E3DDE7642426749FE84ED7DEC27D3E7F9D057243E516EB7CF) | evidence/v5-demo.jsonl |
| 188 | v3 | payment | v5 demo, step c-pay-while-frozen — payService | revert MachineFrozen | [0x3c8b937d28…](https://explore.qore.network/tx/316EC30BA5F94D23A9D6FC0186810CEE4B961D1750A762D1E9C080E9A2F34A9F) | evidence/v5-demo.jsonl |
| 189 | v3 | other | v5 demo, step d-unfreeze — operator unfreezes the machine (ML-DSA-87) | success | [0x76bea7e18c…](https://explore.qore.network/tx/62BD286FCB5CCA14FE22C30818422399E7BCB0A32F456DE66FE50DC4D4900EAA) | evidence/v5-demo.jsonl |
| 190 | v3 | policy | v5 demo, step d-self-relay-set-velocity — setVelocity | success | [0xa806bb12b4…](https://explore.qore.network/tx/6B56C4A908696A67BB50E12D326BFC32B4B081F5FF1E1F403ED7108060609191) | evidence/v5-demo.jsonl |
| 191 | v3 | payment | v5 demo, step d-pay-after-unfreeze — payService | success | [0x5091b59fe3…](https://explore.qore.network/tx/19863D42A527C1A16731018E613AB8F0D14D5BC22C9E7E9256F9A9FC099F088D) | evidence/v5-demo.jsonl |
| 192 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x3c8b937d…, envelope 0x6ccbe6d5… | success | [0xff1489ac98…](https://explore.qore.network/tx/7809B4D12F7E84DCE6BE89193FC2B16DFF507450F3CBB5B3FB1BDDB665520F32) | evidence/insurer-incidents.json |
| 193 | v4 | insurer | insurer feed: sealed incident report (kind 2) for tx 0x2f5b0a34…, envelope 0x8ba8a765… | success | [0x6f883e3aa3…](https://explore.qore.network/tx/72EB5070F980A0D54EA7BD8F9B3189EC66F1B98F9012774AF5AB26BD7D3A88A5) | evidence/insurer-incidents.json |
| 194 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0xf73bddd0…, envelope 0x412bda7c… | success | [0x1dc49c2684…](https://explore.qore.network/tx/1C8ADD785F5318AB3A29E6A52EB36DAB18171573712FDF0F03891EC24E300712) | evidence/insurer-incidents.json |
| 195 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x7caa5346…, envelope 0xb63424d6… | success | [0x557b7d6d4e…](https://explore.qore.network/tx/4A0784B88CC1A68D43738C5E92C6BFE67A011C2DA3F604A2490E9EEC93EEDEA7) | evidence/insurer-incidents.json |
| 196 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x3fb7b48c…, envelope 0x8530e25a… | success | [0x136078d38c…](https://explore.qore.network/tx/559774CB50A810D4AD8A379A44D1F8A326C4FA3416C48B90A84F7774CBF0C280) | evidence/insurer-incidents.json |
| 197 | v4 | insurer | insurer feed: sealed incident report (kind 4) for tx 0x26a13296…, envelope 0xef99c711… | success | [0x59ab4da1a8…](https://explore.qore.network/tx/279A7B4E84055DB9E436628D1214D081BA4218A2FB5DD91DF8E2C3AAC056F39B) | evidence/insurer-incidents.json |
| 198 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x840b0b0b…, envelope 0x3efdc522… | success | [0x96c5e0a646…](https://explore.qore.network/tx/10B1605BD75C7FF552AFF4EE8C9AEAACB1DEF9D8E7EF6E9284D11C0A1A67C52F) | evidence/insurer-incidents.json |
| 199 | v4 | insurer | insurer feed: sealed incident report (kind 4) for tx 0x93db06b2…, envelope 0x8f9300e6… | success | [0x98ccd56fb1…](https://explore.qore.network/tx/386B0457F3F7C75367EEB505E44C4E7AE96F2DB7FE60CCDAB3442ED74A0E76CB) | evidence/insurer-incidents.json |
| 200 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x04ff2e94…, envelope 0xf0e318fc… | success | [0x762284b49d…](https://explore.qore.network/tx/7F0D8CC628B7FF72B0EEC2906257FB1F6AC321AA2C52E31E4E06D5D2A158F230) | evidence/insurer-incidents.json |
| 201 | v4 | insurer | insurer feed: sealed incident report (kind 1) for tx 0x8c5cf420…, envelope 0x1561c64c… | success | [0x0ac1ad91dd…](https://explore.qore.network/tx/C76D92E635313656F35F4E453DFA6318D832BD9543516A19C88D05701C75EE65) | evidence/insurer-incidents.json |
| 202 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x22a311fd…, envelope 0xfc5eec9a… | success | [0x15761d3454…](https://explore.qore.network/tx/A07FF5D701EEE5E8A79A8D4CF032A9FDCF76F4183DF961E74DDD0C713DF43700) | evidence/insurer-incidents.json |
| 203 | v4 | insurer | insurer feed: sealed incident report (kind 1) for tx 0x657e469f…, envelope 0xeb788129… | success | [0x742c8b73f7…](https://explore.qore.network/tx/11D5EA750181FFEAA1545FE419FFD4D26779FEEF3C1F4224502BE2ADBE3FF345) | evidence/insurer-incidents.json |
| 204 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x5d41bf04…, envelope 0x5cd1332d… | success | [0xb76b615795…](https://explore.qore.network/tx/E6E0B21396D7F13D4FE47FC72A4F23B1C83242933ADF4F6F84FBF0A06DBF4A3C) | evidence/insurer-incidents.json |
| 205 | v4 | insurer | insurer feed: sealed incident report (kind 2) for tx 0xe25a95d2…, envelope 0xd8615fc1… | success | [0xfe54fedd61…](https://explore.qore.network/tx/410A72945D1AC4C3975AA682303A654804088249AB58460D793DE91310580FDD) | evidence/insurer-incidents.json |
| 206 | v4 | insurer | insurer feed: sealed incident report (kind 3) for tx 0x17f7555a…, envelope 0x6fd764be… | success | [0x73e6fb962a…](https://explore.qore.network/tx/BACA67162B805D1FD54916CF47D0624E865379EE59EC223641D36BC997D68BDD) | evidence/insurer-incidents.json |
| 207 | v4 | spending-rules | relayer links the funding key with the spending rule (MsgUpdateSpendingRules + MsgRegisterAuthenticator, hybrid ML-DSA-87) | success | [9394C43503FD…](https://explore.qore.network/tx/9394C43503FDC1362616DBF514F07779C71D160305856AE5D39684E5D8EEE174) | evidence/spending-rules.json |
| 208 | v4 | spending-rules | rule-bound key approves 1 fUSD for MachineWallet (MsgExecuteEVM) | success | [411F89A53910…](https://explore.qore.network/tx/411F89A53910A29AA73AEF390417B34530395821CF64C56FAC953F984AB06E9B) | evidence/spending-rules.json |
| 209 | v4 | spending-rules | rule-bound key deposits 1 fUSD for agent-1 (MsgExecuteEVM) | success | [9C494E05E97B…](https://explore.qore.network/tx/9C494E05E97B240A798ED64CAC122EF3CCD81766D189B1ED8C8C7B771FEB06A9) | evidence/spending-rules.json |
| 210 | v4 | spending-rules | rule-bound key tries a 3 fUSD approve: over the 2 fUSD per-execution limit | native refusal: spending limit exceeded | [2DB1DB78EC2D…](https://explore.qore.network/tx/2DB1DB78EC2D4AF3B7F8A1C9E2B89973B3F1DC7091809F841BDA7B471F3ADBEF) | evidence/spending-rules.json |
| 211 | v4 | spending-rules | rule-bound key tries to call the weak control wallet: not in allowed_evm_calls | native refusal: authenticator not permitted | [5EA8E6AECBD4…](https://explore.qore.network/tx/5EA8E6AECBD4DD976F812CB1F505B6734FBE62EDBA8C02F113D683BFF55996C8) | evidence/spending-rules.json |
| 212 | v4 | spending-rules | relayer re-links the funding key with the spending rule for MachineWallet v6 (MsgUpdateSpendingRules + MsgRegisterAuthenticator, hybrid ML-DSA-87) | success | [2349F0D0A9D3…](https://explore.qore.network/tx/2349F0D0A9D346A7D3E83F5F2DA0087A24C1288B08A6D9292DFED10191191789) | evidence/spending-rules.json |
| 213 | v4 | spending-rules | rule-bound key approves 0.5 fUSD for MachineWallet v6 (MsgExecuteEVM) | success | [6A4BF360BA94…](https://explore.qore.network/tx/6A4BF360BA944DCFF654CA4ADF8AE53840E12701DF0589134093FF69489A34DF) | evidence/spending-rules.json |
| 214 | v4 | spending-rules | rule-bound key deposits 0.5 fUSD for agent-1 into MachineWallet v6 (MsgExecuteEVM) | success | [8B4D3D699580…](https://explore.qore.network/tx/8B4D3D699580EDDCCF973D83FA783EFBF9D3BB40DF0AC253F5377476B167DC69) | evidence/spending-rules.json |
| 215 | v4 | rollup | bront-1: createRollup bront-1 (custom profile = optimistic settlement, qledger-v1, based sequencing, stake 10,000 QOR) | success | [60E0E18B8B10…](https://explore.qore.network/tx/60E0E18B8B10BF643B3755D33809547836F7B1AF11B6DD743B84D001C896F10D) | evidence/rollup.json |
| 216 | v4 | rollup | bront-1: bond the submitter (1,000 QOR) | success | [501801E0FD12…](https://explore.qore.network/tx/501801E0FD1208F315FEC8389599C3EE18D14044D92AC5FF934BEB53A579C254) | evidence/rollup.json |
| 217 | v4 | rollup | bront-1 spike R3: deposit 2 QOR into rollup account A | success | [5EE962D587F8…](https://explore.qore.network/tx/5EE962D587F8B03722B1591CEBFA90A71CE5CA6CE13B264752EA3348ED5ADEC5) | evidence/rollup.json |
| 218 | v4 | rollup | bront-1 spike R3: PAY: A pays B 0.1 QOR (qledger transfer, ML-DSA-44 signed) | success | [F98C19249061…](https://explore.qore.network/tx/F98C192490611E95D667520A4C863D932A9F17EB0774756D372DF55CE074F7CC) | evidence/rollup.json |
| 219 | v4 | rollup | bront-1 spike R3: CHECKIN record posted as non-ledger inbox data | success | [C33E55C95E50…](https://explore.qore.network/tx/C33E55C95E50795656B1591D483A42A94FA0E89AF36835843BF7183CCAC60401) | evidence/rollup.json |
| 220 | v4 | rollup | bront-1 spike R3: B withdraws 0.05 QOR to QoreChain | success | [AE4EB86AE87D…](https://explore.qore.network/tx/AE4EB86AE87D6085B56B56FEA78426481FD84A68E17D3B626736F8DE2560DCE2) | evidence/rollup.json |
| 221 | v4 | rollup | bront-1 spike R3: batch 0: 4 inbox entries, anchor signed with ML-DSA-87 | success | [862DC586720C…](https://explore.qore.network/tx/862DC586720C646AC963B935F72F26237D4B217C4D54FBC2EF2FB5687CAD0A0B) | evidence/rollup.json |
| 222 | v4 | rollup | bront-1 withdrawal #0 from batch 0 paid on QoreChain (Merkle proof vs the batch withdrawals root, after the challenge window) | success | [23EDE0F42B4D…](https://explore.qore.network/tx/23EDE0F42B4D683EB936E1436E33291DB91C9128FB29E3168487C7678078466F) | evidence/rollup.json |
| 223 | v4 | rollup | bront-1 batch 1 anchored (ML-DSA-87 anchor signature), 8 inbox entries | success | [82B2C4D64B76…](https://explore.qore.network/tx/82B2C4D64B766647799C3C0FDFAD01FC66080A390312365902DB72F35C782C57) | evidence/rollup.json |
| 224 | v4 | rollup | bront-1 BIND (batch 1) | success | [58EB5A866032…](https://explore.qore.network/tx/58EB5A8660329BD01ED85C2492389AA15D1D312117C00305A7FF81E8F2543E58) | evidence/rollup.json |
| 225 | v4 | rollup | bront-1 CHECKIN (batch 1) | success | [44DC53F52992…](https://explore.qore.network/tx/44DC53F52992321FCC2D1F81E77AA33F7EBC87463390AC179E83D6622346B976) | evidence/rollup.json |
| 226 | v4 | rollup | bront-1 BIND (batch 1) | success | [1A21CE54AE6E…](https://explore.qore.network/tx/1A21CE54AE6EC28818F6FD8BD9FA3E5D499A54BEF9D9356E0E73B945CB784282) | evidence/rollup.json |
| 227 | v4 | rollup | bront-1 DEPOSIT (batch 1) 2000000 uqor | success | [0E0AD175F718…](https://explore.qore.network/tx/0E0AD175F718C6CD8D273CBEBE48717247D84481A2E00B30728FE6240ACFE41A) | evidence/rollup.json |
| 228 | v4 | rollup | bront-1 CHECKIN (batch 1) | success | [3651C80DD60B…](https://explore.qore.network/tx/3651C80DD60B4D54C164F7D9FE4FF28B6C498B08AD6B7C876A99284B2D0B14C0) | evidence/rollup.json |
| 229 | v4 | rollup | bront-1 PAY (batch 1) 1000 uqor | success | [5FF617B71698…](https://explore.qore.network/tx/5FF617B716983CD4408180283102CAD4402E808CE6B343FFFA19F6DF064CA8F7) | evidence/rollup.json |
| 230 | v4 | rollup | bront-1 PAY (batch 1) 1000 uqor | success | [8DD646635FC0…](https://explore.qore.network/tx/8DD646635FC0FA31A26C28449169A645125B551CE961730B1FA5D3EE9FCA2EFC) | evidence/rollup.json |
| 231 | v4 | rollup | bront-1 PAY (batch 1) 1000 uqor | success | [C12FF3D091EE…](https://explore.qore.network/tx/C12FF3D091EEC0D7388E213A00BF9589AEEF82D23B68FDC59001EF840DF304C8) | evidence/rollup.json |
| 232 | v4 | rollup | bront-1 WITHDRAW (pending batch) 3000 uqor | success | [B36B7F3CF7BC…](https://explore.qore.network/tx/B36B7F3CF7BC8161D8280BE7365747349E1A91F30F4749FE81458CA26390800B) | evidence/rollup.json |
| 233 | v4 | rollup | machine exit: agent-1 (consumer) posts a signed qledger withdrawal of 0.5 QOR of its unused bront-1 balance to its own QoreChain account (paid once the batch is final) | success | [D94DF464E699…](https://explore.qore.network/tx/D94DF464E69958C226344CBB5FA2715C79B91BEA4AD13CC1F0B45CCA272E8D0F) | evidence/rollup.json |
| 234 | v4 | rollup | provider (agent-2) earnings withdrawal PAID on QoreChain after batch 2 was final (MsgExecuteWithdrawal with Merkle proof) | success | [7B6451CF13A3…](https://explore.qore.network/tx/7B6451CF13A36D3EA03DF9973AD1CC73F4EFAF697BB2CD2FB371265326EAB3AE) | evidence/rollup.json |
| 235 | v4 | rollup | machine exit: agent-1's 0.5 QOR unused balance PAID on QoreChain after batch 6 was final (MsgExecuteWithdrawal with Merkle proof) | success | [7C8D7D770BDC…](https://explore.qore.network/tx/7C8D7D770BDC6F39280B4FE53028B5F0C3CD741A5ADB1B4CF549B6583BAB87B5) | evidence/rollup.json |
| 236 | v4 | kem-registry | operator funds the phone's native account once (1 test QOR, public /fund-native for maker-approved phones) | success | [66E2849FAB54…](https://explore.qore.network/tx/66E2849FAB548ED5D98A71D905D58365A1B719FBFB7D772D3AE8981ADC4D4EF0) | evidence/phone-kem.json |
| 237 | v4 | kem-registry | phone's native account registers its ML-DSA key with proof of possession (MsgRegisterPQCKeyV2, from the browser) | success | [73615AE7A16D…](https://explore.qore.network/tx/73615AE7A16DE6EB1EE3CB94ECF564062D3E0B8D4AE67D0C4F58BD71D8CC5B9A) | evidence/phone-kem.json |
| 238 | v4 | kem-registry | phone's ML-KEM-1024 key into QoreChain's native KEM registry (MsgRegisterKEMKey, hybrid-signed, from the browser) | success | [79D82E49E977…](https://explore.qore.network/tx/79D82E49E9776A116571D69A50B3FFDE5F075A86A5ECD94EAF107273CA0E0B28) | evidence/phone-kem.json |
| 239 | v2 | refusal | machine attests an UNAPPROVED build | revert FirmwareNotApproved | [0xaddf47466b…](https://explore.qore.network/tx/D978BB4D3E72803BAB7879EEA2BC065AE99A14D596027689E01CBE51F81F7F08) | evidence/refusals.json |
| 240 | v2 | refusal | machine pays without a fresh attestation | revert AttestationStale | [0x2b623cdc4d…](https://explore.qore.network/tx/60CECA4D8E6F9DA0D5B1F15AB7F6BC91D848205FB3EC07D37D59CA876D72A38F) | evidence/refusals.json |
| 241 | v2 | refusal | revoked machine (phone) tries to pay | revert MachineRevoked | [0x8ad8fc8a3d…](https://explore.qore.network/tx/75021C5DE28C734C7CAC0EB3D596B795FC8275B877065AE86BFAA79A14FEEF4E) | evidence/refusals.json |
| 242 | v2 | refusal | attacker activates a release with a classical key only (no ML-DSA quorum) | revert NoQuorum | [0x5997ab5a3e…](https://explore.qore.network/tx/4F6018962F555E569FCDEF679C787FA5BC915180F0115DFCA07CAF5D176F5D55) | evidence/refusals.json |
| 243 | v2 | refusal | attacker forges a maker ML-DSA-87 approval | revert InvalidPQSignature | [0xa50a9e9be4…](https://explore.qore.network/tx/CBF5550B157F065CB129D0EDBCE85D8D3C8C10976AB1747E0EE0BF277B6C6994) | evidence/refusals.json |
| 244 | v2 | refusal | push an older version (rollback) | revert VersionRollback | [0x08698f9e03…](https://explore.qore.network/tx/1B8C31047966971759BED6F1B328B35B949D5B78E506088249EC6A3C87C78D43) | evidence/refusals.json |
| 245 | v2 | refusal | replay of a REVOKED phone's old attestation (copied from the chain) | revert MachineRevoked | [0x11aba51516…](https://explore.qore.network/tx/82D1729E9676AA429D3C3797C422A913A001A33AEC38DE89FE52F35467C7E43B) | evidence/refusals.json |
| 246 | v2 | refusal | machine exceeds its daily cap | revert OverDailyCap | [0xd104d93781…](https://explore.qore.network/tx/594F7F9D4FEF7B141F841C9E4E9D2E24C01D5491FB6BCEA8D5609C26CD4CBDF2) | evidence/refusals.json |
| 247 | v2 | refusal | stolen classical key forges the operator's ML-DSA-87 signature on BRONT | revert InvalidPQSignature | [0x4614fa179e…](https://explore.qore.network/tx/6B9B1DD4238A34C63F9C38E0984C248601639BF231A85107DB08CA6E426DBABF) | evidence/refusals.json |
| 248 | v2 | refusal | replay a real attestation copied from the chain | revert ChallengeUsed | [0xc1815ecbb8…](https://explore.qore.network/tx/E7CDA1828E5CA43A6324EAF3902A7F1F3D4276A92EC47A46E81E15C80A712AD0) | evidence/refusals.json |
| 249 | v2 | refusal | killer demo: agent-1 attests UNAPPROVED v1.1.0 build | revert FirmwareNotApproved | `0x348a8391b1…` | evidence/refusals.json |
| 250 | v2 | refusal | killer demo: agent-1 pays while running v1.1.0 but attested v1.0.0 | revert FirmwareMismatch | `0x2e883b7068…` | evidence/refusals.json |
| 251 | v2 | refusal | killer demo: agent-2 attests UNAPPROVED v1.1.0 build | revert FirmwareNotApproved | `0xe5fe0e391f…` | evidence/refusals.json |
| 252 | v2 | refusal | killer demo: agent-2 pays while running v1.1.0 but attested v1.0.0 | revert FirmwareMismatch | `0xa34049c083…` | evidence/refusals.json |

<!-- claims:end -->
