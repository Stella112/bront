// Writes the PUBLIC ML-DSA-87 keys of the Bront Devices roles to apps/web/public/public-keys.json so browser pages
// (e.g. the "try the attack" panel) can build calls that name the right key. Public keys only; seeds never leave keys/.
// Each key is checked against the key hash locked on-chain in ReleaseRegistry (via deployments/diana.json keyHashes).
import { writeFileSync } from "node:fs";
import { keyHash, pubHex } from "@bront/pq";
import { loadDemoKeys } from "./lib/demo-keys.js";
import { repoPath } from "./lib/chain.js";
import { loadDeployment } from "./lib/deployments.js";

const keys = loadDemoKeys();
const dep = loadDeployment();
const out: Record<string, { pubkey: string; keyHash: string }> = {};
for (const r of ["maker", "auditor", "operator"] as const) {
  const h = keyHash(keys[r]);
  if ((dep.keyHashes as Record<string, string>)[r]?.toLowerCase() !== h.toLowerCase()) throw new Error(`${r}: key hash differs from deployments`);
  out[r] = { pubkey: pubHex(keys[r]), keyHash: h };
}
writeFileSync(repoPath("apps/web/public/public-keys.json"), JSON.stringify({ note: "ML-DSA-87 PUBLIC keys of the Bront Devices demo roles", ...out }, null, 1));
console.log("wrote public keys:", Object.keys(out).join(", "));
