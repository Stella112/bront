# BRONT — demo video script (≤ 3:00)

## Before recording
- Dashboard open: https://bront.38-49-209-149.sslip.io/ (admin token pasted in the admin box, from `/opt/bront/apps/control/control.env`).
- A second tab on https://explore.qore.network with the network switch on **Testnet**.
- Phone: open https://bront.38-49-209-149.sslip.io/machine and register it **before** recording (the maker approves it on the dashboard), so it's ready to attest and pay.
- Terminal ready for `bash scripts/demo/unapproved-update.sh 1.1.0`. It deploys an unapproved build, so run it live or record it beforehand; the approval and resume take up to one agent cycle, 15 min, so cut the wait.
- Don't show `.env`, `keys/`, `control.env` or the agents' `env/` files.

## Shot list

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:15 | Title card (docs/cover.png) | "Machines run for twenty years on firmware signed with keys a quantum computer will forge. BRONT makes post-quantum trust the condition for a machine to act — and to pay." |
| 0:15–0:35 | Dashboard: two live VPS machines, "approved build", fresh attestations | "These are real machines: two edge nodes on a server. Each hashes the exact software it runs and proves it on-chain every fifteen minutes, with an ML-DSA-87 signature checked by QoreChain's pqcVerify precompile. Then it pays for a service in fUSD." |
| 0:35–1:20 | Terminal: `unapproved-update.sh 1.1.0` → dashboard shows "UNAPPROVED build"; refusals `FirmwareNotApproved` + `FirmwareMismatch`; maker + auditor approve; agent resumes | "Now I ship an update nobody approved. The machine's next attestation is refused on-chain, and so is its payment, because it no longer runs what it attested. Two of three roles — maker and auditor — approve the build with post-quantum signatures… and the machine resumes by itself." |
| 1:20–1:50 | Phone: attest + pay succeed → dashboard: operator presses **revoke** → phone: pay → `MachineRevoked` | "My phone is a machine too: its ML-DSA-87 key was generated in the browser. It attests, it pays. The operator revokes it — and its next payment is refused on-chain." |
| 1:50–2:15 | Dashboard: **attacker push** (`NoQuorum`, `InvalidPQSignature`), **rollback**, **replay** (`ChallengeUsed`) | "An attacker with a classical key can't push firmware without the quorum, can't forge a role's signature, can't roll back, and can't replay an attestation copied from the chain." |
| 2:15–2:35 | Dashboard: **Stolen classical key** button → weak wallet drained, BRONT `InvalidPQSignature` | "Side by side: a wallet that trusts a classical key is drained by the stolen key. The same key gets nothing from BRONT." |
| 2:35–2:50 | Explorer: open one refusal → Events → `ethereumTxFailed`; "Post-quantum authorized window" | "Every refusal is a real transaction. Every BRONT transaction ran inside a window opened with a post-quantum signature." |
| 2:50–3:00 | Terminal: `pnpm judge` → 21/21 PASS | "And you don't have to trust me: pnpm judge checks every claim against the live chain. BRONT — trust is built into every machine." |
