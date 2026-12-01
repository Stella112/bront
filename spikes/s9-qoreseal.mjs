// Spike S9 (change order 9.3): QoreSeal ML-KEM-1024 envelopes + the chain's KEM key registry, for machines.
// API sources (installed package, node_modules/@qorechain/qoreseal@0.1.0):
//   dist/envelope-*.d.ts: sealKeysFromSeed, deriveSealKeys, seal({chainId,purpose,recipients,plaintext,mode}), open, parseEnvelope
//   dist/index.d.ts: buildRegisterKemKeyMessage({sender, mlkemPublicKey}) -> {typeUrl, value: Uint8Array},
//                    MSG_REGISTER_KEM_KEY_TYPE_URL, isQoreSealError(err, code), describeKemRegistryError
//   dist/network.d.ts: fetchKemKey({rest, address}) (REST /qorechain/pqc/v1/kem/{address})
//   README: "The KEM key registry is available on testnet".
// Account bootstrap = spike S3 (MsgRegisterPQCKeyV2 classical, then hybrid txs) — @qorechain/sdk 0.14.0.
//
// Part A (offline): seal a bundle to 2 machine keys (mode "mlkem", raw ML-KEM-1024 keys as on-chain bindKemKey emits),
//   both open it; a non-recipient gets NOT_A_RECIPIENT; a flipped ciphertext byte fails.
// Part B (on-chain): a DEMO machine account (HD index 9 of the demo relayer mnemonic — testnet only, never Maris's
//   wallet) is funded with 1 QOR, registers its ML-DSA-87 key (classical bootstrap), then registers an ML-KEM-1024
//   key with MsgRegisterKEMKey (hybrid); read back with fetchKemKey and compared.
// Prints only public data.
import { qorechainRegistry, deriveUnifiedAccount, fetchPqcStatus, buildRegisterPqcKeyMsg, signProofOfPossession } from "@qorechain/sdk";
import { sealKeysFromSeed, seal, open, isQoreSealError, buildRegisterKemKeyMessage, MSG_REGISTER_KEM_KEY_TYPE_URL } from "@qorechain/qoreseal";
import { fetchKemKey } from "@qorechain/qoreseal/network";
import { hexToBytes, keccak256, toHex } from "viem";
import { randomBytes } from "node:crypto";
import { NET, loadEnv, relayerAccount, sendNative, json } from "./chain.mjs";

const out = { partA: {}, partB: {} };
const CHAIN = NET.chainId, PURPOSE = "bront-fix-v1";

// ---------------- Part A: offline
const m1 = sealKeysFromSeed(randomBytes(32)), m2 = sealKeysFromSeed(randomBytes(32)), outsider = sealKeysFromSeed(randomBytes(32));
const bundle = randomBytes(200_000); // ~ an agent tarball
const env = seal({ chainId: CHAIN, purpose: PURPOSE, mode: "mlkem", recipients: [{ mlkemPublicKey: m1.mlkemPublicKey }, { mlkemPublicKey: m2.mlkemPublicKey }], plaintext: bundle });
const eq = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0;
out.partA.envelopeBytes = env.length;
out.partA.kemPublicKeyBytes = m1.mlkemPublicKey.length;
out.partA.recipient1Opens = eq(open({ chainId: CHAIN, purpose: PURPOSE, envelope: env, keys: m1 }), bundle);
out.partA.recipient2Opens = eq(open({ chainId: CHAIN, purpose: PURPOSE, envelope: env, keys: m2 }), bundle);
try { open({ chainId: CHAIN, purpose: PURPOSE, envelope: env, keys: outsider }); out.partA.outsider = "OPENED (bad)"; }
catch (e) { out.partA.outsider = isQoreSealError(e) ? e.code : String(e); }
const tampered = Uint8Array.from(env); tampered[tampered.length - 5] ^= 1;
try { open({ chainId: CHAIN, purpose: PURPOSE, envelope: tampered, keys: m1 }); out.partA.tampered = "OPENED (bad)"; }
catch (e) { out.partA.tampered = isQoreSealError(e) ? e.code : String(e); }
try { open({ chainId: CHAIN, purpose: "other-purpose", envelope: env, keys: m1 }); out.partA.wrongPurpose = "OPENED (bad)"; }
catch (e) { out.partA.wrongPurpose = isQoreSealError(e) ? e.code : String(e); }
const passA = out.partA.recipient1Opens && out.partA.recipient2Opens && out.partA.outsider === "NOT_A_RECIPIENT" && out.partA.tampered !== "OPENED (bad)";

