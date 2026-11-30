// Shared helpers for on-chain spikes (Diana testnet). Never prints secrets.
// API sources: node_modules/@qorechain/sdk/dist/index.d.ts (v0.14.0)
//   deriveUnifiedAccount ~2496, EthNativeSigner ~5540 (signMode "classical" | "hybrid", rest),
//   EthBroadcaster ~5482 (a cosmjs StargateClient satisfies it).
// Endpoints: docs.qorechain.io/getting-started/wallet-setup; .env.example
import { readFileSync } from "node:fs";
import { StargateClient } from "@cosmjs/stargate"; // https://cosmos.github.io/cosmjs/
import { deriveUnifiedAccount, EthNativeSigner } from "@qorechain/sdk";

export const NET = {
  chainId: "qorechain-diana",
  evmChainId: 9800,
  rpc: "https://rpc-testnet.qore.host",
  rest: "https://api-testnet.qore.host",
  evmRpc: "https://evm-testnet.qore.host",
  explorer: "https://explore.qore.network",
};

export function loadEnv() {
  const txt = readFileSync(new URL("../.env", import.meta.url), "utf8");
  const env = {};
  for (const line of txt.split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

export async function relayerAccount() {
  const env = loadEnv();
  if (!env.RELAYER_MNEMONIC) throw new Error("RELAYER_MNEMONIC missing in .env");
  return deriveUnifiedAccount(env.RELAYER_MNEMONIC, 0);
}

export async function accountSeq(address) {
  const r = await fetch(`${NET.rest}/cosmos/auth/v1beta1/accounts/${address}`);
  const j = await r.json();
  const a = j.account?.base_account ?? j.account;
  if (!a?.account_number) throw new Error("account not found: " + JSON.stringify(j));
  return { accountNumber: BigInt(a.account_number), sequence: BigInt(a.sequence ?? 0) };
}

/** Sign (classical or hybrid) and broadcast native-lane messages; returns the delivery result. */
export async function sendNative(account, messages, { signMode = "hybrid", gas, feeUqor, memo = "", registry }) {
  const signer = new EthNativeSigner(account, { signMode, rest: NET.rest, ...(registry ? { registry } : {}) });
  const client = await StargateClient.connect(NET.rpc);
  try {
    const { accountNumber, sequence } = await accountSeq(account.cosmos);
    const res = await signer.signAndBroadcast(client, {
      chainId: NET.chainId,
      accountNumber,
      sequence,
      messages,
      fee: { amount: [{ denom: "uqor", amount: String(feeUqor) }], gas: String(gas) },
      memo,
    });
    return res;
  } finally {
    client.disconnect();
  }
}

export const json = (o) => JSON.stringify(o, (k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
