// Cross-VM trust journal, recall + sealed fix (change order 10.5), on Diana.
//
// Uses a DEMO device class, "bront-journal-demo", that no machine runs, so the live fleet (bront-edge-node) is not
// recalled. The roles, keys, contracts and bridge are the real ones:
//   1. two demo releases A < B of that class: proposed, approved 2-of-3 (maker + auditor, ML-DSA-87), activated
//   2. recall A through TrustJournal.recallRelease (maker vote, then the auditor vote completes the 2-of-3 recall and,
//      in the SAME transaction, writes a journal entry on QoreChain's Native lane via the Cross-VM bridge 0x…0901)
//   3. seal B's bundle with QoreSeal (ML-KEM-1024) to the auditor (no machine of this class exists), sign the envelope
//      with the maker key, upload the ciphertext to the vault, and publish the fix through TrustJournal.publishFix
//      (maker + auditor; the completing vote journals the fix on the Native lane in the same transaction)
//   4. read the Native journal back (CosmWasm smart query): entries sent by TrustJournal's qor1 account
// Writes evidence/journal-recall-fix.json. Run: node scripts/dist/journal-recall-demo.js
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeAbiParameters, keccak256, parseAbiItem, parseEventLogs, toBytes, type Address, type Hex } from "viem";
import { seal, sealKeysFromSeed } from "@qorechain/qoreseal";
import { qoreAddresses } from "@qorechain/sdk";
import { readFileSync } from "node:fs";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath, NET, cosmosHashOf, explorerTx } from "./lib/index.js";
import { recordTx } from "./lib/deployments.js";
import { loadDemoKeys, roleSeedFile } from "./lib/demo-keys.js";
import { bront } from "./lib/contracts.js";

const ROOT = fileURLToPath(repoPath(""));
const HOST = process.env.BRONT_VPS ?? "hbar-vps";
const PUBLIC = process.env.BRONT_PUBLIC ?? "https://bront.38-49-209-149.sslip.io";
const CLASS_LABEL = "bront-journal-demo";
const cls = keccak256(toBytes(CLASS_LABEL));

const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const read = <T = any>(c: Parameters<typeof at>[0], functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ ...at(c), functionName, args } as any) as Promise<T>;
const dl = async () => (await publicClient.getBlock()).timestamp + 3600n;
const nonceFor = async (c: "ReleaseRegistry" | "FixChannel", kh: Hex) => { let n = BigInt(Date.now()); while (await read<boolean>(c, "nonceUsed", [kh, n])) n++; return n; };
const txs: { step: string; evmHash: Hex; status: string; explorerUrl?: string }[] = [];
async function send(step: string, c: "ReleaseRegistry" | "TrustJournal", functionName: string, args: unknown[]) {
  const hash = await wallet.writeContract({ ...at(c), functionName, args, gas: 3_000_000n } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash });
  recordTx(d, step, hash);
  const ch = await cosmosHashOf(hash);
  txs.push({ step, evmHash: hash, status: r.status, explorerUrl: ch ? explorerTx(ch) : undefined });
  console.log(`  ${r.status}  ${step}  ${hash}`);
  if (r.status !== "success") throw new Error(`${step} reverted: ${hash}`);
  return r;
}

// ---- 1. two demo releases (bundles are small, real files; labelled as journal-demo bundles)
const last = Number(await read<number>("ReleaseRegistry", "lastApprovedVersion", [cls]));
const vA = last + 1, vB = last + 2;
const bundleOf = (v: number) => new TextEncoder().encode(JSON.stringify({ product: "BRONT journal demo bundle (no machine runs this class)", deviceClass: CLASS_LABEL, version: v }));
const releases: Record<string, { version: number; manifestHash: Hex; releaseId: bigint }> = {};
for (const [tag, v] of [["A", vA], ["B", vB]] as const) {
  const manifestHash = keccak256(bundleOf(v));
  const r = await send(`journal demo: propose ${CLASS_LABEL} release ${tag} (v${v})`, "ReleaseRegistry", "proposeRelease", [cls, v, manifestHash]);
  const ev = (parseEventLogs({ abi: at("ReleaseRegistry").abi, logs: r.logs }) as any[]).find((l) => l.eventName === "ReleaseProposed");
  const releaseId = BigInt(ev.args.releaseId);
  for (const [role, name] of [[0, "maker"], [1, "auditor"]] as const) {
    const nonce = await nonceFor("ReleaseRegistry", keyHash(keys[name]));
    const deadline = await dl();
    const msg = E.encodeApproveRelease({ chainId: 9800n, verifyingContract: d.contracts.ReleaseRegistry as Address }, { releaseId, deviceClass: cls, version: v, manifestHash, role, nonce, deadline });
    await send(`journal demo: ${name} approves release ${tag} (ML-DSA-87)`, "ReleaseRegistry", "approveRelease", [releaseId, role, pubHex(keys[name]), nonce, deadline, sign(keys[name], msg)]);
  }
  await send(`journal demo: activate release ${tag} (2-of-3)`, "ReleaseRegistry", "activateRelease", [releaseId]);
  releases[tag] = { version: v, manifestHash, releaseId };
}

// ---- 2. recall A through TrustJournal (2-of-3; the completing vote journals it on the Native lane)
const reasonHash = keccak256(toBytes("BRONT journal demo: recall of a demo release to prove the cross-VM journal"));
let recallTx: Hex | undefined;
for (const [role, name] of [[0, "maker"], [1, "auditor"]] as const) {
  const nonce = await nonceFor("ReleaseRegistry", keyHash(keys[name]));
  const deadline = await dl();
  const msg = E.encodeRecallRelease({ chainId: 9800n, verifyingContract: d.contracts.ReleaseRegistry as Address }, { releaseId: releases.A.releaseId, reasonHash, severity: 2, role, nonce, deadline });
  const r = await send(`journal demo: ${name} signs the recall of release A via TrustJournal (ML-DSA-87)`, "TrustJournal", "recallRelease", [releases.A.releaseId, reasonHash, 2, role, pubHex(keys[name]), nonce, deadline, sign(keys[name], msg)]);
  recallTx = r.transactionHash;
}
const recalled = (await read<any>("ReleaseRegistry", "getRelease", [releases.A.releaseId])).recalled as boolean;

