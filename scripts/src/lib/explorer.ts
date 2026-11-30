// explore.qore.network indexes transactions by their COSMOS hash (an EVM 0x hash is "not found"),
// and shows Diana only when its network switch is set to Testnet (checked in the browser, 2026-11-30).
// Map an EVM tx hash -> Cosmos tx hash via REST tx search on the ethereum_tx.ethereumTxHash event
// (attribute verified: query returned the MsgEthereumTx for a known EVM hash).
import { NET } from "./chain.js";

export async function cosmosHashOf(evmHash: string): Promise<string | undefined> {
  const q = encodeURIComponent(`ethereum_tx.ethereumTxHash='${evmHash}'`);
  for (let i = 0; i < 5; i++) {
    const r = await fetch(`${NET.rest}/cosmos/tx/v1beta1/txs?query=${q}&limit=1`);
    const j: any = await r.json();
    const t = j.tx_responses?.[0];
    if (t) return t.txhash as string;
    await new Promise((res) => setTimeout(res, 1500));
  }
  return undefined;
}

export const explorerTx = (cosmosHash: string) => `${NET.explorer}/tx/${cosmosHash}`;
export const explorerAddress = (addr: string) => `${NET.explorer}/address/${addr}`;
