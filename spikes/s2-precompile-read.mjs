// Spike S2 (read-only part) + S3 ABI probe + S6 token probe, all via eth_call (no window/funds needed:
// docs.qorechain.io/developer-guide/evm-development says reads and eth_call need neither key nor window).
// Precompile ABIs: docs.qorechain.io/developer-guide/evm-precompiles
// Helper: @qorechain/evm pqcVerify(client, {pubkey, signature, message}) (node_modules/@qorechain/evm/dist/index.d.ts:522)
import { readFileSync } from "node:fs";
import {
  createPublicClient, http, encodeFunctionData, decodeAbiParameters, parseAbi, erc20Abi,
} from "viem";
import { pqcVerify } from "@qorechain/evm";

const RPC = "https://evm-testnet.qore.host";
const PQC_VERIFY = "0x0000000000000000000000000000000000000a01";
const PQC_STATUS = "0x0000000000000000000000000000000000000a02";
const FUSD = "0x97143B771D34ddb9130b807b135Ae675A5a963CA"; // docs.qorechain.io/dashboard/faucet

const client = createPublicClient({ transport: http(RPC) });
const v = JSON.parse(readFileSync(new URL("../test-vectors/s8-encoding.json", import.meta.url), "utf8"));

const abi = parseAbi(["function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool)"]);
const data = encodeFunctionData({ abi, functionName: "pqcVerify", args: [v.pubkey, v.signature, v.message] });
const dataT = encodeFunctionData({ abi, functionName: "pqcVerify", args: [v.pubkey, v.signature, v.tamperedMessage] });

const good = await pqcVerify(client, { pubkey: v.pubkey, signature: v.signature, message: v.message });
const bad = await pqcVerify(client, { pubkey: v.pubkey, signature: v.signature, message: v.tamperedMessage });
const rawGood = await client.call({ to: PQC_VERIFY, data });
const rawBad = await client.call({ to: PQC_VERIFY, data: dataT });
let gasGood = null;
try { gasGood = await client.estimateGas({ to: PQC_VERIFY, data, account: "0x0000000000000000000000000000000000000001" }); }
catch (e) { gasGood = "estimateGas error: " + (e.shortMessage || e.message); }
const inputBytes = (data.length - 2) / 2 - 4; // minus selector

// S3: raw pqcKeyStatus return for an unregistered account (relayer before registration)
const relayer = "0xF0484a75c2159AC693883C6d28866CEA9CD5EC50";
const statusData = encodeFunctionData({
  abi: parseAbi(["function pqcKeyStatus(address) view returns (bool)"]), functionName: "pqcKeyStatus", args: [relayer],
});
const rawStatus = await client.call({ to: PQC_STATUS, data: statusData });
let decoded4 = null, decoded3 = null;
try { decoded4 = decodeAbiParameters([{type:"bool"},{type:"uint8"},{type:"bytes"},{type:"bool"}], rawStatus.data); } catch (e) { decoded4 = "decode error: " + e.shortMessage; }
try { decoded3 = decodeAbiParameters([{type:"bool"},{type:"uint8"},{type:"bytes"}], rawStatus.data); } catch (e) { decoded3 = "decode error: " + e.shortMessage; }

// S6: is fUSD a live ERC-20 on the EVM lane?
const code = await client.getCode({ address: FUSD });
let token = {};
try {
  token = {
    name: await client.readContract({ address: FUSD, abi: erc20Abi, functionName: "name" }),
    symbol: await client.readContract({ address: FUSD, abi: erc20Abi, functionName: "symbol" }),
    decimals: await client.readContract({ address: FUSD, abi: erc20Abi, functionName: "decimals" }),
    totalSupply: (await client.readContract({ address: FUSD, abi: erc20Abi, functionName: "totalSupply" })).toString(),
  };
} catch (e) { token = { error: e.shortMessage || e.message }; }

const block = await client.getBlockNumber();
console.log(JSON.stringify({
  block: block.toString(),
  S2: { kitHelperGood: good, kitHelperTampered: bad, rawGood: rawGood.data, rawTampered: rawBad.data,
        abiInputBytes: inputBytes, formulaGas_25000_plus_8perByte: 25000 + 8 * inputBytes,
        estimateGasWholeTx: typeof gasGood === "bigint" ? gasGood.toString() : gasGood },
  S3: { rawReturnBytes: rawStatus.data ? (rawStatus.data.length - 2) / 2 : 0, rawStatus: rawStatus.data,
        as4: decoded4, as3: decoded3 },
  S6: { fusdCodeBytes: code ? (code.length - 2) / 2 : 0, token },
}, (k, x) => typeof x === "bigint" ? x.toString() : x, 2));
console.log(good === true && bad === false ? "S2(read) PASS" : "S2(read) FAIL");