// ---------------- Part B: on-chain KEM registry for a machine account
const relayer = await relayerAccount();
const machine = await deriveUnifiedAccount(loadEnv().RELAYER_MNEMONIC, 9);
out.partB.machineAccount = machine.cosmos;
const bal = async (a) => BigInt((await (await fetch(`${NET.rest}/cosmos/bank/v1beta1/balances/${a}/by_denom?denom=uqor`)).json()).balance?.amount ?? 0);
if ((await bal(machine.cosmos)) < 300_000n) {
  const send = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: relayer.cosmos, toAddress: machine.cosmos, amount: [{ denom: "uqor", amount: "1000000" }] } };
  const t = await sendNative(relayer, [send], { signMode: "hybrid", gas: 300000, feeUqor: 60000 });
  out.partB.fund = { code: t.code, txHash: t.transactionHash, rawLog: t.code ? t.rawLog : undefined };
}
out.partB.balanceUqor = (await bal(machine.cosmos)).toString();
if (!(await fetchPqcStatus({ rest: NET.rest, address: machine.cosmos })).registered) {
  const ecdsaPubkey = hexToBytes(machine.publicKey);
  const proofOfPossession = signProofOfPossession({ chainId: NET.chainId, account: machine.cosmos, algorithmId: 1, keypair: machine.pqc });
  const msg = buildRegisterPqcKeyMsg(machine.cosmos, { pqcKeypair: machine.pqc, ecdsaPubkey, keyType: "hybrid", proofOfPossession });
  const t = await sendNative(machine, [msg], { signMode: "classical", gas: 600000, feeUqor: 60000 });
  out.partB.registerPqc = { code: t.code, txHash: t.transactionHash, rawLog: t.code ? t.rawLog : undefined };
}
const kem = sealKeysFromSeed(hexToBytes(keccak256(toHex("bront spike s9 kem seed (public test value)"))));
const kemMsg = buildRegisterKemKeyMessage({ sender: machine.cosmos, mlkemPublicKey: kem.mlkemPublicKey });
// pre-encoded Any: a pass-through GeneratedType so EthNativeSigner's registry accepts it (pattern from S6)
const passthrough = { encode: (v) => ({ finish: () => v }), decode: (b) => b, fromPartial: (v) => v };
const registry = qorechainRegistry([[MSG_REGISTER_KEM_KEY_TYPE_URL, passthrough]]);
const t = await sendNative(machine, [{ typeUrl: kemMsg.typeUrl, value: kemMsg.value }], { signMode: "hybrid", gas: 400000, feeUqor: 80000, registry });
out.partB.registerKem = { code: t.code, txHash: t.transactionHash, gasUsed: t.gasUsed, rawLog: t.code ? t.rawLog : undefined };
await new Promise((r) => setTimeout(r, 4000));
const st = await fetchKemKey({ rest: NET.rest, address: machine.cosmos });
out.partB.readBack = { registered: st.registered, algorithmId: st.algorithmId, algorithmName: st.algorithmName, matches: st.publicKey ? eq(st.publicKey, kem.mlkemPublicKey) : false };
const passB = t.code === 0 && out.partB.readBack.matches;

console.log(json(out));
console.log(`S9 partA ${passA ? "PASS" : "FAIL"} · partB ${passB ? "PASS" : "FAIL"}`);
process.exit(passA && passB ? 0 : 1);
