// relay-self: submit a signed BRONT intent from YOUR OWN account, without the BRONT relayer.
//
// Why (LIMITS.md, "relayer can censor"): BRONT's contracts authorise every sensitive action by the ML-DSA-87
// signature inside it (PQAuth._verifyPQ -> pqcVerify 0x0A01), never by msg.sender. The BRONT relayer is a
// convenience, not a gatekeeper: if it refuses or drops an intent, anyone can submit the same signed intent.
// Same allowlist, ABI checks and simulation as the relayer (intents.ts); only the sender differs.
//
// Diana admits an EVM tx only from an account with a registered PQC key and an open EVM window (LIMITS.md), so a
// self-relayer does what the BRONT relayer did once: register its own ML-DSA-87 key, then open its own window
// (hybrid ML-DSA-87 native tx) scoped to the BRONT contracts.
//
// Usage (repo root, after `pnpm -C apps/relayer build`):
//   node apps/relayer/dist/src/relay-self.js new-key          # keys/self-relayer.mnemonic (git-ignored); prints addresses only
//   node apps/relayer/dist/src/relay-self.js status
//   node apps/relayer/dist/src/relay-self.js setup            # needs ~2 test QOR on the qor1 address (faucet)
//   node apps/relayer/dist/src/relay-self.js submit <intent.json> [--force]
// intent.json = { "action": "<relayer action>", "args": [...] }: exactly the body of the relayer's POST /intent.
// The mnemonic never leaves keys/self-relayer.mnemonic and is never printed. Testnet only (Diana, EVM chain id 9800).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createWalletClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  accountFromMnemonic, diana, json, loadDeployment, newMnemonic, openWindowFor, pqcRegistered, publicClient, registerPqcKey, uqorBalance,
} from "@bront/scripts";
import { evmWindowStatus } from "@qorechain/evm/window";
import { NET } from "@bront/scripts";
import { submitIntent, IntentError } from "./intents.js";

const FILE = new URL("../../../../keys/self-relayer.mnemonic", import.meta.url);
const [cmd, file, ...rest] = process.argv.slice(2);

async function account() {
  if (!existsSync(FILE)) throw new Error("no keys/self-relayer.mnemonic: run `relay-self new-key` first");
  return accountFromMnemonic(readFileSync(FILE, "utf8").trim());
}

/** Same targets the BRONT relayer's scoped window allows (scripts/src/window.ts). */
function targets(): string[] {
  const c = loadDeployment().contracts;
  return [c.ReleaseRegistry, c.FleetRegistry, c.Attestation, c.MachineWallet, c.fUSD, c.FixChannel, c.HardwareKeyRegistry, c.IncidentFeed, c.TrustJournal, c.RollupTrustCourt]
    .filter(Boolean) as string[];
}

if (cmd === "new-key") {
  if (existsSync(FILE)) throw new Error("keys/self-relayer.mnemonic already exists; not overwriting");
  mkdirSync(new URL("./", FILE), { recursive: true });
  writeFileSync(FILE, (await newMnemonic()) + "\n", { mode: 0o600 });
  const a = await account();
  console.log(json({ qor1: a.cosmos, evm: a.evm, next: "fund the qor1 address with ~2 test QOR, then `relay-self setup`" }));
} else if (cmd === "status") {
  const a = await account();
  console.log(json({
    qor1: a.cosmos, evm: a.evm, uqor: await uqorBalance(a.cosmos), pqcKeyRegistered: await pqcRegistered(a),
    window: await evmWindowStatus({ rest: NET.rest, address: a.cosmos }),
  }));
} else if (cmd === "setup") {
  const a = await account();
  const out: Record<string, unknown> = { qor1: a.cosmos, evm: a.evm };
  if (!(await pqcRegistered(a))) {
    const t = await registerPqcKey(a);
    out.registerPqcKey = { code: t.code, cosmosHash: t.transactionHash, signMode: "classical (bootstrap)" };
    if (t.code !== 0) throw new Error("PQC key registration failed: " + t.rawLog);
    await new Promise((r) => setTimeout(r, 6000));
  }
  const w = await openWindowFor(a, { blocks: 2000, maxTxs: 10, maxValueUqor: 3_000_000, targets: targets() });
  out.openWindow = { code: w.code, cosmosHash: w.transactionHash, signMode: "hybrid (secp256k1 + ML-DSA-87)" };
  if (w.code !== 0) throw new Error("open window failed: " + w.rawLog);
  console.log(json(out));
} else if (cmd === "submit" && file) {
  const a = await account();
  const wallet = createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(a.privateKey as Hex) });
  const body = JSON.parse(readFileSync(file, "utf8"));
  try {
    const r = await submitIntent({ ...body, submitIfReverts: rest.includes("--force") }, { wallet });
    console.log(json({ sender: a.evm, relayer: "self (not the BRONT relayer)", ...r }));
  } catch (e) {
    if (e instanceof IntentError) {
      console.log(json({ sender: a.evm, status: e.status, ...e.body }));
      process.exitCode = 1;
    } else throw e;
  }
} else {
  console.log("usage: relay-self new-key | status | setup | submit <intent.json> [--force]");
}
void publicClient;
