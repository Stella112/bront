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

## Claims ledger (v3)

<!-- claims:start (generated by node scripts/dist/evidence.js; do not edit by hand) -->

### Every claimed transaction (52 rows; `pnpm judge` re-checks each against the live chain)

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
| 20 | v3 | payment | provider demo, step a-pay-job — payService | success | [0x2a46d3e5b2…](https://explore.qore.network/tx/6B4E17E98868B6BC1C7440857B02119BD41C021646AF67F9BD7F2783B35620BE) | evidence/provider-demo.jsonl |
| 21 | v3 | release | provider demo, step a-pay-job — provider receipt (confirmDelivery) releases escrow | success | [0xc544a4bd49…](https://explore.qore.network/tx/085952D5AAF7C2DE8534BF70F11CB2EDBF65C327CE4A9AAA26C0ACE552CC7D6E) | evidence/provider-demo.jsonl |
| 22 | v3 | payment | provider demo, step c-pay-provider-down — payService | success | [0xeff56ddd29…](https://explore.qore.network/tx/D7ED2C98E72FB74C4B2C5FA868C7C21F1701D422FFA9B81278627336CF9521A4) | evidence/provider-demo.jsonl |
| 23 | v3 | payment | provider demo, step c-reclaim | success | [0x15fb6f45d1…](https://explore.qore.network/tx/5BBDA67B57B1BA2492B9CA6CD4361124C0F756C985166EEF4AB0F9E6235BD73E) | evidence/provider-demo.jsonl |
| 24 | v3 | fleet | provider demo, step b-revoke-provider — operator revokes the machine (ML-DSA-87) | success | [0xe25a95d2d2…](https://explore.qore.network/tx/173FBDA2A3CDA4A10F31F9F1570C41FEBBB2D345016B331009D60576759FF91A) | evidence/provider-demo.jsonl |
| 25 | v3 | payment | provider demo, step b-pay-revoked-provider — payService | revert ProviderNotTrusted | [0x5d41bf0488…](https://explore.qore.network/tx/9D7F9CD932FBDE2313909463F17DAD9459ED66B52F2CCCC8EB570ABD37819AB0) | evidence/provider-demo.jsonl |
| 26 | v3 | payment | recall demo, step 1-pay-before-recall — payService | success | [0x66beb29428…](https://explore.qore.network/tx/2A9A80836D1820E82791BEFB55146DC45AA784251D19992AE6555847BA2107F8) | evidence/recall-demo.jsonl |
| 27 | v3 | recall | recall demo, step 1-pay-before-recall — provider receipt (confirmDelivery) releases escrow | success | [0xa3be628a3f…](https://explore.qore.network/tx/AA190E5C8815A1FEA6C515F0872DF6BDF433B1590C6D1E0699C39E93A5D9BB50) | evidence/recall-demo.jsonl |
| 28 | v3 | recall | recall demo, step 2-recall — maker signs the recall of release #0 (severity 2, ML-DSA-87) | success | [0xf25f76bfbe…](https://explore.qore.network/tx/E2EF88A7CC3E74A9E43451F636D1E33C808F56E9A7E88D4E18B958DF1EE00B10) | evidence/recall-demo.jsonl |
| 29 | v3 | recall | recall demo, step 2-recall — auditor signs the recall of release #0 (severity 2, ML-DSA-87) | success | [0x657e469fbc…](https://explore.qore.network/tx/795473C43BF3FA68E580593DCA1E125229F195EE0FBBFED25AF4B9C27E9396A1) | evidence/recall-demo.jsonl |
| 30 | v3 | payment | recall demo, step 3-pay-after-recall — payService | revert ReleaseRecalled | [0x22a311fd3c…](https://explore.qore.network/tx/C0847472DB78CB223F37336C5BD6851AC16F049365EFDFDD0972572E91B8B20A) | evidence/recall-demo.jsonl |
| 31 | v3 | recall | recall demo, step 3-provider-attest-after-recall | revert ReleaseRecalled | `0xf76a3d4232…` | evidence/recall-demo.jsonl |
| 32 | v3 | recall | recall demo, step 5-agent-1-status-after-fix | success | `0xc50682f5e2…` | evidence/recall-demo.jsonl |
| 33 | v3 | recall | recall demo, step 5-agent-1-status-after-fix | success | `0xd211af98bb…` | evidence/recall-demo.jsonl |
| 34 | v3 | recall | recall demo, step 5-agent-1-status-after-fix — provider receipt (confirmDelivery) releases escrow | success | [0xbc358e231c…](https://explore.qore.network/tx/251247B47633615ADE7A5EDDA06E70B50349DF41D9981B18EE7E85AD6ED7B9FC) | evidence/recall-demo.jsonl |
| 35 | v3 | attestation | recall demo, step 5-agent-1-status-after-fix — requestChallenge | success | [0x1757ae4f09…](https://explore.qore.network/tx/0B037F08D7C5005364B0894CB6DE9DC8895D122E2B468C3E3D3D842C495BBA74) | evidence/recall-demo.jsonl |
| 36 | v3 | recall | recall demo, step 5-agent-2-status-after-fix | success | `0xe14e1ceff4…` | evidence/recall-demo.jsonl |
| 37 | v3 | fleet | recall demo, step 5-agent-2-status-after-fix — bindKemKey | success | [0x69625e8c5a…](https://explore.qore.network/tx/9CBFE95927993D78813D2892FE3FB157BE36BC1EE4F617624041AB4D1938B486) | evidence/recall-demo.jsonl |
| 38 | v3 | attestation | recall demo, step 5-agent-2-status-after-fix — requestChallenge | success | [0x7c18ff4c49…](https://explore.qore.network/tx/F5DAB0C1B9F5BB9CF3F1D5FC483BC2F037A2287A8B0088EB1E510888A9FA3703) | evidence/recall-demo.jsonl |
| 39 | v2 | refusal | machine attests an UNAPPROVED build | revert FirmwareNotApproved | [0xaddf47466b…](https://explore.qore.network/tx/D978BB4D3E72803BAB7879EEA2BC065AE99A14D596027689E01CBE51F81F7F08) | evidence/refusals.json |
| 40 | v2 | refusal | machine pays without a fresh attestation | revert AttestationStale | [0x2b623cdc4d…](https://explore.qore.network/tx/60CECA4D8E6F9DA0D5B1F15AB7F6BC91D848205FB3EC07D37D59CA876D72A38F) | evidence/refusals.json |
| 41 | v2 | refusal | revoked machine (phone) tries to pay | revert MachineRevoked | [0x8ad8fc8a3d…](https://explore.qore.network/tx/75021C5DE28C734C7CAC0EB3D596B795FC8275B877065AE86BFAA79A14FEEF4E) | evidence/refusals.json |
| 42 | v2 | refusal | attacker activates a release with a classical key only (no ML-DSA quorum) | revert NoQuorum | [0x5997ab5a3e…](https://explore.qore.network/tx/4F6018962F555E569FCDEF679C787FA5BC915180F0115DFCA07CAF5D176F5D55) | evidence/refusals.json |
| 43 | v2 | refusal | attacker forges a maker ML-DSA-87 approval | revert InvalidPQSignature | [0xa50a9e9be4…](https://explore.qore.network/tx/CBF5550B157F065CB129D0EDBCE85D8D3C8C10976AB1747E0EE0BF277B6C6994) | evidence/refusals.json |
| 44 | v2 | refusal | push an older version (rollback) | revert VersionRollback | [0x08698f9e03…](https://explore.qore.network/tx/1B8C31047966971759BED6F1B328B35B949D5B78E506088249EC6A3C87C78D43) | evidence/refusals.json |
| 45 | v2 | refusal | replay of a REVOKED phone's old attestation (copied from the chain) | revert MachineRevoked | [0x11aba51516…](https://explore.qore.network/tx/82D1729E9676AA429D3C3797C422A913A001A33AEC38DE89FE52F35467C7E43B) | evidence/refusals.json |
| 46 | v2 | refusal | machine exceeds its daily cap | revert OverDailyCap | [0xd104d93781…](https://explore.qore.network/tx/594F7F9D4FEF7B141F841C9E4E9D2E24C01D5491FB6BCEA8D5609C26CD4CBDF2) | evidence/refusals.json |
| 47 | v2 | refusal | stolen classical key forges the operator's ML-DSA-87 signature on BRONT | revert InvalidPQSignature | [0x4614fa179e…](https://explore.qore.network/tx/6B9B1DD4238A34C63F9C38E0984C248601639BF231A85107DB08CA6E426DBABF) | evidence/refusals.json |
| 48 | v2 | refusal | replay a real attestation copied from the chain | revert ChallengeUsed | [0xc1815ecbb8…](https://explore.qore.network/tx/E7CDA1828E5CA43A6324EAF3902A7F1F3D4276A92EC47A46E81E15C80A712AD0) | evidence/refusals.json |
| 49 | v2 | refusal | killer demo: agent-1 attests UNAPPROVED v1.1.0 build | revert FirmwareNotApproved | `0x348a8391b1…` | evidence/refusals.json |
| 50 | v2 | refusal | killer demo: agent-1 pays while running v1.1.0 but attested v1.0.0 | revert FirmwareMismatch | `0x2e883b7068…` | evidence/refusals.json |
| 51 | v2 | refusal | killer demo: agent-2 attests UNAPPROVED v1.1.0 build | revert FirmwareNotApproved | `0xe5fe0e391f…` | evidence/refusals.json |
| 52 | v2 | refusal | killer demo: agent-2 pays while running v1.1.0 but attested v1.0.0 | revert FirmwareMismatch | `0xa34049c083…` | evidence/refusals.json |

<!-- claims:end -->
