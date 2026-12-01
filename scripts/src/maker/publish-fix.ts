// Bront Devices sealed fix (change order 9.3). Bront Devices is a demo manufacturer run by the BRONT team.
//
//   node scripts/dist/maker/publish-fix.js <recalled-version>
//
// Preconditions: <recalled-version> is recalled on-chain; the CURRENT apps/agent version was released with
// scripts/dist/maker/release.js (approved 2-of-3, tarball in release-artifacts/).
//  1. recipients, read from chain: FleetRegistry KemKeyBound events -> machines that are registered, NOT revoked, of the
//     device class, and whose bound KEM key hash still matches; plus the auditor's ML-KEM-1024 key (offline copy)
//  2. seal the release tarball with QoreSeal (ML-KEM-1024, mode "mlkem") to exactly those keys
//  3. the maker signs (envelopeHash, fixedReleaseId, fixedManifestHash) with ML-DSA-87 (off-chain, .sig.json)
//  4. upload ciphertext + signature to the vault on the VPS (control service serves /vault/*)
//  5. publishFix signed by maker + auditor (2-of-3) on FixChannel
// QoreSeal API: node_modules/@qorechain/qoreseal@0.1.0 dist/envelope-*.d.ts (seal, sealKeysFromSeed), proven in spikes/s9-qoreseal.mjs.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodeAbiParameters, keccak256, parseAbiItem, parseEventLogs, toBytes, type Address, type Hex } from "viem";
import { seal, sealKeysFromSeed } from "@qorechain/qoreseal";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath, cosmosHashOf, explorerTx } from "../lib/index.js";
import { recordTx } from "../lib/deployments.js";
import { loadDemoKeys, roleSeedFile } from "../lib/demo-keys.js";
import { bront } from "../lib/contracts.js";

const ROOT = fileURLToPath(repoPath(""));
const HOST = process.env.BRONT_VPS ?? "hbar-vps";
const PUBLIC = process.env.BRONT_PUBLIC ?? "https://bront.38-49-209-149.sslip.io";
const CLASS_LABEL = "bront-edge-node";
const recalledV = process.argv[2];
if (!recalledV) throw new Error("usage: publish-fix.js <recalled-version>");
const vNum = (s: string) => { const [a, b, c] = s.replace(/^v/, "").split(".").map(Number); return E.versionToUint(a, b, c ?? 0); };

const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const read = <T = any>(c: Parameters<typeof at>[0], functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ ...at(c), functionName, args } as any) as Promise<T>;
const cls = (d.deviceClasses?.[CLASS_LABEL] as Hex) ?? keccak256(toBytes(CLASS_LABEL));

// ---- releases
const fixedV = JSON.parse(readFileSync(join(ROOT, "apps", "agent", "package.json"), "utf8")).version as string;
const [okBad, badId] = await read<[boolean, bigint]>("ReleaseRegistry", "approvedReleaseId", [cls, vNum(recalledV)]);
const [okGood, goodId] = await read<[boolean, bigint]>("ReleaseRegistry", "approvedReleaseId", [cls, vNum(fixedV)]);
if (!okBad) throw new Error(`v${recalledV} is not a release of ${CLASS_LABEL}`);
if (!okGood) throw new Error(`v${fixedV} is not approved yet: run scripts/dist/maker/release.js first`);
const bad = await read<any>("ReleaseRegistry", "getRelease", [badId]);
const good = await read<any>("ReleaseRegistry", "getRelease", [goodId]);
if (!bad.recalled) throw new Error(`v${recalledV} (#${badId}) is not recalled`);
const tgzPath = join(ROOT, "release-artifacts", `bront-node-${fixedV}.tgz`);
if (!existsSync(tgzPath)) throw new Error(`missing ${tgzPath}: run release.js`);
const bundle = readFileSync(tgzPath);

// ---- 1. recipients from chain
async function getLogsChunked(q: any, maxBack = 150_000n) {
  const head = await publicClient.getBlockNumber();
  const out: any[] = [];
  for (let to = head; to + maxBack > head && to > 0n; to -= 9_000n) out.unshift(...(await publicClient.getLogs({ ...q, fromBlock: to > 9_000n ? to - 8_999n : 0n, toBlock: to })));
  return out;
}
const bound = await getLogsChunked({ address: d.contracts.FleetRegistry, event: parseAbiItem("event KemKeyBound(bytes32 indexed machineId, bytes32 kemKeyHash, bytes kemPubkey)") });
const latest = new Map<string, { machineId: Hex; kemPubkey: Hex; kemKeyHash: Hex }>();
for (const l of bound) latest.set(String(l.args.machineId).toLowerCase(), { machineId: l.args.machineId, kemPubkey: l.args.kemPubkey, kemKeyHash: l.args.kemKeyHash });
const decisions: { machineId: Hex; included: boolean; reason: string }[] = [];
const recipients: { machineId: Hex; kemPubkey: Hex }[] = [];
for (const r of latest.values()) {
  const m = await read<any>("FleetRegistry", "getMachine", [r.machineId]);
  const reason = !m.registered ? "not registered" : m.revoked ? "REVOKED" : String(m.deviceClass).toLowerCase() !== cls.toLowerCase() ? "other device class"
    : String(m.kemKeyHash).toLowerCase() !== String(r.kemKeyHash).toLowerCase() ? "KEM key re-bound since" : "";
  decisions.push({ machineId: r.machineId, included: !reason, reason: reason || "active, unrevoked, class matches, KEM key bound" });
  if (!reason) recipients.push(r);
}
recipients.sort((a, b) => (a.machineId.toLowerCase() < b.machineId.toLowerCase() ? -1 : 1));
if (!recipients.length) throw new Error("no eligible recipients with a bound KEM key");
// auditor's ML-KEM-1024 key: derived offline from the auditor's role seed file (never on a server)
const auditorKem = sealKeysFromSeed(toBytes(keccak256(toBytes(readFileSync(roleSeedFile("auditor"), "utf8").trim() + "|bront-auditor-kem-v1"))));

