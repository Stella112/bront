// Spike S5 + P0.5: generate the relayer/deployer demo account (if .env has none)
// and show the qor1 <-> 0x mapping for the same key.
// API sources (node_modules/@qorechain/sdk/dist/index.d.ts, v0.14.0):
//   generateMnemonic(strength?)            line ~2353
//   deriveUnifiedAccount(mnemonic, index?) line ~2496 (HD m/44'/60'/0'/0/{index})
//   qoreAddresses({ cosmos | evm | hex })  line ~2480
// node_modules/@qorechain/evm/dist/window.d.ts: toQorAddress / toEvmAddress
// Prints ONLY public data. The mnemonic is written to ../.env (git-ignored) and never printed.
import { readFileSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import { generateMnemonic, deriveUnifiedAccount, qoreAddresses } from "@qorechain/sdk";
import { toQorAddress, toEvmAddress } from "@qorechain/evm/window";

const envPath = new URL("../.env", import.meta.url);
const examplePath = new URL("../.env.example", import.meta.url);
if (!existsSync(envPath)) copyFileSync(examplePath, envPath);
let env = readFileSync(envPath, "utf8");

let mnemonic = (env.match(/^RELAYER_MNEMONIC=(.*)$/m) || [])[1]?.trim();
let created = false;
if (!mnemonic) {
  mnemonic = generateMnemonic(256);
  env = env.replace(/^RELAYER_MNEMONIC=.*$/m, `RELAYER_MNEMONIC=${mnemonic}`);
  writeFileSync(envPath, env);
  created = true;
}

const acct = await deriveUnifiedAccount(mnemonic, 0);
const fromCosmos = qoreAddresses({ cosmos: acct.cosmos });
const hex20 = Buffer.from(acct.addressBytes).toString("hex");

console.log(JSON.stringify({
  createdNewMnemonic: created,
  hdPath: "m/44'/60'/0'/0/0",
  qor1: acct.cosmos,
  evm: acct.evm,
  addressBytesHex: hex20,
  roundTrip_qor1_to_0x: fromCosmos.evm,
  evmPkg_toEvmAddress: toEvmAddress(acct.cosmos),
  evmPkg_toQorAddress: toQorAddress(acct.evm),
  pqcPublicKeyBytes: acct.pqc.publicKey.length,
}, null, 2));

const pass =
  fromCosmos.evm.toLowerCase() === acct.evm.toLowerCase() &&
  toEvmAddress(acct.cosmos) === acct.evm.toLowerCase() &&
  toQorAddress(acct.evm) === acct.cosmos;
console.log(pass ? "S5 PASS" : "S5 FAIL");
process.exit(pass ? 0 : 1);
