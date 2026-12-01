// bront-1: BRONT's machine payments rollup on QoreChain (change order 11). Operator side.
// Pattern adapted from the official Workshop 4 rollup example (qorechain/build-before-qday workshop-4/01-rollup/
// rollup.mjs, credited in README/ROLLUP.md): createRollup (qledger-v1, based sequencing), bondRollupSubmitter,
// depositToRollup, postRollupData, planQledgerBatch, submitBatch (anchor signed with ML-DSA-87 by the RDK),
// buildSettlementReceipt / verifySettlementReceipt, qledgerWithdrawalProof + executeWithdrawal.
// API: installed @qorechain/rdk 0.9.0 dist/index.d.ts.
//
//   node apps/rollup/dist/src/bront1.js create      -> create bront-1 + bond the submitter (idempotent)
//   node apps/rollup/dist/src/bront1.js status
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { decodeRdkTxError, pqcKeypairFromEnv, signerFromEnv } from "@qorechain/rdk";
import { repoPath } from "@bront/scripts";
import { loadMnemonic, rdk, rest } from "./accounts.js";

export const CHAIN = "qorechain-diana";
export const ROLLUP_ID = process.env.BRONT_ROLLUP_ID ?? "bront-1";
export const EXPLORER = "https://explore.qore.network/tx/";
const STATE_FILE = repoPath("apps/rollup/data/bront1-state.json");

export const state: Record<string, any> = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, "utf8")) : {};
export const saveState = () => writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
export const qor = (u: bigint | string | number) => `${(Number(u) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 6 })} QOR`;

/** RDK tx client signing every tx hybrid (secp256k1 + ML-DSA-87), exactly as Workshop 4 connect(). */
export async function connect(name: "operator" | "watchtower" = "operator") {
  const env = { QORE_MNEMONIC: loadMnemonic(name) };
  const signer = await signerFromEnv(env);
  const [a] = await signer!.getAccounts();
  const pqc = await pqcKeypairFromEnv(rdk, a.address, env);
  return rdk.connectTx(signer!, { gasPrice: "0.15uqor", pqcKeypair: pqc!.keypair, includePqcPublicKey: pqc!.includePqcPublicKey });
}

export function check(res: any, what: string) {
  if (res.code !== 0) {
    const d = decodeRdkTxError({ code: res.code, codespace: res.codespace ?? "", rawLog: res.rawLog });
    throw new Error(`${what} refused: ${d.message} | ${res.rawLog ?? ""}`);
  }
  const line = { what, height: res.height, cosmosHash: res.transactionHash, explorerUrl: EXPLORER + res.transactionHash };
  console.log(`  ok  ${what}  block ${res.height}  ${line.explorerUrl}`);
  return line;
}

export async function create() {
  const tx = await connect();
  const params = await rest.getParams();
  state.txs ??= [];
  if (!state.created) {
    const exists = await rest.getRollup(ROLLUP_ID).then(() => true).catch(() => false);
    if (exists) throw new Error(`rollup id ${ROLLUP_ID} is taken on testnet; set BRONT_ROLLUP_ID`);
    state.txs.push(check(await tx.createRollup(
      { rollupId: ROLLUP_ID, profile: "custom", vmType: "native", stakeAmount: params.minStakeForRollup, executionVm: "qledger-v1", sequencing: "based" } as any,
      { fee: "auto" },
    ), `createRollup ${ROLLUP_ID} (custom profile = optimistic settlement, qledger-v1, based sequencing, stake ${qor(params.minStakeForRollup)})`));
    state.created = true;
    state.operator = tx.address;
    saveState();
  }
  if (!state.bonded) {
    state.txs.push(check(await tx.bondRollupSubmitter({ rollupId: ROLLUP_ID, amount: params.minSubmitterBond } as any, { fee: "auto" }), `bond the submitter (${qor(params.minSubmitterBond ?? "0")})`));
    state.bonded = true;
    saveState();
  }
  return status();
}

export async function status() {
  const r: any = await rest.getRollup(ROLLUP_ID);
  const bond: any = await rest.getSubmitterBond(ROLLUP_ID, String(r.creator));
  const batches: any[] = await rest.listBatches(ROLLUP_ID);
  const out = {
    rollupId: ROLLUP_ID, status: r.status, settlementMode: r.settlementMode, vmType: r.vmType, executionVm: r.executionVm,
    challengeWindowSec: r.challengeWindowSec ?? 3600, creator: r.creator, stake: qor(r.stakeAmount), withdrawalsPool: qor(r.escrowBalance ?? "0"),
    submitterBond: qor(bond.amount), pending: bond.pending,
    batches: batches.map((b) => ({ index: Number(b.batchIndex), status: b.status, txCount: Number(b.txCount), stateRoot: b.stateRoot, submittedAt: b.submittedAt, finalizedAt: b.finalizedAt })),
    txs: state.txs ?? [],
  };
  console.log(JSON.stringify(out, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
  return out;
}

if (/[\\/]src[\\/]bront1\.js$/.test(process.argv[1] ?? "")) {
  const cmd = process.argv[2];
  if (cmd === "create") await create();
  else await status();
}
