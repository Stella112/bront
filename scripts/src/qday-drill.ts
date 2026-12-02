// Q-Day drill, run by us on Diana: an attacker recovers the classical ECDSA (secp256k1) key of BRONT's drill
// account and tries to take what it can. Shows, with real transactions, what that key can and cannot move.
//
// The drill account is a normal BRONT account set up exactly like the relayer (relay-self pattern,
// apps/relayer/src/relay-self.ts): ML-DSA-87 key registered on the native lane, EVM window opened by a hybrid
// (secp256k1 + ML-DSA-87) native tx and scoped to the BRONT contracts. It funds a drill machine in MachineWallet v6.
// Its mnemonic lives in keys/qday-drill.mnemonic (git-ignored) and is never printed.
//
//   node scripts/dist/qday-drill.js setup    defender: create/fund the drill account, register its PQC key, open its
//                                            scoped window, register a drill machine (demo class, maker credential),
//                                            move 0.05 fUSD in and deposit all of it for the drill machine
//   node scripts/dist/qday-drill.js attack   attacker: holds ONLY the drill account's ECDSA private key (plus public
//                                            chain data) and tries every route below; writes evidence/qday-drill.json
//   node scripts/dist/qday-drill.js status   addresses and balances only
//
// Attack routes:
//   EVM  A1 withdraw the drill machine's balance, signing as machine + operator with the attacker's own ML-DSA key
//        A2 withdraw with the machine's real public key (read from chain) and a forged signature
//        A3 transfer fUSD held directly by the drill account
//        A4 send QOR from the drill account to the attacker over EVM (address outside the window's targets)
//   NAT  A5 bank send QOR, signed classical-only (secp256k1)
//        A6 open an UNSCOPED EVM window, signed classical-only
//        A7 bank send QOR, signed hybrid with the attacker's own ML-DSA key (the real one is not recoverable)
//        A8 replace the account's registered ML-DSA key with the attacker's, signed classical-only
// Every outcome is recorded as it actually happened, success or refusal. Testnet only.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createWalletClient, decodeErrorResult, encodeFunctionData, erc20Abi, http, keccak256, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { openEvmWindowMsg, type UnifiedAccount } from "@qorechain/sdk";
import { evmWindowStatus } from "@qorechain/evm/window";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign } from "@bront/pq";
import {
  NET, accountFromMnemonic, diana, json, newMnemonic, openWindowFor, pqcRegistered, publicClient, registerPqcKey, relayerAccount,
  repoPath, sendNative, uqorBalance, walletClient, cosmosHashOf, explorerTx,
} from "./lib/index.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { ABI, bront } from "./lib/contracts.js";

const KEYS = repoPath("keys/");
const MNEMONIC = repoPath("keys/qday-drill.mnemonic");
const MACHINE_SEED = repoPath("keys/qday-drill-machine.seed");
const { d, at } = bront();
const MW = d.contracts.MachineWallet as Address;
const FUSD = d.contracts.fUSD as Address;
const DEPOSIT = 50_000n; // 0.05 fUSD (6 decimals)

