// bront-1 accounts (change order 11): the rollup OPERATOR (creates bront-1, stakes, bonds, submits batches) and an
// independent WATCHTOWER (re-executes batches, files fraud proofs). Demo testnet accounts generated here — never
// Maris's personal wallet. Mnemonics live ONLY in keys/rollup/<name>.json (git-ignored, mode 600), never printed.
//
//   node apps/rollup/dist/src/accounts.js      -> creates missing accounts, prints qor1 addresses + balances + cost
//
// API (installed @qorechain/rdk 0.9.0, dist/index.d.ts): generateMnemonic (re-export of @qorechain/sdk),
// signerFromEnv({ QORE_MNEMONIC }) ~2246, createRdkClient, RestClient.getParams, estimateCreationCost — the same
// derivation the official Workshop 4 rollup example uses (qorechain/build-before-qday workshop-4/01-rollup/rollup.mjs).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRdkClient, generateMnemonic, RestClient, signerFromEnv } from "@qorechain/rdk";
import { repoPath } from "@bront/scripts";

export const rdk = createRdkClient({ network: "testnet" });
export const rest = new RestClient(rdk.network.endpoints.rest);
const DIR = repoPath("keys/rollup/");
export const accountFile = (name: "operator" | "watchtower") => new URL(`${name}.json`, DIR);

export function loadMnemonic(name: "operator" | "watchtower"): string {
  return JSON.parse(readFileSync(accountFile(name), "utf8")).mnemonic as string;
}

export async function addressOf(name: "operator" | "watchtower"): Promise<string> {
  const signer = await signerFromEnv({ QORE_MNEMONIC: loadMnemonic(name) });
  const [a] = await signer!.getAccounts();
  return a.address;
}

export const balanceUqor = async (addr: string) =>
  BigInt((await (await fetch(`${rdk.network.endpoints.rest}/cosmos/bank/v1beta1/balances/${addr}/by_denom?denom=uqor`)).json()).balance?.amount ?? 0);

if (/[\\/]src[\\/]accounts\.js$/.test(process.argv[1] ?? "")) {
  mkdirSync(DIR, { recursive: true });
  for (const name of ["operator", "watchtower"] as const) {
    if (!existsSync(accountFile(name))) {
      writeFileSync(accountFile(name), JSON.stringify({ warning: "DEMO TESTNET ACCOUNT — git-ignored, never share", mnemonic: generateMnemonic() }, null, 2), { mode: 0o600 });
    }
  }
  const params = await rest.getParams();
  const out: Record<string, unknown> = {
    minStakeForRollupQOR: Number(params.minStakeForRollup) / 1e6,
    minSubmitterBondQOR: Number(params.minSubmitterBond) / 1e6,
    creationBurnRate: params.rollupCreationBurnRate,
  };
  for (const name of ["operator", "watchtower"] as const) {
    const a = await addressOf(name);
    out[name] = { address: a, balanceQOR: Number(await balanceUqor(a)) / 1e6 };
  }
  console.log(JSON.stringify(out, null, 2));
}