// ---- 3. sealed fix A -> B through TrustJournal
const auditorKem = sealKeysFromSeed(toBytes(keccak256(toBytes(readFileSync(roleSeedFile("auditor"), "utf8").trim() + "|bront-auditor-kem-v1"))));
const envelope = seal({ ...E.FIX_SEAL, mode: "mlkem", recipients: [{ mlkemPublicKey: auditorKem.mlkemPublicKey }], plaintext: bundleOf(vB) });
const envelopeHash = keccak256(envelope);
const recipientsHash = keccak256(encodeAbiParameters([{ type: "bytes32[]" }], [[]])); // no machine runs this class; the auditor is the one recipient
const sigMsg = E.encodeFixEnvelope({ chainId: 9800n, verifyingContract: d.contracts.FixChannel as Address }, { envelopeHash, fixedReleaseId: releases.B.releaseId, fixedManifestHash: releases.B.manifestHash });
const name = `journal-demo-fix-${vA}-to-${vB}-${envelopeHash.slice(2, 10)}.qseal`;
const outDir = join(ROOT, "release-artifacts", "sealed");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name), envelope);
writeFileSync(join(outDir, name + ".sig.json"), JSON.stringify({ makerPubkey: pubHex(keys.maker), signature: sign(keys.maker, sigMsg), envelopeHash, fixedReleaseId: releases.B.releaseId.toString(), fixedManifestHash: releases.B.manifestHash }, null, 2));
const ssh = ["-o", "ConnectTimeout=20", "-o", "ConnectionAttempts=4"];
execFileSync("ssh", [...ssh, HOST, "mkdir -p /opt/bront/apps/control/data/vault"]);
execFileSync("scp", [...ssh, "-q", join(outDir, name), join(outDir, name + ".sig.json"), `${HOST}:/opt/bront/apps/control/data/vault/`], { cwd: outDir });
const vaultUri = `${PUBLIC}/api/control/vault/${name}`;
const served = new Uint8Array(await (await fetch(vaultUri)).arrayBuffer());
if (keccak256(served) !== envelopeHash) throw new Error("vault does not serve the uploaded envelope");
let fixId: Hex | undefined;
let fixTx: Hex | undefined;
for (const [role, n] of [[0, "maker"], [1, "auditor"]] as const) {
  const nonce = await nonceFor("FixChannel", keyHash(keys[n]));
  const deadline = await dl();
  const msg = E.encodePublishFix({ chainId: 9800n, verifyingContract: d.contracts.FixChannel as Address }, {
    recalledReleaseId: releases.A.releaseId, fixedReleaseId: releases.B.releaseId, envelopeHash, recipientsHash, recipientCount: 1, vaultUri, role, nonce, deadline,
  });
  const r = await send(`journal demo: ${n} signs publishFix A -> B via TrustJournal (ML-DSA-87)`, "TrustJournal", "publishFix",
    [releases.A.releaseId, releases.B.releaseId, envelopeHash, recipientsHash, 1, vaultUri, role, pubHex(keys[n]), nonce, deadline, sign(keys[n], msg)]);
  const ev = (parseEventLogs({ abi: at("FixChannel").abi, logs: r.logs }) as any[]).find((l) => l.eventName === "FixVote");
  fixId = ev?.args.fixId;
  fixTx = r.transactionHash;
}
const fix = await read<any>("FixChannel", "getFix", [fixId]);

// ---- 4. the journal on both lanes
const jev = parseAbiItem("event Journaled(uint256 indexed entry, string kind, bytes32 indexed ref, string note, bytes nativeReceipt)");
const journaled = async (h?: Hex) => {
  if (!h) return [];
  const r = await publicClient.getTransactionReceipt({ hash: h });
  return (parseEventLogs({ abi: [jev], logs: r.logs }) as any[]).map((l) => ({ entry: Number(l.args.entry), kind: l.args.kind, note: l.args.note }));
};
const q = Buffer.from(JSON.stringify({ latest: { limit: 10 } })).toString("base64");
const j: any = await (await fetch(`${NET.rest}/cosmwasm/wasm/v1/contract/${(d as any).nativeJournal.contract}/smart/${q}`)).json();
const journalQor = qoreAddresses({ evm: d.contracts.TrustJournal as string }).cosmos;
const result = {
  deviceClass: { label: CLASS_LABEL, hash: cls, note: "demo class; no machine runs it, so the live fleet is not recalled" },
  releases: Object.fromEntries(Object.entries(releases).map(([k, v]) => [k, { ...v, releaseId: v.releaseId.toString() }])),
  recall: { releaseId: releases.A.releaseId.toString(), recalledOnEvm: recalled, completingTx: recallTx, evmJournalEvent: await journaled(recallTx) },
  fix: { fixId, publishedAt: Number(fix.publishedAt), vaultUri, envelopeHash, recipients: "auditor (ML-KEM-1024) only", completingTx: fixTx, evmJournalEvent: await journaled(fixTx) },
  nativeJournal: { contract: (d as any).nativeJournal.contract, journalQor1: journalQor, latestFromBront: (j.data?.receipts ?? []).filter((r: any) => r.sender === journalQor) },
  txs,
};
writeFileSync(repoPath("evidence/journal-recall-fix.json"), json(result));
console.log(json(result));
