// Bront Devices release pipeline (change order 10.2). Every Bront Node (VPS agent) version goes through this.
// Bront Devices is a DEMO MANUFACTURER run by the BRONT team, not a third-party company.
//
//   node scripts/dist/maker/release.js [--approve-only]
//
// 1. build apps/agent (tsc) — builds are reproducible: the same source gives the same dist/ on Windows and the VPS
// 2. hash: manifestHash = keccak256 over every dist/ file (sorted; relative path, NUL, content) — the SAME
//    algorithm the agent uses on itself at start-up (apps/agent/src/agent.ts hashDist)
// 3. package: release-artifacts/bront-node-<version>.tgz + its SHA-256
// 4. proposeRelease(bront-edge-node, version, manifestHash)
// 5. maker + auditor approve with their ML-DSA-87 keys (keys/maker/*.seed), then activate (2-of-3 quorum)
// 6. write docs/releases/<version>.md with every tx hash
// Approve-before-deploy: run this BEFORE scripts/vps/deploy.sh ships the new agent, so machines never run an
// unapproved build (the unapproved-update demo deliberately skips it).
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { concat, keccak256, parseEventLogs, toBytes, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { publicClient, walletClient, json, repoPath, cosmosHashOf, explorerTx } from "../lib/index.js";
import { recordTx } from "../lib/deployments.js";
import { loadDemoKeys } from "../lib/demo-keys.js";
import { bront } from "../lib/contracts.js";

const ROOT = fileURLToPath(repoPath(""));
const AGENT = join(ROOT, "apps", "agent");
const DIST = join(AGENT, "dist");
const CLASS_LABEL = "bront-edge-node";

// 1. build
execSync("pnpm -C apps/agent build", { cwd: ROOT, stdio: "inherit" });
const pkg = JSON.parse(readFileSync(join(AGENT, "package.json"), "utf8")) as { version: string };
const [ma, mi, pa] = pkg.version.split(".").map(Number);
const version = E.versionToUint(ma, mi, pa ?? 0);
const note = (readFileSync(join(AGENT, "src", "release.ts"), "utf8").match(/RELEASE_NOTE = "([^"]*)"/) ?? [])[1] ?? "";

// 2. hash (identical to the agent's own hashDist)
function hashDist(): Hex {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(DIST);
  files.sort();
  return keccak256(concat(files.flatMap((f) => [toBytes(relative(DIST, f).split(sep).join("/")), new Uint8Array([0]), readFileSync(f)])));
}
const manifestHash = hashDist();

// 3. package (tarball of the built agent: dist/ + package.json)
mkdirSync(join(ROOT, "release-artifacts"), { recursive: true });
const tgz = join(ROOT, "release-artifacts", `bront-node-${pkg.version}.tgz`);
// relative paths: GNU tar would read "C:" in an absolute Windows path as a remote host
execSync(`tar -czf release-artifacts/bront-node-${pkg.version}.tgz -C apps/agent dist package.json`, { cwd: ROOT, stdio: "inherit" });
const tarSha256 = createHash("sha256").update(readFileSync(tgz)).digest("hex");

// 4-5. on-chain: propose, 2-of-3 approve, activate
const { d, at } = bront();
const keys = loadDemoKeys();
const wallet = await walletClient();
const deviceClass = (d.deviceClasses?.[CLASS_LABEL] as Hex) ?? keccak256(toBytes(CLASS_LABEL));
const read = (functionName: string, args: unknown[] = []) => publicClient.readContract({ ...at("ReleaseRegistry"), functionName, args } as any) as Promise<any>;
const txs: { step: string; hash: Hex; explorer?: string }[] = [];
async function send(step: string, functionName: string, args: unknown[]) {
  const hash = await wallet.writeContract({ ...at("ReleaseRegistry"), functionName, args } as any);
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(`${step} reverted: ${hash}`);
  recordTx(d, step, hash);
  const ch = await cosmosHashOf(hash);
  txs.push({ step, hash, explorer: ch ? explorerTx(ch) : undefined });
  return r;
}

const already = (await read("approvedManifest", [deviceClass, version])) as Hex;
let releaseId: bigint;
if (already.toLowerCase() === manifestHash.toLowerCase()) {
  releaseId = ((await read("approvedReleaseId", [deviceClass, version])) as [boolean, bigint])[1];
  console.log(`  = ${pkg.version} (${manifestHash}) is already approved as release #${releaseId}`);
} else {
  const r = await send(`Bront Devices: propose Bront Node ${pkg.version}`, "proposeRelease", [deviceClass, version, manifestHash]);
  const proposed = (parseEventLogs({ abi: at("ReleaseRegistry").abi, logs: r.logs }) as any[]).find((l) => l.eventName === "ReleaseProposed");
  releaseId = BigInt(proposed.args.releaseId);
  const rel = await read("getRelease", [releaseId]);
  if (rel.manifestHash.toLowerCase() !== manifestHash.toLowerCase()) throw new Error("release id lookup mismatch");
  for (const [role, name] of [[0, "maker"], [1, "auditor"]] as const) {
    let nonce = BigInt(Date.now());
    while (await read("nonceUsed", [keyHash(keys[name]), nonce])) nonce++;
    const deadline = (await publicClient.getBlock()).timestamp + 3600n;
    const msg = E.encodeApproveRelease({ chainId: 9800n, verifyingContract: d.contracts.ReleaseRegistry }, { releaseId, deviceClass, version, manifestHash, role, nonce, deadline });
    await send(`Bront Devices: ${name} approves Bront Node ${pkg.version} (ML-DSA-87)`, "approveRelease", [releaseId, role, pubHex(keys[name]), nonce, deadline, sign(keys[name], msg)]);
  }
  await send(`Bront Devices: activate Bront Node ${pkg.version} (2-of-3)`, "activateRelease", [releaseId]);
}

// 6. release notes
mkdirSync(join(ROOT, "docs", "releases"), { recursive: true });
const md = `# Bront Node ${pkg.version}

Bront Devices is a demo manufacturer run by the BRONT team, not a third-party company.

| | |
|---|---|
| Product | Bront Node (VPS edge compute agent, \`apps/agent\`) |
| Device class | \`${CLASS_LABEL}\` = \`${deviceClass}\` |
| Version | ${pkg.version} (uint32 ${version}) |
| Manifest hash (keccak256 over dist/) | \`${manifestHash}\` |
| Package | \`release-artifacts/bront-node-${pkg.version}.tgz\`, SHA-256 \`${tarSha256}\` |
| Release id | #${releaseId} on ReleaseRegistry \`${d.contracts.ReleaseRegistry}\` |
| Note | ${note} |

## On-chain approval (2-of-3 ML-DSA-87)

${txs.length ? txs.map((t) => `- ${t.step}: \`${t.hash}\`${t.explorer ? ` ([explorer](${t.explorer}), switch to Testnet)` : ""}`).join("\n") : "- already approved earlier (see DEPLOYMENTS.md)"}

Verify: \`approvedManifest(${deviceClass}, ${version})\` returns the manifest hash above. A machine running any other build is refused (FirmwareNotApproved / FirmwareMismatch).
`;
writeFileSync(join(ROOT, "docs", "releases", `${pkg.version}.md`), md);
console.log(json({ version: pkg.version, manifestHash, releaseId, tarSha256, txs }));
