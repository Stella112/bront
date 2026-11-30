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

These come from [evidence/refusals.json](evidence/refusals.json). `pnpm judge` re-derived each reason from the chain (21/21 PASS, 30 Nov 2026).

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
