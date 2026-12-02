// Shared chain helpers for BRONT scripts and the relayer (Diana testnet). Never logs secrets.
// Ported from Phase 0 spikes (spikes/chain.mjs), which were proven on-chain (DEPLOYMENTS.md).
// API sources (node_modules/@qorechain/sdk/dist/index.d.ts, v0.14.0):
//   deriveUnifiedAccount ~2496 (HD m/44'/60'/0'/0/i), EthNativeSigner ~5540, EthBroadcaster ~5482,
//   openEvmWindowMsg ~3539; @qorechain/evm/window: evmWindowStatus, classifyEvmWindowRejection.
// Endpoints: docs.qorechain.io/getting-started/wallet-setup.
import { readFileSync, existsSync } from "node:fs";
import { StargateClient } from "@cosmjs/stargate";
import { deriveUnifiedAccount, EthNativeSigner, openEvmWindowMsg, type UnifiedAccount } from "@qorechain/sdk";
import { evmWindowStatus, type EvmWindow } from "@qorechain/evm/window";
import { createPublicClient, createWalletClient, defineChain, http, type Hex, type Chain, type PublicClient, type WalletClient, type Transport, type Account } from "viem";
import { privateKeyToAccount } from "viem/accounts";

export const NET = {
  chainId: "qorechain-diana",
  evmChainId: 9800,
  rpc: "https://rpc-testnet.qore.host",
  rest: "https://api-testnet.qore.host",
  evmRpc: "https://evm-testnet.qore.host",
  explorer: "https://explore.qore.network",
} as const;

export const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA" as const; // docs.qorechain.io/dashboard/faucet, 6 decimals

export const diana: Chain = defineChain({
  id: NET.evmChainId,
  name: "QoreChain Diana testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [NET.evmRpc] } },
});

export const repoPath = (rel: string) => new URL(`../../../${rel}`, import.meta.url);

export function loadEnv(): Record<string, string> {
  const p = repoPath(".env");
  if (!existsSync(p)) throw new Error(".env missing (copy .env.example)");
  const env: Record<string, string> = {};
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

export async function relayerAccount(): Promise<UnifiedAccount> {
  const mnemonic = loadEnv().RELAYER_MNEMONIC;
  if (!mnemonic) throw new Error("RELAYER_MNEMONIC missing in .env");
  return deriveUnifiedAccount(mnemonic, 0);
}

export const publicClient: PublicClient = createPublicClient({ chain: diana, transport: http() });

export async function walletClient(): Promise<WalletClient<Transport, Chain, Account>> {
  const acct = await relayerAccount();
  return createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(acct.privateKey as Hex) });
}

async function accountSeq(address: string) {
  const r = await fetch(`${NET.rest}/cosmos/auth/v1beta1/accounts/${address}`);
  const j: any = await r.json();
  const a = j.account?.base_account ?? j.account;
  if (!a?.account_number) throw new Error("account not found: " + JSON.stringify(j));
  return { accountNumber: BigInt(a.account_number), sequence: BigInt(a.sequence ?? 0) };
}

/** Sign hybrid (secp256k1 + ML-DSA-87) and broadcast native-lane messages. */
export async function sendNative(
  account: UnifiedAccount, messages: any[], gas: number, feeUqor: number,
  opts: { signMode?: "hybrid" | "classical"; registry?: any } = {},
) {
  const signer = new EthNativeSigner(account, { signMode: opts.signMode ?? "hybrid", rest: NET.rest, ...(opts.registry ? { registry: opts.registry } : {}) });
  const client = await StargateClient.connect(NET.rpc);
  try {
    const { accountNumber, sequence } = await accountSeq(account.cosmos);
    return await signer.signAndBroadcast(client as any, {
      chainId: NET.chainId,
      accountNumber,
      sequence,
      messages,
      fee: { amount: [{ denom: "uqor", amount: String(feeUqor) }], gas: String(gas) },
    });
  } finally {
    client.disconnect();
  }
}

/** Open (replace) the relayer's EVM authorisation window. Empty targets = unscoped (needed for contract creation). */
export async function openWindow(opts: { blocks: number; maxTxs: number; maxValueUqor: number; targets?: string[] }) {
  const acct = await relayerAccount();
  const msg = openEvmWindowMsg({
    sender: acct.cosmos,
    blocks: BigInt(opts.blocks),
    maxTxs: BigInt(opts.maxTxs),
    maxValue: String(opts.maxValueUqor),
    ...(opts.targets?.length ? { allowedTargets: opts.targets } : {}),
  });
  // gas/fee from docs.qorechain.io/developer-guide/evm-window-reference
  const res = await sendNative(acct, [msg], 400000, 80000);
  if (res.code !== 0) throw new Error(`open window failed code ${res.code}: ${res.rawLog}`);
  return { txHash: res.transactionHash, height: res.height, window: await windowStatus() };
}

export async function windowStatus(): Promise<EvmWindow> {
  const acct = await relayerAccount();
  return evmWindowStatus({ rest: NET.rest, address: acct.cosmos });
}

export const json = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
export const txUrl = (hash: string) => `${NET.explorer}/tx/${hash}`;

// ----- any account (relay-self): the same steps the BRONT relayer took, for someone else's own account -----
// @qorechain/sdk 0.14.0: generateMnemonic, deriveUnifiedAccount, fetchPqcStatus, buildRegisterPqcKeyMsg,
// signProofOfPossession, openEvmWindowMsg (node_modules/@qorechain/sdk/dist/index.d.ts); flow = spike S3 / apps/agent/src/fix.ts.
export async function newMnemonic(): Promise<string> {
  const { generateMnemonic } = await import("@qorechain/sdk");
  return generateMnemonic();
}
export const accountFromMnemonic = (mnemonic: string) => deriveUnifiedAccount(mnemonic, 0);

export async function pqcRegistered(account: UnifiedAccount): Promise<boolean> {
  const { fetchPqcStatus } = await import("@qorechain/sdk");
  return (await fetchPqcStatus({ rest: NET.rest, address: account.cosmos })).registered;
}

/** One-time ML-DSA-87 key registration (classical by necessity: the chain has no ML-DSA key for the account yet). */
export async function registerPqcKey(account: UnifiedAccount) {
  const { buildRegisterPqcKeyMsg, signProofOfPossession } = await import("@qorechain/sdk");
  const { hexToBytes } = await import("viem");
  const proofOfPossession = signProofOfPossession({ chainId: NET.chainId, account: account.cosmos, algorithmId: 1, keypair: account.pqc });
  const msg = buildRegisterPqcKeyMsg(account.cosmos, { pqcKeypair: account.pqc, ecdsaPubkey: hexToBytes(account.publicKey as Hex), keyType: "hybrid", proofOfPossession });
  return sendNative(account, [msg], 600000, 60000, { signMode: "classical" });
}

/** Open (replace) an EVM window for ANY account, hybrid-signed. */
export async function openWindowFor(account: UnifiedAccount, opts: { blocks: number; maxTxs: number; maxValueUqor: number; targets?: string[] }) {
  const msg = openEvmWindowMsg({
    sender: account.cosmos, blocks: BigInt(opts.blocks), maxTxs: BigInt(opts.maxTxs), maxValue: String(opts.maxValueUqor),
    ...(opts.targets?.length ? { allowedTargets: opts.targets } : {}),
  });
  return sendNative(account, [msg], 400000, 80000);
}

export async function uqorBalance(address: string): Promise<bigint> {
  const j: any = await (await fetch(`${NET.rest}/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=uqor`)).json();
  return BigInt(j.balance?.amount ?? 0);
}
