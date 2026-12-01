// Sealed fix channel, machine side (change order 9.3).
//
// KEM identity: the machine derives an ML-KEM-1024 key pair from its own AGENT_MNEMONIC (QoreSeal deriveSealKeys),
// registers it in the chain's KEM key registry from its own native account (MsgRegisterKEMKey, hybrid-signed after a
// one-time MsgRegisterPQCKeyV2 bootstrap — proven in spike S9), and binds it to its BRONT ML-DSA-87 identity with
// FleetRegistry.bindKemKey (signed by the machine). The native account is funded once with 1 test QOR by the operator
// (control service), because a fresh account has no gas.
//
// Fix watcher: on FixPublished for a newer release of our device class, download the sealed envelope from the vault,
// check (1) keccak256(envelope) == the envelopeHash published on-chain by 2-of-3 roles, (2) the maker's ML-DSA-87
// signature over the envelope, open it with OUR KEM key, check (3) the bundle's manifest hash == the APPROVED fixed
// release BEFORE installing, unpack to apps/agent/releases/<version>/, switch the apps/agent/dist symlink, and exit
// (systemd restarts us on the new build). The new build attests, then acknowledges the fix on-chain (ackFix).
//
// APIs: @qorechain/qoreseal 0.1.0 (dist/envelope-*.d.ts deriveSealKeys/open, dist/index.d.ts buildRegisterKemKeyMessage,
// MSG_REGISTER_KEM_KEY_TYPE_URL; dist/network.d.ts fetchKemKey), @qorechain/sdk 0.14.0 (deriveUnifiedAccount,
// fetchPqcStatus, buildRegisterPqcKeyMsg, signProofOfPossession, qorechainRegistry) — same calls as spikes/s9-qoreseal.mjs.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, lstatSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { concat, hexToBytes, keccak256, parseAbiItem, toBytes, toHex, type Address, type Hex } from "viem";
import { deriveSealKeys, open, buildRegisterKemKeyMessage, MSG_REGISTER_KEM_KEY_TYPE_URL, isQoreSealError, type SealKeyPair } from "@qorechain/qoreseal";
import { fetchKemKey } from "@qorechain/qoreseal/network";
import { deriveUnifiedAccount, fetchPqcStatus, buildRegisterPqcKeyMsg, signProofOfPossession, qorechainRegistry, type UnifiedAccount } from "@qorechain/sdk";
import { encodeAckFix, encodeBindKemKey, encodeFixEnvelope, FIX_SEAL, sign, verify, pubHex, keyHash, type PQKey } from "@bront/pq";
import { NET, sendNative } from "@bront/scripts";

export interface FixCtx {
  NAME: string;
  HOME: string; // apps/agent (stable across releases)
  KEY: PQKey;
  MACHINE_ID: Hex;
  VERSION: number;
  MANIFEST: Hex;
  DEVICE_CLASS: Hex;
  CONTROL: string;
  contracts: Record<string, string>;
  read: <T = any>(c: any, fn: string, args?: unknown[]) => Promise<T>;
  intent: (action: string, args: unknown[], force?: boolean) => Promise<any>;
  log: (e: Record<string, unknown>) => void;
  freshNonce: (c: any, signer: Hex) => Promise<bigint>;
  deadline: () => Promise<bigint>;
  getLogsChunked: (q: any, maxBack?: bigint) => Promise<any[]>;
}

export const kemState = { account: "", kemKeyHash: "" as string, bound: false, registeredOnChain: false, note: "" };
export const fixState = {
  lastCheck: "", installing: null as null | string,
  history: [] as { fixId: string; version: string; step: string; ok: boolean; detail?: string; at: string; evmHash?: string; explorerUrl?: string }[],
};

let seal: SealKeyPair | null = null;
let account: UnifiedAccount | null = null;

const fixesFile = (c: FixCtx) => join(c.HOME, "data", `${c.NAME}.fixes.json`);
const loadFixes = (c: FixCtx): Record<string, { version: number; installedManifest?: Hex; acked?: boolean; refused?: string }> =>
  existsSync(fixesFile(c)) ? JSON.parse(readFileSync(fixesFile(c), "utf8")) : {};