// ---- 2. seal
const envelope = seal({
  ...E.FIX_SEAL, mode: "mlkem",
  recipients: [...recipients.map((r) => ({ mlkemPublicKey: toBytes(r.kemPubkey) })), { mlkemPublicKey: auditorKem.mlkemPublicKey }],
  plaintext: new Uint8Array(bundle),
});
const envelopeHash = keccak256(envelope);
const recipientsHash = keccak256(encodeAbiParameters([{ type: "bytes32[]" }], [recipients.map((r) => r.machineId)]));

// ---- 3. maker signature over the envelope
const sigMsg = E.encodeFixEnvelope({ chainId: 9800n, verifyingContract: d.contracts.FixChannel as Address }, { envelopeHash, fixedReleaseId: goodId, fixedManifestHash: good.manifestHash });
const sigJson = { makerPubkey: pubHex(keys.maker), signature: sign(keys.maker, sigMsg), envelopeHash, fixedReleaseId: goodId.toString(), fixedManifestHash: good.manifestHash };

// ---- 4. upload to the vault (ciphertext only; the plaintext never leaves this machine unsealed)
const name = `fix-${recalledV}-to-${fixedV}-${envelopeHash.slice(2, 10)}.qseal`;
const outDir = join(ROOT, "release-artifacts", "sealed");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, name), envelope);
writeFileSync(join(outDir, name + ".sig.json"), JSON.stringify(sigJson, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
const ssh = ["-o", "ConnectTimeout=20", "-o", "ConnectionAttempts=4"];
execFileSync("ssh", [...ssh, HOST, "mkdir -p /opt/bront/apps/control/data/vault"]);
execFileSync("scp", [...ssh, "-q", join(outDir, name), join(outDir, name + ".sig.json"), `${HOST}:/opt/bront/apps/control/data/vault/`], { cwd: outDir });
const vaultUri = `${PUBLIC}/api/control/vault/${name}`;
const check = new Uint8Array(await (await fetch(vaultUri)).arrayBuffer());
if (keccak256(check) !== envelopeHash) throw new Error("vault does not serve the uploaded envelope");

// ---- 5. publishFix, 2-of-3
const txs: { step: string; hash: Hex; explorer?: string }[] = [];
let fixId: Hex | undefined;
for (const [role, n] of [[0, "maker"], [1, "auditor"]] as const) {
  let nonce = BigInt(Date.now());
  while (await read<boolean>("FixChannel", "nonceUsed", [keyHash(keys[n]), nonce])) nonce++;
  const deadline = (await publicClient.getBlock()).timestamp + 3600n;
  const msg = E.encodePublishFix({ chainId: 9800n, verifyingContract: d.contracts.FixChannel as Address }, {
    recalledReleaseId: badId, fixedReleaseId: goodId, envelopeHash, recipientsHash, recipientCount: recipients.length, vaultUri, role, nonce, deadline,
  });
  // 10.5: through TrustJournal when deployed — publishFix on the EVM lane + a Native journal receipt, atomic
  const via = d.contracts.TrustJournal ? "TrustJournal" : "FixChannel";
  const hash = await wallet.writeContract({ ...at(via as any), functionName: "publishFix", args: [badId, goodId, envelopeHash, recipientsHash, recipients.length, vaultUri, role, pubHex(keys[n]), nonce, deadline, sign(keys[n], msg)], gas: 3_000_000n } as any);
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  if (rc.status !== "success") throw new Error(`publishFix (${n}) reverted: ${hash}`);
  const ev = (parseEventLogs({ abi: at("FixChannel").abi, logs: rc.logs }) as any[]).find((l) => l.eventName === "FixVote");
  fixId = ev?.args.fixId;
  recordTx(d, `Bront Devices: ${n} publishes sealed fix ${recalledV} -> ${fixedV} (ML-DSA-87)`, hash);
  const ch = await cosmosHashOf(hash);
  txs.push({ step: `${n} signs publishFix`, hash, explorer: ch ? explorerTx(ch) : undefined });
}
const fix = await read<any>("FixChannel", "getFix", [fixId]);
const result = {
  fixId, recalled: { version: recalledV, releaseId: badId.toString() }, fixed: { version: fixedV, releaseId: goodId.toString(), manifestHash: good.manifestHash },
  envelope: { bytes: envelope.length, hash: envelopeHash, vaultUri, recipientsHash, recipients: recipients.map((r) => r.machineId), plusAuditor: true },
  recipientDecisions: decisions, publishedAt: Number(fix.publishedAt), txs,
};
mkdirSync(join(ROOT, "evidence"), { recursive: true });
writeFileSync(join(ROOT, "evidence", `fix-${recalledV}-to-${fixedV}.json`), json(result));
console.log(json(result));

