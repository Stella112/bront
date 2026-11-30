// Spike S4 negative: with a window scoped to PQProbe, a tx to any other target must be refused
// (docs.qorechain.io/developer-guide/evm-window-reference: out of scope -> pqc code 27).
// classifyEvmWindowRejection: @qorechain/evm/window (window.d.ts).
import { createWalletClient, http, defineChain, encodeFunctionData, erc20Abi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { classifyEvmWindowRejection } from "@qorechain/evm/window";
import { NET, relayerAccount, json } from "./chain.mjs";

const diana = defineChain({ id: NET.evmChainId, name: "diana", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 }, rpcUrls: { default: { http: [NET.evmRpc] } } });
const acct = await relayerAccount();
const wallet = createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(acct.privateKey) });
const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
let result;
try {
  const h = await wallet.sendTransaction({
    to: FUSD, gas: 100000n,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [acct.evm, 0n] }),
  });
  result = { refused: false, txHash: h };
} catch (e) {
  const msg = (e.details || e.shortMessage || e.message || "").slice(0, 300);
  result = { refused: true, classified: classifyEvmWindowRejection(e) ?? null, error: msg };
}
console.log(json(result));
console.log(result.refused ? "S4-negative PASS" : "S4-negative FAIL");