const saveFixes = (c: FixCtx, f: object) => writeFileSync(fixesFile(c), JSON.stringify(f, null, 2));
const hist = (c: FixCtx, e: Omit<(typeof fixState.history)[number], "at">) => {
  fixState.history.unshift({ ...e, at: new Date().toISOString() });
  fixState.history.length = Math.min(fixState.history.length, 30);
  c.log({ action: "fix", ...e });
};

// ------------------------------------------------------------------ KEM identity
export async function ensureKem(c: FixCtx) {
  const mnemonic = process.env.AGENT_MNEMONIC;
  if (!mnemonic) { kemState.note = "AGENT_MNEMONIC missing (run agent.js init)"; return; }
  seal ??= deriveSealKeys({ mnemonic });
  account ??= await deriveUnifiedAccount(mnemonic, 0);
  const kemHash = keccak256(seal.mlkemPublicKey);
  Object.assign(kemState, { account: account.cosmos, kemKeyHash: kemHash });
  const m = await c.read<any>("FleetRegistry", "getMachine", [c.MACHINE_ID]);
  if (m.revoked) { kemState.note = "machine revoked"; return; }

  // 1) chain KEM registry (native account): fund once, bootstrap ML-DSA key, register ML-KEM-1024 key
  const st = await fetchKemKey({ rest: NET.rest, address: account.cosmos }).catch(() => ({ registered: false }) as any);
  const same = st.registered && st.publicKey && toHex(st.publicKey) === toHex(seal.mlkemPublicKey);
  if (!same) {
    const bal = BigInt((await (await fetch(`${NET.rest}/cosmos/bank/v1beta1/balances/${account.cosmos}/by_denom?denom=uqor`)).json()).balance?.amount ?? 0);
    if (bal < 300_000n) {
      const r = await fetch(`${c.CONTROL}/fund-native`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ machineId: c.MACHINE_ID, address: account.cosmos }) });
      c.log({ action: "kem-fund-request", http: r.status, body: await r.json().catch(() => null) });
      if (r.status !== 200) { kemState.note = "waiting for operator funding of the native account"; return; }
      await new Promise((res) => setTimeout(res, 6000));
    }
    if (!(await fetchPqcStatus({ rest: NET.rest, address: account.cosmos })).registered) {
      const proofOfPossession = signProofOfPossession({ chainId: NET.chainId, account: account.cosmos, algorithmId: 1, keypair: account.pqc });
      const msg = buildRegisterPqcKeyMsg(account.cosmos, { pqcKeypair: account.pqc, ecdsaPubkey: hexToBytes(account.publicKey as Hex), keyType: "hybrid", proofOfPossession });
      const t = await sendNative(account, [msg], 600000, 60000, { signMode: "classical" });
      c.log({ action: "kem-account-register-pqc", code: t.code, cosmosHash: t.transactionHash });
      if (t.code !== 0) { kemState.note = "PQC key registration failed: " + t.rawLog; return; }
      await new Promise((res) => setTimeout(res, 6000));
    }
    const kemMsg = buildRegisterKemKeyMessage({ sender: account.cosmos, mlkemPublicKey: seal.mlkemPublicKey });
    const passthrough = { encode: (v: Uint8Array) => ({ finish: () => v }), decode: (b: Uint8Array) => b, fromPartial: (v: Uint8Array) => v };
    const t = await sendNative(account, [{ typeUrl: kemMsg.typeUrl, value: kemMsg.value }], 400000, 80000, {
      registry: qorechainRegistry([[MSG_REGISTER_KEM_KEY_TYPE_URL, passthrough as any]]),
    });
    c.log({ action: "kem-register (MsgRegisterKEMKey)", code: t.code, cosmosHash: t.transactionHash, explorerUrl: `${NET.explorer}/tx/${t.transactionHash}` });
    if (t.code !== 0) { kemState.note = "MsgRegisterKEMKey failed: " + t.rawLog; return; }
  }
  kemState.registeredOnChain = true;

  // 2) bind the KEM key to the BRONT ML-DSA-87 identity (FleetRegistry.bindKemKey, machine-signed)
  if (String(m.kemKeyHash).toLowerCase() !== kemHash.toLowerCase()) {
    const nonce = await c.freshNonce("FleetRegistry", keyHash(c.KEY));
    const dl = await c.deadline();
    const msg = encodeBindKemKey({ chainId: 9800n, verifyingContract: c.contracts.FleetRegistry as Address }, { machineId: c.MACHINE_ID, kemKeyHash: kemHash, nonce, deadline: dl });
    const r = await c.intent("bindKemKey", [c.MACHINE_ID, toHex(seal.mlkemPublicKey), pubHex(c.KEY), nonce, dl, sign(c.KEY, msg)], false);
    if (r.status !== "success") { kemState.note = "bindKemKey failed: " + (r.error?.name ?? r.error); return; }
  }
  kemState.bound = true;
  kemState.note = "ML-KEM-1024 key registered (MsgRegisterKEMKey) and bound to the machine's ML-DSA-87 identity";
}

