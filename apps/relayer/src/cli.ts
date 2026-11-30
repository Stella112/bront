// CLI that builds ML-DSA-87-signed intents with the DEMO keys and posts them to the relayer.
// Usage:
//   node dist/src/cli.js health
//   node dist/src/cli.js propose <deviceClassLabel> <major.minor.patch>
//   node dist/src/cli.js approve <releaseId> <maker|auditor|operator> [--tamper] [--no-force]
//     --tamper: sign, then change the deadline by +1 s AFTER signing -> on-chain pqcVerify fails.
//               Sent with submitIfReverts so the chain itself refuses it (real reverted tx).
//     --no-force: let the relayer refuse at simulation instead (HTTP 422, nothing sent).
import { keccak256, toBytes, type Hex } from "viem";
import * as E from "@bront/pq";
import { keyHash, pubHex, sign } from "@bront/pq";
import { loadDemoKeys, loadDeployment, publicClient, ABI, json } from "@bront/scripts";

const URL_ = process.env.RELAYER_URL ?? "http://127.0.0.1:8790";
const [cmd, ...a] = process.argv.slice(2);
const flags = new Set(a.filter((x) => x.startsWith("--")));
const pos = a.filter((x) => !x.startsWith("--"));

async function post(body: unknown) {
  const r = await fetch(`${URL_}/intent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  console.log(`HTTP ${r.status}`);
  console.log(json(await r.json()));
}

const d = loadDeployment();
const deadline = async () => (await publicClient.getBlock()).timestamp + 3600n;

if (cmd === "health") {
  console.log(json(await (await fetch(`${URL_}/health`)).json()));
} else if (cmd === "propose") {
  const [label, ver] = pos;
  const [ma, mi, pa] = ver.split(".").map(Number);
  const version = E.versionToUint(ma, mi, pa ?? 0);
  const deviceClass = keccak256(toBytes(label));
  const manifestHash = keccak256(toBytes(`manifest:${label}:${ver}`));
  await post({ action: "proposeRelease", args: [deviceClass, version, manifestHash] });
} else if (cmd === "approve") {
  const [idStr, roleName] = pos;
  const role = ({ maker: 0, auditor: 1, operator: 2 } as const)[roleName as "maker"];
  if (role === undefined) throw new Error("role must be maker|auditor|operator");
  const keys = loadDemoKeys();
  const k = keys[roleName as "maker" | "auditor" | "operator"];
  const releaseId = BigInt(idStr);
  const rel = (await publicClient.readContract({ address: d.contracts.ReleaseRegistry, abi: ABI.ReleaseRegistry, functionName: "getRelease", args: [releaseId] })) as any;
  let nonce = BigInt(Date.now());
  while (await publicClient.readContract({ address: d.contracts.ReleaseRegistry, abi: ABI.ReleaseRegistry, functionName: "nonceUsed", args: [keyHash(k), nonce] })) nonce++;
  const dl = await deadline();
  const msg = E.encodeApproveRelease(
    { chainId: 9800n, verifyingContract: d.contracts.ReleaseRegistry },
    { releaseId, deviceClass: rel.deviceClass as Hex, version: Number(rel.version), manifestHash: rel.manifestHash as Hex, role, nonce, deadline: dl },
  );
  const sig = sign(k, msg);
  const sentDeadline = flags.has("--tamper") ? dl + 1n : dl; // tamper AFTER signing
  await post({
    action: "approveRelease",
    args: [releaseId.toString(), role, pubHex(k), nonce.toString(), sentDeadline.toString(), sig],
    submitIfReverts: flags.has("--tamper") && !flags.has("--no-force"),
  });
} else {
  console.log("usage: health | propose <label> <x.y.z> | approve <releaseId> <role> [--tamper] [--no-force]");
}
