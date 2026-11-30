// Spike S3: register the relayer's ML-DSA-87 key (with proof of possession), then read it back
// via REST and via the pqcKeyStatus precompile (0x...0a02, 4-value ABI confirmed in S2 read probe).
// API sources (node_modules/@qorechain/sdk/dist/index.d.ts v0.14.0):
//   fetchPqcStatus ~16084, buildRegisterPqcKeyMsg ~16230, signProofOfPossession ~3705,
//   validateClassicalKeyForSender ~3738. Registration is classical-signed (bootstrap-exempt, ~5441).
// Gas/fee from docs.qorechain.io/developer-guide/post-quantum-signing (gas 600000, fees 60000uqor).
import { fetchPqcStatus, buildRegisterPqcKeyMsg, signProofOfPossession, validateClassicalKeyForSender } from "@qorechain/sdk";
import { createPublicClient, http, encodeFunctionData, decodeAbiParameters, parseAbi, keccak256, toHex, hexToBytes } from "viem";
import { NET, relayerAccount, sendNative, json } from "./chain.mjs";

const acct = await relayerAccount();
const before = await fetchPqcStatus({ rest: NET.rest, address: acct.cosmos });
let tx = null;
if (!before.registered) {
  const ecdsaPubkey = hexToBytes(acct.publicKey);
  const rule = validateClassicalKeyForSender(acct.cosmos, ecdsaPubkey);
  const proofOfPossession = signProofOfPossession({
    chainId: NET.chainId, account: acct.cosmos, algorithmId: 1, keypair: acct.pqc,
  });
  const msg = buildRegisterPqcKeyMsg(acct.cosmos, {
    pqcKeypair: acct.pqc, ecdsaPubkey, keyType: "hybrid", proofOfPossession,
  });
  tx = await sendNative(acct, [msg], { signMode: "classical", gas: 600000, feeUqor: 60000 });
  tx.ecdsaRule = rule;
}

const after = await fetchPqcStatus({ rest: NET.rest, address: acct.cosmos });
const client = createPublicClient({ transport: http(NET.evmRpc) });
const raw = await client.call({
  to: "0x0000000000000000000000000000000000000a02",
  data: encodeFunctionData({ abi: parseAbi(["function pqcKeyStatus(address)"]), functionName: "pqcKeyStatus", args: [acct.evm] }),
});
const [registered, algorithmId, pubkey, possessionProven] = decodeAbiParameters(
  [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }], raw.data);

console.log(json({
  account: { qor1: acct.cosmos, evm: acct.evm },
  tx: tx && { code: tx.code, txHash: tx.transactionHash, height: tx.height, gasUsed: tx.gasUsed, rawLog: tx.code ? tx.rawLog : undefined, ecdsaRule: tx.ecdsaRule },
  restBefore: { registered: before.registered },
  restAfter: { registered: after.registered, algorithmId: after.algorithmId, possessionProven: after.possessionProven },
  precompile0x0a02: {
    registered, algorithmId, pubkeyBytes: (pubkey.length - 2) / 2, possessionProven,
    pubkeyMatchesLocal: keccak256(pubkey) === keccak256(toHex(acct.pqc.publicKey)),
  },
}));
const pass = registered && algorithmId === 1 && possessionProven && keccak256(pubkey) === keccak256(toHex(acct.pqc.publicKey));
console.log(pass ? "S3 PASS" : "S3 FAIL");
process.exit(pass ? 0 : 1);
