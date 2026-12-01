# BRONT — demo video script (≤ 3:00, change order 9.7 outline; the rollup line is dropped: moved to Future)

## Before recording
- Dashboard: https://bront.38-49-209-149.sslip.io/ (admin token pasted in the admin box, from `/opt/bront/apps/control/control.env`). Second tab: https://explore.qore.network with the network switch on **Testnet**. Third tab: `/proof`.
- Phone: open `/machine`, register it (maker approves on the dashboard), tap **3 · Bind ML-KEM-1024 key**. Keep it un-revoked until shot 6.
- Terminal ready, never two scripts at once. Every on-screen step must show its tx hash (rule 10.1); the scripts print them.
- Long waits (recall window, agent cycle of 15 min, receipt window of 150 blocks) are recorded live and cut.
- Never show `.env`, `keys/`, `control.env` or the agents' `env/` files.

## Shot list

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:20 | Cover (docs/cover.png) | "Machines can pay each other — but nobody can trust them. Their firmware is signed with keys a quantum computer will forge, and a bad release can't be stopped once it ships." |
| 0:20–0:45 | Dashboard: agent-1 (consumer) + agent-2 (COMPUTE provider), approved builds, fresh attestations; `/agents/1/status` lastJob | "Two real machines on a server, built by Bront Devices — a demo maker we run. agent-1 buys a hashing job from agent-2. The money goes into escrow; agent-2's post-quantum receipt releases it. Both machines prove on-chain, with ML-DSA-87, the exact software they run." |
| 0:45–1:05 | Dashboard → **Stolen classical key** button → weak wallet drained, BRONT `InvalidPQSignature` (tx hashes) | "A wallet that trusts a classical key is drained by a stolen key. The same key gets nothing from BRONT." |
| 1:05–1:20 | Pre-recorded `unapproved-update.sh`: `FirmwareNotApproved`, `FirmwareMismatch` (tx hashes) | "Ship a build nobody approved, and the chain refuses its attestation and its payments." |
| 1:20–1:40 | `recall.sh` output: maker + auditor recall (2 tx), agent-1 payment `ReleaseRecalled` with a fresh attestation (tx) | "Bront Devices recalls a release with two of three post-quantum signatures. Every machine running it stops paying at once — even with a fresh health check." |
| 1:40–2:15 | `/maker` advisory + sealed fix (fixStats); agent status fix history (opened, manifest checked, installed, ackFix tx); phone: revoke it → **Try to open the latest sealed fix** → `NOT_A_RECIPIENT` | "The fix ships sealed with ML-KEM-1024 to the active machines only. They verify the maker's signature, open it, check it is the approved build, install it and resume on their own — no human on the server. A revoked phone can't even open it." |
| 2:15–2:35 | `provider.sh` output: provider revoked → `ProviderNotTrusted(3)`; provider killed → `reclaim` (tx hashes) | "Trust is two-sided: a revoked provider can't be paid, and if a provider goes silent, the buyer takes its money back." |
| 2:35–2:50 | `/proof` filtered to "refused"; terminal `pnpm judge` → all PASS | "Every claim is a transaction anyone can click, and pnpm judge re-checks them all against the live chain." |
| 2:50–3:00 | Dashboard | "BRONT — trust is built into every machine." |