// ------------------------------------------------------------------ manifest of an unpacked build (same as agent hashDist)
export function hashDir(dist: string): Hex {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : files.push(p); } };
  walk(dist);
  files.sort();
  return keccak256(concat(files.flatMap((f) => [toBytes(relative(dist, f).split(sep).join("/")), new Uint8Array([0]), readFileSync(f)])));
}

// ------------------------------------------------------------------ pure checks (shared by the installer and test/fix.test.ts)
export class FixRefused extends Error {}

/** Envelope hash == on-chain record, maker signature valid (registered maker key), then open with our KEM key. */
export function verifyAndOpen(a: {
  envelope: Uint8Array; envelopeHash: Hex; fixedReleaseId: bigint; fixedManifest: Hex; fixChannel: Address;
  makerKeyHash: Hex; sig: { makerPubkey: Hex; signature: Hex }; keys: SealKeyPair;
}): Uint8Array {
  if (keccak256(a.envelope).toLowerCase() !== a.envelopeHash.toLowerCase()) throw new FixRefused("envelope hash does not match the on-chain FixPublished hash");
  const msg = encodeFixEnvelope({ chainId: 9800n, verifyingContract: a.fixChannel }, { envelopeHash: a.envelopeHash, fixedReleaseId: a.fixedReleaseId, fixedManifestHash: a.fixedManifest });
  if (keccak256(a.sig.makerPubkey).toLowerCase() !== a.makerKeyHash.toLowerCase()) throw new FixRefused("envelope signed by a key that is not the registered maker key");
  if (!verify(a.sig.makerPubkey, msg, a.sig.signature)) throw new FixRefused("maker ML-DSA-87 signature over the envelope does not verify");
  try {
    return open({ ...FIX_SEAL, envelope: a.envelope, keys: a.keys });
  } catch (e) {
    throw new FixRefused("cannot open the sealed fix: " + (isQoreSealError(e) ? e.code : String(e)));
  }
}

/** Unpack a bundle into `dir` and refuse it unless its dist/ manifest equals the APPROVED one. */
export function unpackAndCheck(bundle: Uint8Array, dir: string, approvedManifest: Hex): Hex {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const tgz = dir.replace(/[\\/]$/, "") + ".tgz";
  writeFileSync(tgz, bundle);
  execFileSync("tar", ["-xzf", tgz.split(sep).pop()!, "-C", dir.split(sep).pop()!], { cwd: join(dir, "..") });
  const got = hashDir(join(dir, "dist"));
  if (got.toLowerCase() !== approvedManifest.toLowerCase()) {
    rmSync(dir, { recursive: true, force: true });
    throw new FixRefused(`bundle manifest ${got} != approved ${approvedManifest}; NOT installed`);
  }
  return got;
}

