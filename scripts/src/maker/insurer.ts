// Demo insurer key ceremony (change order 10.4). The insurer is a DEMO role run by the BRONT team — not a real
// insurance company. It gets its own ML-DSA-87 key (keys/maker/insurer.seed, git-ignored, mode 600) and an
// ML-KEM-1024 key derived from it (QoreSeal sealKeysFromSeed), and registers both on IncidentFeed with proof of
// possession. Incident reports are then sealed to the insurer + the auditor (whose KEM key is derived the same way
// from the auditor's seed file, as in publish-fix.ts). Prints only public data.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { keccak256, toBytes, type Address, type Hex } from "viem";
import { sealKeysFromSeed, type SealKeyPair } from "@qorechain/qoreseal";
import * as E from "@bront/pq";
import { keyFromSeed, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { publicClient, walletClient, json, repoPath } from "../lib/chain.js";
import { recordTx, saveDeployment } from "../lib/deployments.js";
import { roleSeedFile } from "../lib/demo-keys.js";
import { bront } from "../lib/contracts.js";

const INSURER_FILE = repoPath("keys/maker/insurer.seed");

export function insurerKeys(): { mldsa: PQKey; kem: SealKeyPair; seed: Hex } {
  const seed = readFileSync(INSURER_FILE, "utf8").trim() as Hex;
  return { seed, mldsa: keyFromSeed(toBytes(seed)), kem: sealKeysFromSeed(toBytes(keccak256(toBytes(seed + "|bront-insurer-kem-v1")))) };
}

/** Same derivation as scripts/maker/publish-fix.ts (auditor receives sealed fixes and incident reports). */
export function auditorKem(): SealKeyPair {
  return sealKeysFromSeed(toBytes(keccak256(toBytes(readFileSync(roleSeedFile("auditor"), "utf8").trim() + "|bront-auditor-kem-v1"))));
}

if (/[\\/]maker[\\/]insurer\.js$/.test(process.argv[1] ?? "")) {
  if (!existsSync(INSURER_FILE)) writeFileSync(INSURER_FILE, "0x" + randomBytes(32).toString("hex") + "\n", { mode: 0o600 });
  const { mldsa, kem } = insurerKeys();
  const { d, at } = bront();
  if (!d.contracts.IncidentFeed) throw new Error("IncidentFeed not deployed");
  const read = (fn: string, args: unknown[] = []) => publicClient.readContract({ ...at("IncidentFeed"), functionName: fn, args } as any) as Promise<any>;
  const kh = keyHash(mldsa);
  const kemHash = keccak256(kem.mlkemPublicKey);
  const have = (await read("insurerKeyHash")) as Hex;
  if (have === "0x" + "0".repeat(64)) {
    const msg = E.encodeRegisterInsurer({ chainId: 9800n, verifyingContract: d.contracts.IncidentFeed as Address }, { insurerKeyHash: kh, insurerKemKeyHash: kemHash });
    const wallet = await walletClient();
    const hash = await wallet.writeContract({ ...at("IncidentFeed"), functionName: "registerInsurer", args: [pubHex(mldsa), kemHash, sign(mldsa, msg)] } as any);
    const r = await publicClient.waitForTransactionReceipt({ hash });
    if (r.status !== "success") throw new Error(`registerInsurer reverted: ${hash}`);
    recordTx(d, "demo insurer ceremony: register insurer ML-DSA-87 key (proof of possession) + ML-KEM-1024 key hash on IncidentFeed", hash);
  } else if (have.toLowerCase() !== kh.toLowerCase()) throw new Error("a different insurer key is registered");
  d.keyHashes = { ...d.keyHashes, insurer: kh, insurerKem: kemHash };
  saveDeployment(d);
  console.log(json({ insurer: "demo insurer run by the BRONT team (not a real insurer)", insurerKeyHash: kh, insurerKemKeyHash: kemHash, kemPublicKeyBytes: kem.mlkemPublicKey.length, auditorKemKeyHash: keccak256(auditorKem().mlkemPublicKey) }));
}
