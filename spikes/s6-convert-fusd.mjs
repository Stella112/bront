// Spike S6: convert faucet fUSD (bank denom erc20:0x9714…) into the fUSD ERC-20 on the EVM lane.
// Message: cosmos.evm.erc20.v1.MsgConvertCoin { Coin coin = 1; string receiver = 2 (hex); string sender = 3 (bech32) }
//   source: https://raw.githubusercontent.com/cosmos/evm/v0.6.0/proto/cosmos/evm/erc20/v1/tx.proto (line 67)
//   chain build dep: github.com/cosmos/evm v0.6.0 (REST /cosmos/base/tendermint/v1beta1/node_info)
// Not in @qorechain/sdk's registry, so we register a minimal GeneratedType (encoder only is used for signing).
// Native-lane txs after key registration must be hybrid-signed (EthNativeSigner default).
import { BinaryWriter, BinaryReader } from "cosmjs-types/binary";
import { Coin } from "cosmjs-types/cosmos/base/v1beta1/coin";
import { qorechainRegistry } from "@qorechain/sdk";
import { createPublicClient, http, erc20Abi } from "viem";
import { NET, relayerAccount, sendNative, json } from "./chain.mjs";

const TYPE_URL = "/cosmos.evm.erc20.v1.MsgConvertCoin";
const MsgConvertCoin = {
  encode(m, w = BinaryWriter.create()) {
    if (m.coin) Coin.encode(m.coin, w.uint32(10).fork()).ldelim();
    if (m.receiver) w.uint32(18).string(m.receiver);
    if (m.sender) w.uint32(26).string(m.sender);
    return w;
  },
  decode(input) {
    const r = input instanceof BinaryReader ? input : new BinaryReader(input);
    const m = { coin: undefined, receiver: "", sender: "" };
    while (r.pos < r.len) {
      const tag = r.uint32();
      if (tag >>> 3 === 1) m.coin = Coin.decode(r, r.uint32());
      else if (tag >>> 3 === 2) m.receiver = r.string();
      else if (tag >>> 3 === 3) m.sender = r.string();
      else r.skipType(tag & 7);
    }
    return m;
  },
  fromPartial: (o) => ({ coin: o.coin ? Coin.fromPartial(o.coin) : undefined, receiver: o.receiver ?? "", sender: o.sender ?? "" }),
};

const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA"; // docs.qorechain.io/dashboard/faucet
const DENOM = `erc20:${FUSD}`;
const acct = await relayerAccount();
const amount = process.argv[2] ?? "1000000000"; // 1000 fUSD (6 decimals)

const pub = createPublicClient({ transport: http(NET.evmRpc) });
const before = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [acct.evm] });
const registry = qorechainRegistry([[TYPE_URL, MsgConvertCoin]]);
const tx = await sendNative(acct, [{ typeUrl: TYPE_URL, value: { coin: { denom: DENOM, amount }, receiver: acct.evm, sender: acct.cosmos } }],
  { signMode: "hybrid", gas: 1000000, feeUqor: 100000, registry });
await new Promise((r) => setTimeout(r, 3000));
const after = await pub.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [acct.evm] });
console.log(json({ tx: { code: tx.code, txHash: tx.transactionHash, height: tx.height, gasUsed: tx.gasUsed, rawLog: tx.code ? tx.rawLog : undefined },
  erc20BalanceBefore: before, erc20BalanceAfter: after }));
console.log(tx.code === 0 && after - before === BigInt(amount) ? "S6 PASS" : "S6 FAIL");