// ------------------------------------------------------------------ watcher + installer
export async function checkFixes(c: FixCtx) {
  fixState.lastCheck = new Date().toISOString();
  if (!c.contracts.FixChannel) return;
  const fixes = loadFixes(c);
  const logs = await c.getLogsChunked({
    address: c.contracts.FixChannel as Address,
    event: parseAbiItem("event FixPublished(bytes32 indexed fixId, uint256 indexed recalledReleaseId, uint256 indexed fixedReleaseId, bytes32 envelopeHash, string vaultUri)"),
  });
  for (const l of logs) {
    const fixId = l.args.fixId as Hex;
    const fixedReleaseId = l.args.fixedReleaseId as bigint;
    const rel = await c.read<any>("ReleaseRegistry", "getRelease", [fixedReleaseId]);
    if (String(rel.deviceClass).toLowerCase() !== c.DEVICE_CLASS.toLowerCase()) continue;
    const v = Number(rel.version);
    // already running the fixed build: acknowledge once
    if (v === c.VERSION && String(rel.manifestHash).toLowerCase() === c.MANIFEST.toLowerCase()) {
      if (!fixes[fixId]?.acked && !(await c.read<bigint | number>("FixChannel", "ackedAt", [fixId, c.MACHINE_ID]))) {
        await ack(c, fixId, rel.manifestHash as Hex);
      }
      fixes[fixId] = { ...(fixes[fixId] ?? { version: v }), acked: true };
      saveFixes(c, fixes);
      continue;
    }
    if (v <= c.VERSION || fixes[fixId]?.refused || fixes[fixId]?.installedManifest) continue;
    if (!(await c.read<boolean>("ReleaseRegistry", "isApproved", [c.DEVICE_CLASS, v]))) continue;
    const vs = `${Math.floor(v / 1e6)}.${Math.floor((v % 1e6) / 1e3)}.${v % 1e3}`;
    try {
      await install(c, fixId, l.args.envelopeHash as Hex, l.args.vaultUri as string, fixedReleaseId, rel.manifestHash as Hex, vs);
      fixes[fixId] = { version: v, installedManifest: rel.manifestHash };
      saveFixes(c, fixes);
      hist(c, { fixId, version: vs, step: "installed; restarting on the fixed build", ok: true });
      setTimeout(() => process.exit(0), 1500); // systemd (Restart=always) starts the new build
      return;
    } catch (e) {
      const detail = String((e as Error).message).split("\n")[0];
      fixes[fixId] = { version: v, refused: detail };
      saveFixes(c, fixes);
      hist(c, { fixId, version: vs, step: "refused before install", ok: false, detail });
    }
  }
}

async function install(c: FixCtx, fixId: Hex, envelopeHash: Hex, vaultUri: string, fixedReleaseId: bigint, fixedManifest: Hex, vs: string) {
  fixState.installing = vs;
  try {
    const r = await fetch(vaultUri, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`vault returned ${r.status}`);
    const envelope = new Uint8Array(await r.arrayBuffer());
    const sig = (await (await fetch(vaultUri + ".sig.json", { signal: AbortSignal.timeout(30_000) })).json()) as { makerPubkey: Hex; signature: Hex };
    if (!seal) throw new Error("no KEM key yet");
    const bundle = verifyAndOpen({
      envelope, envelopeHash, fixedReleaseId, fixedManifest, fixChannel: c.contracts.FixChannel as Address,
      makerKeyHash: await c.read<Hex>("ReleaseRegistry", "roleKeyHash", [0n]), sig, keys: seal,
    });
    hist(c, { fixId, version: vs, step: `envelope hash matches the chain, maker ML-DSA-87 signature verified, opened with this machine's ML-KEM-1024 key (${bundle.length} bytes)`, ok: true });
    const releases = join(c.HOME, "releases");
    mkdirSync(releases, { recursive: true });
    const dir = join(releases, vs);
    unpackAndCheck(bundle, dir, fixedManifest);
    hist(c, { fixId, version: vs, step: "bundle manifest equals the approved release (checked before install)", ok: true });
    // 5) switch apps/agent/dist -> releases/<vs>/dist (keep the previous build for rollback)
    const live = join(c.HOME, "dist");
    if (existsSync(live) && !lstatSync(live).isSymbolicLink()) renameSync(live, join(releases, `previous-${Date.now()}`));
    else rmSync(live, { force: true });
    symlinkSync(join(dir, "dist"), live);
    execFileSync("cp", [join(dir, "package.json"), join(c.HOME, "package.json")]);
  } finally {
    fixState.installing = null;
  }
}

async function ack(c: FixCtx, fixId: Hex, manifest: Hex) {
  const nonce = await c.freshNonce("FixChannel", keyHash(c.KEY));
  const dl = await c.deadline();
  const msg = encodeAckFix({ chainId: 9800n, verifyingContract: c.contracts.FixChannel as Address }, { machineId: c.MACHINE_ID, fixId, installedManifestHash: manifest, nonce, deadline: dl });
  const r = await c.intent("ackFix", [c.MACHINE_ID, fixId, manifest, nonce, dl, pubHex(c.KEY), sign(c.KEY, msg)], false);
  hist(c, { fixId, version: "", step: "ackFix (installed manifest acknowledged on-chain)", ok: r.status === "success", detail: r.error?.name ?? r.error, evmHash: r.evmHash, explorerUrl: r.explorerUrl });
}