async function drillAccount(): Promise<UnifiedAccount> {
  if (!existsSync(MNEMONIC)) throw new Error("no drill account yet: run setup");
  return accountFromMnemonic(readFileSync(MNEMONIC, "utf8").trim());
}
function drillMachine() {
  if (!existsSync(MACHINE_SEED)) {
    mkdirSync(KEYS, { recursive: true });
    writeFileSync(MACHINE_SEED, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  const mk = keyFromSeed(Buffer.from(readFileSync(MACHINE_SEED, "utf8").trim(), "hex"));
  return { mk, machineId: keccak256(mk.publicKey) as Hex };
}
const fusdOf = (a: Address) => publicClient.readContract({ address: FUSD, abi: erc20Abi, functionName: "balanceOf", args: [a] });
const machineBal = (id: Hex) => publicClient.readContract({ address: MW, abi: ABI.MachineWallet, functionName: "balanceOf", args: [id] } as any) as Promise<bigint>;
const link = async (h: Hex) => { const c = await cosmosHashOf(h); return c ? explorerTx(c) : undefined; };
const dl = async () => (await publicClient.getBlock()).timestamp + 3600n;

const [cmd] = process.argv.slice(2);

if (cmd === "setup") {
  if (!existsSync(MNEMONIC)) {
    mkdirSync(KEYS, { recursive: true });
    writeFileSync(MNEMONIC, await newMnemonic(), { mode: 0o600 });
  }
  const D = await drillAccount();
  const relayer = await relayerAccount();
  const relayerWallet = await walletClient();
  const out: any = { drillAccount: { evm: D.evm, cosmos: D.cosmos }, steps: [] as any[] };
  const note = (s: any) => { out.steps.push(s); console.log("  " + JSON.stringify(s)); };

  // 1. a little test QOR for fees (from the BRONT relayer, testnet faucet funds)
  if ((await uqorBalance(D.cosmos)) < 2_000_000n) {
    const msg = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: relayer.cosmos, toAddress: D.cosmos, amount: [{ denom: "uqor", amount: "3000000" }] } };
    const t = await sendNative(relayer, [msg], 300000, 60000);
    if (t.code !== 0) throw new Error("fund failed: " + t.rawLog);
    note({ step: "relayer sends 3 test QOR to the drill account", cosmosHash: t.transactionHash });
  }
  // 2. ML-DSA-87 key registration (classical by necessity, as for every new QoreChain account)
  if (!(await pqcRegistered(D))) {
    const t = await registerPqcKey(D);
    if (t.code !== 0) throw new Error("register PQC failed: " + t.rawLog);
    note({ step: "drill account registers its ML-DSA-87 key (hybrid key, proof of possession)", cosmosHash: t.transactionHash });
  }
  // 3. EVM window: hybrid-signed, scoped to the BRONT contracts + fUSD (same targets as the relayer's scoped window)
  const targets = [d.contracts.ReleaseRegistry, d.contracts.FleetRegistry, d.contracts.Attestation, MW, FUSD].filter(Boolean) as string[];
  const w0 = await evmWindowStatus({ rest: NET.rest, address: D.cosmos });
  if (!w0.live || Number(w0.remainingBlocks) < 2000 || Number(w0.remainingTxs) < 20) {
    const t = await openWindowFor(D, { blocks: 17_280, maxTxs: 60, maxValueUqor: 3_000_000, targets });
    if (t.code !== 0) throw new Error("open window failed: " + t.rawLog);
    note({ step: "drill account opens a scoped EVM window (hybrid ML-DSA-87 native tx)", cosmosHash: t.transactionHash, targets });
  }
  // 4. drill machine (demo class nobody runs), registered with the Bront Devices maker credential
  const { mk, machineId } = drillMachine();
  out.drillMachine = machineId;
  const keys = loadDemoKeys();
  const cls = d.deviceClasses!["bront-journal-demo"] as Hex;
  const registered = await publicClient.readContract({ ...at("FleetRegistry"), functionName: "hasActiveCredential", args: [machineId] } as any).catch(() => false);
  if (!registered) {
    let n = BigInt(Date.now());
    while (await publicClient.readContract({ ...at("FleetRegistry"), functionName: "nonceUsed", args: [keyHash(keys.maker), n] } as any)) n++;
    const deadline = await dl();
    const zero = ("0x" + "0".repeat(64)) as Hex;
    const fleetDom = { chainId: 9800n, verifyingContract: d.contracts.FleetRegistry as Address };
    const cred = E.encodeRegisterMachine(fleetDom, { machineId, deviceClass: cls, machineKeyHash: keyHash(mk), kind: 0, serviceCategory: zero, nonce: n, deadline });
    const pop = E.encodeMachinePoP(fleetDom, { machineId, machineKeyHash: keyHash(mk) });
    const h = await relayerWallet.sendTransaction({ to: d.contracts.FleetRegistry as Address, gas: 2_000_000n,
      data: encodeFunctionData({ abi: ABI.FleetRegistry, functionName: "registerMachine", args: [machineId, cls, 0, zero, pubHex(mk), pubHex(keys.maker), sign(keys.maker, cred), sign(mk, pop), n, deadline] } as any) });
    const r = await publicClient.waitForTransactionReceipt({ hash: h });
    if (r.status !== "success") throw new Error("register drill machine reverted");
    recordTx(d, "qday drill setup: register the drill machine (demo class, maker credential)", h);
    note({ step: "register the drill machine", evmHash: h, explorerUrl: await link(h) });
  }
  // 5. move 0.05 fUSD to the drill account, then it deposits ALL of it for the drill machine (nothing left in the EOA)
  if ((await machineBal(machineId)) === 0n) {
    const h1 = await relayerWallet.sendTransaction({ to: FUSD, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [D.evm as Address, DEPOSIT] }) });
    await publicClient.waitForTransactionReceipt({ hash: h1 });
    recordTx(d, "qday drill setup: relayer sends 0.05 fUSD to the drill account", h1);
    const dw = createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(D.privateKey as Hex) });
    const h2 = await dw.sendTransaction({ to: FUSD, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [MW, DEPOSIT] }) });
    await publicClient.waitForTransactionReceipt({ hash: h2 });
    recordTx(d, "qday drill setup: drill account approves 0.05 fUSD for MachineWallet", h2);
    const h3 = await dw.sendTransaction({ to: MW, gas: 500_000n, data: encodeFunctionData({ abi: ABI.MachineWallet, functionName: "deposit", args: [machineId, DEPOSIT] } as any) });
    const r3 = await publicClient.waitForTransactionReceipt({ hash: h3 });
    if (r3.status !== "success") throw new Error("deposit reverted");
    recordTx(d, "qday drill setup: drill account deposits 0.05 fUSD for the drill machine", h3);
    note({ step: "drill account deposits all its fUSD for the drill machine", evmHashes: [h1, h2, h3] });
  }
  out.balances = { drillAccountUqor: String(await uqorBalance(D.cosmos)), drillAccountFusd: String(await fusdOf(D.evm as Address)), drillMachineFusd: String(await machineBal(machineId)) };
  out.window = await evmWindowStatus({ rest: NET.rest, address: D.cosmos });
  writeFileSync(repoPath("evidence/qday-drill-setup.json"), json(out));
  console.log(json(out));
} else if (cmd === "attack") {
  // ---------------- the attacker's knowledge: the ECDSA private key of the drill account, nothing else ----------------
  const stolenEcdsa = (await drillAccount()).privateKey as Hex;
  const victim = await drillAccount();
  const victimPublic = { cosmos: victim.cosmos, evm: victim.evm, addressBytes: victim.addressBytes, svm: victim.svm, publicKey: victim.publicKey }; // public anyway
  const attacker = await accountFromMnemonic(await newMnemonic()); // the attacker's own addresses and own ML-DSA key
  // what the attacker can build: the victim's identity with the ECDSA key, and the attacker's OWN ML-DSA key
  const forgedAccount = { ...victimPublic, privateKey: stolenEcdsa, pqc: attacker.pqc } as unknown as UnifiedAccount;
  const evm = createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(stolenEcdsa) });
  const { machineId } = drillMachine(); // machine id and public key are public on chain
  const machinePub = pubHex(drillMachine().mk);
  const thiefPq = keyFromSeed(randomBytes(32));
  const ATTACKER = attacker.evm as Address;
  const before = {
    drillAccountUqor: String(await uqorBalance(victim.cosmos)), drillAccountFusd: String(await fusdOf(victim.evm as Address)),
    drillMachineFusd: String(await machineBal(machineId)),
  };
  const results: any[] = [];
  const rec = (r: any) => { results.push(r); console.log(`  ${r.id} ${r.outcome}${r.reason ? `: ${r.reason}` : ""}`); };

  async function evmTry(id: string, what: string, to: Address, data: Hex, value = 0n) {
    let hash: Hex;
    try {
      hash = await evm.sendTransaction({ to, data, value, gas: 1_500_000n });
    } catch (e: any) {
      return rec({ id, lane: "evm", what, outcome: "refused before execution (no tx)", reason: String(e?.details ?? e?.shortMessage ?? e?.message).split("\n")[0].slice(0, 200) });
    }
    const r = await publicClient.waitForTransactionReceipt({ hash });
    let error: string | undefined;
    if (r.status === "reverted") {
      try { await publicClient.call({ to, data, value, account: evm.account, blockNumber: r.blockNumber - 1n }); } catch (e: any) {
        const raw = e?.cause?.data ?? e?.data ?? e?.cause?.cause?.data;
        for (const abi of [ABI.MachineWallet, erc20Abi as any, [{ type: "error", name: "ERC20InsufficientBalance", inputs: [{ type: "address" }, { type: "uint256" }, { type: "uint256" }] }]]) {
          try { error = (decodeErrorResult({ abi, data: raw }) as any).errorName; break; } catch { /* next */ }
        }
        error ??= String(e?.shortMessage ?? e).slice(0, 80);
      }
    }
    recordTx(d, `qday drill: attacker with the stolen ECDSA key ${what}${r.status === "reverted" && error ? ` -> reverts ${error}` : ""}`, hash);
    rec({ id, lane: "evm", what, outcome: r.status === "success" ? "WENT THROUGH" : "reverted on-chain", reason: error, evmHash: hash, explorerUrl: await link(hash) });
  }
  async function nativeTry(id: string, what: string, msgs: any[], signMode: "classical" | "hybrid") {
    try {
      const t = await sendNative(forgedAccount, msgs, 400000, 80000, { signMode });
      rec({ id, lane: "native", signMode, what, outcome: t.code === 0 ? "WENT THROUGH" : `refused by the chain (code ${t.code})`, reason: t.code === 0 ? undefined : String(t.rawLog).slice(0, 200), cosmosHash: t.transactionHash, explorerUrl: explorerTx(t.transactionHash) });
    } catch (e: any) {
      rec({ id, lane: "native", signMode, what, outcome: "refused at submission (no tx)", reason: String(e?.message ?? e).split("\n")[0].slice(0, 240) });
    }
  }

  const bal = await machineBal(machineId);
  const opPub = pubHex(loadDemoKeys().operator); // public
  let n = BigInt(Date.now());
  const deadline = await dl();
  const m = E.encodeWithdraw({ chainId: 9800n, verifyingContract: MW }, { machineId, to: ATTACKER, amount: bal, nonce: n, deadline });
  await evmTry("A1", "withdraws the drill machine's balance, signing as machine and operator with its own ML-DSA-87 key", MW,
    encodeFunctionData({ abi: ABI.MachineWallet, functionName: "withdraw", args: [machineId, ATTACKER, bal, n, deadline, pubHex(thiefPq), sign(thiefPq, m), pubHex(thiefPq), sign(thiefPq, m)] } as any));
  n++;
  const m2 = E.encodeWithdraw({ chainId: 9800n, verifyingContract: MW }, { machineId, to: ATTACKER, amount: bal, nonce: n, deadline });
  await evmTry("A2", "withdraws using the machine's and operator's real public keys with forged signatures", MW,
    encodeFunctionData({ abi: ABI.MachineWallet, functionName: "withdraw", args: [machineId, ATTACKER, bal, n, deadline, machinePub, sign(thiefPq, m2), opPub, sign(thiefPq, m2)] } as any));
  await evmTry("A3", "transfers fUSD held directly by the drill account", FUSD,
    encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [ATTACKER, 1n] }));
  await evmTry("A4", "sends 0.01 QOR to its own address over EVM (not a window target)", ATTACKER, "0x", 10_000_000_000_000_000n);

  const send = { typeUrl: "/cosmos.bank.v1beta1.MsgSend", value: { fromAddress: victim.cosmos, toAddress: attacker.cosmos, amount: [{ denom: "uqor", amount: "10000" }] } };
  await nativeTry("A5", "bank-sends 0.01 QOR to itself, signed with the ECDSA key only", [send], "classical");
  await nativeTry("A6", "opens an UNSCOPED EVM window (any target), signed with the ECDSA key only",
    [openEvmWindowMsg({ sender: victim.cosmos, blocks: 1000n, maxTxs: 10n, maxValue: "3000000" })], "classical");
  await nativeTry("A7", "bank-sends 0.01 QOR, signed hybrid with the attacker's own ML-DSA-87 key", [send], "hybrid");
  {
    const { buildRegisterPqcKeyMsg, signProofOfPossession } = await import("@qorechain/sdk");
    const { hexToBytes } = await import("viem");
    const pop = signProofOfPossession({ chainId: NET.chainId, account: victim.cosmos, algorithmId: 1, keypair: attacker.pqc });
    const msg = buildRegisterPqcKeyMsg(victim.cosmos, { pqcKeypair: attacker.pqc, ecdsaPubkey: hexToBytes(victim.publicKey as Hex), keyType: "hybrid", proofOfPossession: pop });
    await nativeTry("A8", "replaces the account's ML-DSA-87 key with its own, signed with the ECDSA key only", [msg], "classical");
  }

  const after = {
    drillAccountUqor: String(await uqorBalance(victim.cosmos)), drillAccountFusd: String(await fusdOf(victim.evm as Address)),
    drillMachineFusd: String(await machineBal(machineId)), attackerUqor: String(await uqorBalance(attacker.cosmos)), attackerFusd: String(await fusdOf(ATTACKER)),
  };
  const out = {
    what: "Q-Day drill run by BRONT on Diana: the attacker holds only the drill account's classical ECDSA (secp256k1) private key.",
    drillAccount: { evm: victim.evm, cosmos: victim.cosmos }, drillMachine: machineId, attacker: { evm: ATTACKER, cosmos: attacker.cosmos },
    ranAt: new Date().toISOString(), before, after, results,
  };
  writeFileSync(repoPath("evidence/qday-drill.json"), json(out));
  console.log(json({ before, after }));
} else {
  const D = await drillAccount();
  const { machineId } = drillMachine();
  console.log(json({
    drillAccount: { evm: D.evm, cosmos: D.cosmos }, drillMachine: machineId,
    uqor: String(await uqorBalance(D.cosmos)), fusd: String(await fusdOf(D.evm as Address)), machineFusd: String(await machineBal(machineId)),
    window: await evmWindowStatus({ rest: NET.rest, address: D.cosmos }),
  }));
}
