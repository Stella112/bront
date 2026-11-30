// Generate demo ML-DSA-87 keys (once). Prints only public key hashes.
import { ensureDemoKeys, loadDemoKeys, publicKeyHashes } from "./lib/demo-keys.js";
import { json } from "./lib/chain.js";

const created = ensureDemoKeys();
console.log(json({ createdNewSeeds: created, publicKeyHashes: publicKeyHashes(loadDemoKeys()) }));
