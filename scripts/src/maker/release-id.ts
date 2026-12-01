// Print the on-chain release id of an approved Bront Node version: node scripts/dist/maker/release-id.js 2.0.0
import { keccak256, toBytes, type Hex } from "viem";
import { versionToUint } from "@bront/pq";
import { publicClient } from "../lib/chain.js";
import { bront } from "../lib/contracts.js";

const v = process.argv[2] ?? "";
const [a, b, c] = v.replace(/^v/, "").split(".").map(Number);
const { d, at } = bront();
const cls = (d.deviceClasses?.["bront-edge-node"] as Hex) ?? keccak256(toBytes("bront-edge-node"));
const [found, id] = (await publicClient.readContract({ ...at("ReleaseRegistry"), functionName: "approvedReleaseId", args: [cls, versionToUint(a, b, c ?? 0)] } as any)) as [boolean, bigint];
if (!found) { console.error(`v${v} is not an approved Bront Node release`); process.exit(1); }
console.log(id.toString());
