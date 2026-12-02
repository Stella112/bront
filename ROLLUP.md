# bront-1 — BRONT's machine payments rollup on QoreChain

**Live on QoreChain Diana testnet.** Status, batches, verdicts: [/rollup](https://bront.38-49-209-149.sslip.io/rollup) · transactions: [evidence/rollup.json](evidence/rollup.json) · `pnpm judge` re-checks every one.

## Why

On the EVM lane, every BRONT payment carries an ML-DSA-87 signature that the `pqcVerify` precompile checks on-chain. That costs about 110k gas per check (measured), which is too much for machines that check in and pay all the time.

bront-1 moves routine traffic off the EVM lane:
- **On bront-1:** health check-ins and small payments, batched every 10 minutes and anchored to QoreChain under an ML-DSA-87 signature.
- **Still on the EVM contracts:** approvals, recalls, sealed fixes, revocations, escrowed/high-value payments and the demos. bront-1 reads their state; it never replaces it.

## Parameters (read from the chain)

| | |
|---|---|
| Rollup id | `bront-1` |
| Settlement | optimistic (profile `custom`), challenge window **3,600 s** |
| Execution | `qledger-v1` (the chain re-executes it in a fraud proof), **based sequencing** (the inbox order is the chain's inclusion order) |
| Stake | **10,000 QOR** (1% burned at creation) · creation tx `60E0E18B8B10BF64…` |
| Submitter bond | **1,000 QOR** (slashable: half burned, half to the challenger) · bond tx `501801E0FD1208F3…` |
| Operator | `qor10gtmklrulmm6l06gwt7fq4d4r0pve5a4a7ut0e`. Demo testnet account funded by Maris for this; never a personal wallet. |
| Watchtower | `qor14wj2nevs466hck60uwwjs8agpkza5ryszw5qka`. A separate account with its own ML-DSA-87 verdict key. |
| Post limit | 6,144 bytes per inbox post (qledger-v1 rule, so every fraud proof fits one transaction) |

## How it works

```
machine (VPS agent)                                       gateway / submitter (VPS)                       QoreChain Diana
 ├─ own qledger account (ML-DSA-44, from its own seed) ──► BIND  (ML-DSA-87 sig, 4,695 B) ──────────────► bront-1 inbox
 ├─ CHECKIN: release, manifest, attestation tx (ML-DSA-87) ► check sig ─► post (4,743 B, no balance change) ─► inbox
 └─ PAY: qledger transfer signed by the machine ──────────► trust rules vs the EVM registries ─► post | REJECT(reason)
                                                           every 10 min: planQledgerBatch ─► submitBatch (ML-DSA-87 anchor)
                                                           after the window: executeWithdrawal (Merkle proof)
watchtower (independent): fetch the batch's inbox range from the chain ─► re-execute ─► check roots, BIND/CHECKIN sigs,
                          trust rules per PAY at the batch height ─► signed verdict (/rollup/watch) ─► challengeBatch on a wrong root
```

**Machines control their own rollup accounts.**
- Each VPS machine derives a qledger-v1 key from its own secret seed.
- It binds that account to its BRONT identity with its ML-DSA-87 signature (BIND record in the inbox).
- It signs every payment itself.
- Its ML-DSA-87 public key is not reposted: the watchtower reads it from the calldata of the machine's `FleetRegistry.registerMachine` transaction and checks it against the on-chain key hash.

### Trust rules and reason codes

Before posting a PAY, the gateway checks the payer and the provider against the live v4 EVM registries. The watchtower re-checks every executed PAY with the same rules at the batch's height.

| Code | Reason | Rule |
|---|---|---|
| 1 | `NOT_BOUND` | The qledger account has no BIND by a registered BRONT machine (payer or provider). |
| 2 | `NO_CREDENTIAL` | The payer has no active maker credential. |
| 3 | `PAYER_REVOKED` | The payer is revoked. |
| 4 | `NO_FRESH_CHECKIN` | No CHECKIN on bront-1 within the freshness window (30 min). |
| 5 | `PAYER_FIRMWARE` | The attested build is no longer approved. |
| 6 | `PAYER_RECALLED` | The payer's release is recalled (severity 2). |
| 7 | `CATEGORY_NOT_ALLOWED` | The operator policy doesn't allow COMPUTE. |
| 8 | `OVER_DAILY_CAP` | Over the category's daily cap. Same numeric cap as the EVM lane; the rollup currency is QOR. |
| 9 | `PROVIDER_NOT_TRUSTED` | `MachineWallet.providerTrust` is non-zero (not a provider, revoked, stale, firmware, category). |
| 10 | `BAD_NONCE` | The qledger nonce isn't the account's next one. |
| 11 | `BAD_SIGNATURE` | The qledger signature doesn't verify for this chain and rollup. |

A rejected PAY is never posted. It's listed in the batch record with its code; the [/rollup](https://bront.38-49-209-149.sslip.io/rollup) page shows it as `REJECTED`.

## Proven on testnet (spikes R1–R5 and the running system)

| | Result |
|---|---|
| R1 | Workshop 4 pattern, `@qorechain/rdk` 0.9.0 installed; live parameters read |
| R2 | `bront-1` created and the submitter bonded (tx hashes above) |
| R3 | Deposit, a PAY, a CHECKIN record (no balance change), a withdrawal, batch 0 anchored with ML-DSA-87. `verifySettlementReceipt`: **valid on all 6 checks** (rollupLayerBinding, batchStateRoot, anchorOnChain, creatorAuthority, pqcSignature, chainBinding); the same receipt with one hex digit changed: **not valid** |
| R4 | Withdrawal #0 paid on QoreChain after the challenge window, with a Merkle proof against the batch's withdrawals root (`23EDE0F42B4D683E…`). The provider (agent-2) withdrew its rollup earnings (posted `B36B7F3C…`), and the consumer (agent-1) **exited part of its unused balance** (0.5 QOR, posted `D94DF464…`, agent `POST /demo/rollup-exit`); each is paid on QoreChain once its batch is final. |
| R5 | Fraud proof on a deliberately wrong root, decided **locally** exactly as the chain decides it (`checkQledgerFraud`), against the real batch 1 rebuilt from chain data. Real root: no fraud. One bit changed: fraud ([evidence](evidence/rollup-r5-fraud-proof.json)). Done locally on purpose: an on-chain challenge of our own batch would burn half of the 1,000 QOR bond. The watchtower files the same proof on-chain (`challengeBatch`) whenever a root is wrong. |
| Running | Both VPS machines bound their accounts and check in every cycle; agent-1 pays agent-2 three times per cycle. Batch 1: 8 entries, anchored; watchtower verdict: root OK, 2 BINDs and 2 CHECKINs verified, all 3 PAYs pass the trust rules, signed ML-DSA-87. Batch 0's spike PAY was posted without a BIND, so the watchtower flags it `NOT_BOUND`, as it should. A PAY from an unbound account claiming to be agent-1 was **rejected** by the gateway (`NOT_BOUND`). |

Tests: `apps/rollup/test/rollup.test.ts`:
- BIND and CHECKIN records fit one post and verify.
- Foreign inbox data isn't a record.
- A replayed PAY moves money once.
- A non-ledger record moves nothing.

## Honest limits

- **Optimistic, testnet only.** A batch is final only after the 1-hour challenge window. Mainnet rollups need the PQ precompiles live there.
- **The gateway can refuse to post, not unpost.** With based sequencing, every validly signed transaction that reaches the inbox executes.
  - The trust rules are enforced by the gateway *before* posting.
  - A machine that posts directly bypasses the gateway; the watchtower then flags that payment in its signed verdict.
  - qledger-v1 itself doesn't know BRONT's rules, so a flagged payment is not reversed; instead the submitter can be **slashed** in the trust court (below).
- **"Wrongly rejected" is a best-effort check.** The watchtower re-checks the gateway's rejections only where it has the context (not nonces, caps or check-in timing).
- **Rollup accounts use ML-DSA-44** (the qledger-v1 account scheme); the BRONT records and the batch anchors use ML-DSA-87.
- **The operator pays the inbox fees.** It posts on behalf of the machines (about 0.05–0.1 QOR per post).
- **Pending, not yet claimed:** the provider withdrawal is paid only after its batch's window closes.

## Trust court (change order 11.4) — live

`RollupTrustCourt` ([contracts/src/RollupTrustCourt.sol](contracts/src/RollupTrustCourt.sol), `0xA8b52D788fCc22E23fd6b37a2B0048259dC5437C`) makes BRONT's trust rules enforceable on the rollup, which qledger-v1's own fraud proofs cannot do (they only check arithmetic):

1. A batch submitter registers an ML-DSA-87 key (proof of possession) and posts a bond (fUSD, minimum 5).
2. For a bront-1 batch it signs a commitment: the Merkle root of the PAYs it included. Each leaf names payer, provider, amount, position and **the release each machine was on** (read from `Attestation.lastReleaseId` at the PAY's height), plus the batch time and the x/rdk anchor tx.
3. Anyone proves (Merkle proof) that an included PAY came from — or paid — a machine whose release was **recalled (severity 2) before the batch**. The submitter's whole bond is slashed: half to the challenger, half to the victim payee (the fleet operator's payout address).

Proven on Diana ([evidence/court-demo.json](evidence/court-demo.json), 11/11 steps as expected):
- the bront-1 gateway submitter and a **TEST** submitter registered and bonded;
- the gateway submitter committed real bront-1 batch 1; a challenge against one of its clean payments reverted `RuleNotBroken(1)`;
- the TEST submitter committed a **deliberately bad test batch** (index 1,085,150 — a signed commitment only, *not* an x/rdk batch) that includes a PAY by agent-1 naming recalled release 0; the challenge **slashed** its 5 fUSD bond (2.5 to the challenger, 2.5 to the victim payee);
- slashing the same payment again reverted `AlreadySlashed`; the proof moved to another batch reverted `InvalidProof`.

Tests: `contracts/test/RollupTrustCourt.t.sol` (10): valid challenge slashes (payer and provider rule); invalid challenge reverts; a recall after the batch is not a break; double slash reverts; a second bad leaf after the slash has nothing to slash; a proof for the wrong batch reverts; commitment signature, bond, future-time and duplicate checks; registration needs proof of possession.

Limits: the court checks the submitter's own signed statement of which release each machine was on — the watchtower checks off-chain that a commitment matches the anchored x/rdk batch. Revocation has no on-chain timestamp, so only the recall rule is enforceable. In the demo the challenger and the victim payee are both BRONT demo accounts (the relayer). The gateway submitter commits batches when the court script runs, not on every batch.

## Credits

- `@qorechain/rdk` 0.9.0 (QoreChain Rollup Development Kit).
- The flow is adapted from the official **Workshop 4** rollup example: [qorechain/build-before-qday `workshop-4/01-rollup`](https://github.com/qorechain/build-before-qday/tree/main/workshop-4/01-rollup) (create, bond, deposit, post, plan, submit, receipt, withdraw, fraud proof).
