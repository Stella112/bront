// Open (or replace) the relayer's EVM authorisation window. Hybrid-signed (secp256k1 + ML-DSA-87).
// Usage: node window.mjs <blocks> <maxTxs> <maxValueUqor> [0xTarget1,0xTarget2]
//        node window.mjs status
// API: @qorechain/sdk openEvmWindowMsg (index.d.ts ~3539), evmWindowStatus (@qorechain/evm/window).
// Gas/fee from docs.qorechain.io/developer-guide/evm-window-reference (gas 400000, fees 80000uqor).
import { openEvmWindowMsg } from "@qorechain/sdk";
import { evmWindowStatus } from "@qorechain/evm/window";
import { NET, relayerAccount, sendNative, json } from "./chain.mjs";

const acct = await relayerAccount();
const [blocks, maxTxs, maxValue, targets] = process.argv.slice(2);
let tx = null;
if (blocks !== "status") {
  const msg = openEvmWindowMsg({
    sender: acct.cosmos,
    blocks: BigInt(blocks),
    maxTxs: BigInt(maxTxs),
    maxValue: String(maxValue),
    ...(targets ? { allowedTargets: targets.split(",") } : {}),
  });
  tx = await sendNative(acct, [msg], { signMode: "hybrid", gas: 400000, feeUqor: 80000 });
}
const w = await evmWindowStatus({ rest: NET.rest, address: acct.cosmos });
console.log(json({
  tx: tx && { code: tx.code, txHash: tx.transactionHash, height: tx.height, rawLog: tx.code ? tx.rawLog : undefined },
  window: w,
}));
