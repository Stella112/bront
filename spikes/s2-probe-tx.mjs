// Spike S2 (on-chain) and S4 (inside a scoped window).
// Usage: node s2-probe-tx.mjs deploy            -> deploys PQProbe, prints address
//        node s2-probe-tx.mjs call <probeAddr>  -> good verifyOrRevert tx (expect success) + tampered (expect revert)
// Artifact: contracts/out/PQProbe.sol/PQProbe.json (forge build). viem: https://viem.sh
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, http, defineChain, encodeFunctionData } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { NET, relayerAccount, json } from "./chain.mjs";

const diana = defineChain({
  id: NET.evmChainId, name: "QoreChain Diana testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [NET.evmRpc] } },
});
const art = JSON.parse(readFileSync(new URL("../contracts/out/PQProbe.sol/PQProbe.json", import.meta.url), "utf8"));
const v = JSON.parse(readFileSync(new URL("../test-vectors/s8-encoding.json", import.meta.url), "utf8"));

const acct = await relayerAccount();
const account = privateKeyToAccount(acct.privateKey);
const pub = createPublicClient({ chain: diana, transport: http() });
const wallet = createWalletClient({ chain: diana, transport: http(), account });

const [mode, probe] = process.argv.slice(2);
const out = {};
if (mode === "deploy") {
  const hash = await wallet.deployContract({ abi: art.abi, bytecode: art.bytecode.object });
  const r = await pub.waitForTransactionReceipt({ hash });
  Object.assign(out, { deployTx: hash, status: r.status, contract: r.contractAddress, gasUsed: r.gasUsed, block: r.blockNumber });
} else if (mode === "call") {
  // Good signature: must succeed and emit Verified.
  const goodHash = await wallet.writeContract({
    address: probe, abi: art.abi, functionName: "verifyOrRevert", args: [v.pubkey, v.signature, v.message],
  });
  const g = await pub.waitForTransactionReceipt({ hash: goodHash });
  // Tampered message: must REVERT on-chain. Fixed gas so it is mined instead of failing estimation.
  const badHash = await wallet.sendTransaction({
    to: probe, gas: 500000n,
    data: encodeFunctionData({ abi: art.abi, functionName: "verifyOrRevert", args: [v.pubkey, v.signature, v.tamperedMessage] }),
  });
  const b = await pub.waitForTransactionReceipt({ hash: badHash });
  const count = await pub.readContract({ address: probe, abi: art.abi, functionName: "verifiedCount" });
  const ks = await pub.readContract({ address: probe, abi: art.abi, functionName: "keyStatus", args: [account.address] });
  const verifiedLog = g.logs.find((l) => l.address.toLowerCase() === probe.toLowerCase());
  Object.assign(out, {
    goodTx: goodHash, goodStatus: g.status, goodGasUsed: g.gasUsed,
    precompileGasInsideContract: verifiedLog ? BigInt("0x" + verifiedLog.data.slice(-64)) : null,
    tamperedTx: badHash, tamperedStatus: b.status, tamperedGasUsed: b.gasUsed,
    verifiedCount: count,
    keyStatusFromContract: { registered: ks[0], algorithmId: ks[1], pubkeyBytes: (ks[2].length - 2) / 2, possessionProven: ks[3] },
  });
}
console.log(json(out));
