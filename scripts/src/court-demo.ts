// Rollup trust court on Diana (change order 11.4; description 12.6 "Trust court").
//   node scripts/dist/court-demo.js
// 1. Two batch submitters register ML-DSA-87 keys (proof of possession) and post fUSD bonds:
//    - the bront-1 GATEWAY submitter (keys/rollup/court-submitter.seed);
//    - a TEST submitter (keys/rollup/court-test-submitter.seed) that will DELIBERATELY commit a bad batch.
// 2. Real lane: the gateway submitter commits the PAY root of the latest anchored bront-1 batch. Each leaf names the
//    payer's and provider's release read from Attestation.lastReleaseId AT THE PAY's height (EVM block = Cosmos height).
//    A challenge against a clean payment is refused on-chain: RuleNotBroken(1).
// 3. Test lane (labelled): the test submitter commits a batch (index 1,000,000+, NOT an x/rdk batch) that includes a PAY
//    from agent-1 while naming a release that was recalled (severity 2) before the batch. Anyone can prove it:
//    challenge -> Slashed (half the bond to the challenger, half to the victim payee). Then: double slash ->
//    AlreadySlashed; a proof moved to the wrong batch -> InvalidProof.
// Every step is a Diana transaction, written to evidence/court-demo.json and DEPLOYMENTS (deployments/diana.json txs).
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { decodeErrorResult, erc20Abi, keccak256, toBytes, toHex, type Address, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { publicClient, walletClient, repoPath, cosmosHashOf, explorerTx } from "./lib/index.js";
import { recordTx, saveDeployment } from "./lib/deployments.js";
import { bront, ABI } from "./lib/contracts.js";

const ORIGIN = process.env.BRONT_ORIGIN ?? "https://bront.38-49-209-149.sslip.io";
const { d, at } = bront();
const court = at("RollupTrustCourt");
if (!court.address) throw new Error("RollupTrustCourt not in deployments");
const wallet = await walletClient();
const dom = { chainId: 9800n, verifyingContract: court.address };
const out: Record<string, unknown>[] = [];

function seedKey(file: string): PQKey {
  const p = repoPath(`keys/rollup/${file}`);
  if (!existsSync(p)) { mkdirSync(repoPath("keys/rollup"), { recursive: true }); writeFileSync(p, toHex(randomBytes(32)), { mode: 0o600 }); }
  return keyFromSeed(toBytes(readFileSync(p, "utf8").trim() as Hex));
}

async function step(label: string, expect: { status: "success" | "reverted"; error?: string }, args: { fn: string; args: unknown[]; to?: Address; abi?: any }) {
  const h = await wallet.writeContract({ address: args.to ?? court.address, abi: args.abi ?? court.abi, functionName: args.fn, args: args.args, gas: 3_000_000n } as any);
  const rc = await publicClient.waitForTransactionReceipt({ hash: h });
  let error: string | undefined;
  let errorArgs: unknown[] | undefined;
  if (rc.status !== "success") {
    const tx = await publicClient.getTransaction({ hash: h });
    try { await publicClient.call({ account: tx.from, to: tx.to!, data: tx.input, gas: tx.gas, blockNumber: rc.blockNumber - 1n }); }
    catch (e: any) {
      const raw = e?.data ?? e?.cause?.data ?? e?.walk?.((x: any) => x?.data)?.data;
      try { const r = decodeErrorResult({ abi: court.abi, data: raw }); error = r.errorName; errorArgs = r.args as unknown[]; } catch { error = "undecoded"; }
    }
  }
  const cosmos = await cosmosHashOf(h);
  const ok = rc.status === expect.status && (!expect.error || expect.error === error);
  recordTx(d, `trust court: ${label}${rc.status !== "success" ? ` -> reverts ${error}` : ""}`, h);
  const row = { step: label, status: rc.status, error, errorArgs: errorArgs?.map(String), expected: expect, matched: ok, evmHash: h, cosmosHash: cosmos, explorerUrl: cosmos ? explorerTx(cosmos) : undefined, block: rc.blockNumber.toString() };
  out.push(row);
  console.log(`${ok ? "OK " : "!! "} ${label}: ${rc.status}${error ? ` ${error}` : ""}  ${h}`);
  return row;
}

const readCourt = <T>(fn: string, args: unknown[]) => publicClient.readContract({ ...court, functionName: fn, args } as any) as Promise<T>;
const nonce = () => BigInt(toHex(randomBytes(16)));
const deadline = async () => (await publicClient.getBlock()).timestamp + 1800n;

async function ensureSubmitter(name: string, k: PQKey, bond: bigint) {
  const kh = keyHash(k);
  if (!(await readCourt<boolean>("submitterRegistered", [kh]))) {
    await step(`${name} registers its ML-DSA-87 key (proof of possession)`, { status: "success" },
      { fn: "registerSubmitter", args: [pubHex(k), sign(k, E.encodeRegisterSubmitter(dom, { submitterKeyHash: kh }))] });
  }
  const have = await readCourt<bigint>("bond", [kh]);
  if (have < bond) {
    await step(`approve fUSD for ${name}'s bond`, { status: "success" }, { fn: "approve", args: [court.address, bond - have], to: d.contracts.fUSD as Address, abi: erc20Abi });
    await step(`${name} posts a ${Number(bond - have) / 1e6} fUSD bond`, { status: "success" }, { fn: "postBond", args: [kh, bond - have] });
  }
  return kh;
}

async function commit(name: string, k: PQKey, batchIndex: bigint, root: Hex, batchTime: bigint, anchorRef: Hex) {
  const kh = keyHash(k);
  const n = nonce();
  const dl = await deadline();
  const msg = E.encodeCommitBatch(dom, { submitterKeyHash: kh, batchIndex, payRoot: root, batchTime, anchorRef, nonce: n, deadline: dl });
  return step(`${name} commits batch ${batchIndex} (PAY root ${root.slice(0, 10)}…, ML-DSA-87 signed)`, { status: "success" },
    { fn: "commitBatch", args: [batchIndex, root, batchTime, anchorRef, pubHex(k), n, dl, sign(k, msg)] });
}

const leafArg = (l: E.PayLeaf) => l;
const att = at("Attestation");
const relAt = (machineId: Hex, block: bigint) =>
  publicClient.readContract({ ...att, functionName: "lastReleaseId", args: [machineId], blockNumber: block } as any) as Promise<bigint>;

// ------------------------------------------------------------------ 1. submitters
const gatewayKey = seedKey("court-submitter.seed");
const testKey = seedKey("court-test-submitter.seed");
const gwKh = await ensureSubmitter("bront-1 gateway submitter", gatewayKey, 5_000_000n);
const testKh = await ensureSubmitter("TEST submitter (will commit a deliberately bad batch)", testKey, 5_000_000n);

// ------------------------------------------------------------------ 2. real lane: latest anchored batch with PAYs
const g: any = await (await fetch(`${ORIGIN}/api/control/rollup/state`)).json();
const real = [...g.batches].reverse().find((b: any) => b.posts?.some((p: any) => p.kind === "PAY") && b.at);
if (real) {
  const pays = real.posts.filter((p: any) => p.kind === "PAY");
  const leaves: E.PayLeaf[] = [];
  for (let i = 0; i < pays.length; i++) {
    const p = pays[i];
    const h = BigInt(p.height);
    leaves.push({ batchIndex: BigInt(real.index), payerId: p.machineId, providerId: p.providerId, payerReleaseId: await relAt(p.machineId, h), providerReleaseId: await relAt(p.providerId, h), amount: BigInt(p.amount), payIndex: BigInt(i) });
  }
  const tree = E.merkle(leaves.map(E.payLeafHash));
  const onchainLeaf = await readCourt<Hex>("leafHash", [leaves[0]]);
  if (onchainLeaf !== E.payLeafHash(leaves[0])) throw new Error("TS/Solidity leaf hash mismatch");
  const existing: any = await readCourt("getCommitment", [gwKh, BigInt(real.index)]);
  if (existing.committedAt === 0n) await commit("bront-1 gateway submitter", gatewayKey, BigInt(real.index), tree.root, BigInt(Math.floor(Date.parse(real.at) / 1000)), `0x${real.anchorTx.toLowerCase()}` as Hex);
  await step(`challenge a CLEAN payment of real bront-1 batch ${real.index} (payer on release ${leaves[0].payerReleaseId}, not recalled)`,
    { status: "reverted", error: "RuleNotBroken" }, { fn: "challenge", args: [gwKh, leafArg(leaves[0]), tree.proof(0), 1] });
  out.push({ realBatch: real.index, anchorTx: real.anchorTx, leaves: leaves.map((l) => ({ ...l, batchIndex: String(l.batchIndex), payerReleaseId: String(l.payerReleaseId), providerReleaseId: String(l.providerReleaseId), amount: String(l.amount), payIndex: String(l.payIndex) })), root: tree.root });
}

// ------------------------------------------------------------------ 3. test lane: a deliberately bad batch
const rr = at("ReleaseRegistry");
const count = (await publicClient.readContract({ ...rr, functionName: "releaseCount" } as any)) as bigint;
let recalled = -1n;
for (let i = 0n; i < count; i++) if (await publicClient.readContract({ ...rr, functionName: "isBlockedByRecall", args: [i] } as any)) { recalled = i; break; }
if (recalled < 0n) throw new Error("no recalled release on chain");
const agent1 = "0x7578665780e5d13b66fe94b0a60f163390d7ee732b133e3b596ba2a48a228f9d" as Hex;
const agent2 = "0x480b94c157b6ce062998e5842d7420fcc02259c4a4e230e53fc6efc53981c920" as Hex;
const healthy = await relAt(agent2, await publicClient.getBlockNumber());
const testBatch = 1_000_000n + BigInt(Math.floor(Date.now() / 1000) % 100000);
const bad: E.PayLeaf = { batchIndex: testBatch, payerId: agent1, providerId: agent2, payerReleaseId: recalled, providerReleaseId: healthy, amount: 1000n, payIndex: 0n };
const good: E.PayLeaf = { batchIndex: testBatch, payerId: agent1, providerId: agent2, payerReleaseId: healthy, providerReleaseId: healthy, amount: 1000n, payIndex: 1n };
const tt = E.merkle([E.payLeafHash(bad), E.payLeafHash(good)]);
const now = (await publicClient.getBlock()).timestamp;
await commit("TEST submitter", testKey, testBatch, tt.root, now - 60n, keccak256(toBytes("TEST batch - deliberately bad, not an x/rdk batch")));
await step(`anyone proves the TEST batch included a PAY from a machine on recalled release ${recalled} -> bond slashed`,
  { status: "success" }, { fn: "challenge", args: [testKh, leafArg(bad), tt.proof(0), 1] });
await step("double slash of the same payment", { status: "reverted", error: "AlreadySlashed" }, { fn: "challenge", args: [testKh, leafArg(bad), tt.proof(0), 1] });
await step("the bad payment's proof moved to a different (real) batch", { status: "reverted", error: real ? "InvalidProof" : "UnknownBatch" },
  { fn: "challenge", args: [real ? gwKh : testKh, { ...bad, batchIndex: BigInt(real?.index ?? 0) }, tt.proof(0), 1] });

saveDeployment(d);
writeFileSync(repoPath("evidence/court-demo.json"), JSON.stringify({ at: new Date().toISOString(), court: court.address, steps: out }, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
console.log(out.every((r: any) => r.matched !== false) ? "\nall steps matched" : "\nSOME STEPS DID NOT MATCH");
