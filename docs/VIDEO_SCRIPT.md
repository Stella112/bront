# BRONT — demo video script (≤ 3:00)

**Setup before recording:**
- Relayer, control service and dashboard running (`pnpm relayer`, `pnpm control`, `pnpm web`); window ≥ 60 txs (`node scripts/dist/window.js renew`).
- Browser at http://localhost:3000, a second tab on https://explore.qore.network with the network switch set to **Testnet**.
- Robot-1/robot-2 must have cap headroom today: record on a fresh UTC day, or accept that the scenarios pick the robot with room.
- Screen at 1920×1080, zoom 110 %.

| Time | Screen | Narration |
|---|---|---|
| 0:00–0:15 | Title card: "BRONT — Machine Trust Network · Trust is built into every machine" | "Robots and vehicles run for twenty years on firmware signed with keys a quantum computer will forge. BRONT makes post-quantum trust the condition for a machine to act, and to pay." |
| 0:15–0:35 | README "The problem" section | "CNSA 2.0 wants quantum-safe firmware signing by 2030. Today there's no shared, revocable record of who may update which fleet. Leak one maker key and every device trusts the attacker." |
| 0:35–0:55 | Architecture diagram | "Four contracts on QoreChain Diana. Every sensitive action — approving firmware, registering or revoking a machine, attesting, paying — carries an ML-DSA-87 signature that the contract checks on-chain with the pqcVerify precompile. A relayer submits these intents inside a scoped EVM window that was itself opened with a post-quantum signature." |
| 0:55–1:20 | Dashboard top: fleet, releases, SIMULATED banner. Click **1** | "Three simulated robots. The maker, auditor and operator each sign the release with ML-DSA-87 — two of three are needed. Each robot verifies the bundle locally with qorechain-pqc, installs it, and answers an on-chain challenge." |
| 1:20–1:45 | Click **2**, results: NoQuorum, InvalidPQSignature | "An attacker who stole only the classical key pushes their own release. Activation reverts — no ML-DSA quorum. A forged maker approval reverts — invalid post-quantum signature. These are real reverted transactions." |
| 1:45–2:00 | Click **3** → VersionRollback; click **4** → ChallengeUsed | "Rolling back to old firmware: refused. Replaying an old attestation: refused — challenges are single-use and expire." |
| 2:00–2:20 | Click **5** → MachineRevoked; click **6** → success, charging station +fUSD | "The operator revoked robot three, so its payment is refused. A healthy robot buys charging in fUSD — credential, fresh attestation, approved firmware, policy, no revocation: all five checks pass." |
| 2:20–2:35 | Click **7** → OverDailyCap | "And it can't exceed its daily cap." |
| 2:35–2:50 | Explorer tab: open one refusal (Cosmos hash) → Events → `ethereumTxFailed`; note "Post-quantum authorized window" | "Every refusal is on-chain. The explorer shows the tx was admitted only by a window opened with a post-quantum signature." |
| 2:50–3:00 | README "Built and live on testnet" | "Live on Diana testnet today; real hardware attestation and QoreSeal patch delivery are next. BRONT — trust is built into every machine." |

**Tips:**
- If scenario 1 takes too long on camera, cut while it runs; it needs about 10 blocks.
- Keep the SIMULATED banner visible once.
- Don't show `.env` or the `keys/` folder.
