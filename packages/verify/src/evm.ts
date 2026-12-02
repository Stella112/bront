// Independent verification of one BRONT EVM transaction, using only QoreChain's public EVM JSON-RPC (Diana, chain 9800).
// No BRONT server is contacted. For the transaction it:
//   1. reads the tx and its receipt from the chain (inclusion, status, block);
//   2. decodes the calldata with the BRONT contract ABIs (src/abi.ts, generated from contracts/out);
//   3. rebuilds the exact bytes each ML-DSA-87 signature covers (same encoders as the contracts: @bront/pq, parity-tested by
//      contracts/test/EncodingParity.t.sol) with the domain {chainId 9800, verifyingContract = tx.to};
//   4. reads from the contract, at the block before the tx, the key hash the contract expects (role key, machine key, ...)
//      and checks keccak256(presented public key) against it;
//   5. verifies each ML-DSA-87 signature locally (@qorechain/pqc via @bront/pq `verify`);
//   6. for a reverted tx, replays it with eth_call against the state before its block and decodes the named error
//      (same method as scripts/src/judge.ts).
import {
  createPublicClient, decodeErrorResult, decodeFunctionData, defineChain, erc20Abi, hexToBytes, http, keccak256, parseAbi,
  type Abi, type Address, type Chain, type Hex, type PublicClient,
} from "viem";
import {
  encodeAckFix, encodeApproveRelease, encodeAttest, encodeBindHardwareKey, encodeBindKemKey, encodeCommitBatch, encodeConfirmDelivery,
  encodeDispute, encodeMachinePoP, encodeOverride, encodePayService, encodePostIncident, encodePublishFix, encodeReclaim,
  encodeRecallRelease, encodeRegisterInsurer, encodeRegisterMachine, encodeRegisterRoleKey, encodeRegisterSubmitter,
  encodeResolveDispute, encodeRevokeMachine, encodeRevokeRelease, encodeSetPolicy, encodeSetVelocity, encodeUnfreeze, encodeWithdraw,
  verify, type Domain,
} from "@bront/pq";
import { ABI, type ContractName } from "./abi.js";
import { verifyWebAuthn } from "./passkey.js";
import { DIANA, verdictOf, type Check, type Level } from "./types.js";

export const diana: Chain = defineChain({
  id: DIANA.chainId, name: "QoreChain Diana", nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [DIANA.evmRpc] } },
});
export const dianaClient = (): PublicClient => createPublicClient({ chain: diana, transport: http(DIANA.evmRpc, { retryCount: 2 }) }) as PublicClient;

const ROLE_NAME = ["maker", "auditor", "operator"];
const LINKS = parseAbi([
  "function releases() view returns (address)",
  "function fleet() view returns (address)",
  "function roleKeyHash(uint256) view returns (bytes32)",
  // prefix-only tuples: these structs are fully static, so the leading fields decode the same in every contract version
  "function getMachine(bytes32) view returns ((bytes32 deviceClass, bytes32 machineKeyHash))",
  "function getRelease(uint256) view returns ((bytes32 deviceClass, uint32 version, bytes32 manifestHash))",
  "function getPayment(bytes32) view returns ((bytes32 payer, bytes32 provider))",
  "function insurerKeyHash() view returns (bytes32)",
  "function submitterRegistered(bytes32) view returns (bool)",
  "function hardwareKeys() view returns (address)",
  "function hardwareKey(bytes32) view returns (bool, bytes32, bytes32)",
]);

type A = Record<string, any>;
interface Ctx { client: PublicClient; to: Address; name: ContractName; pre: bigint; post: bigint; d: Domain; ok: boolean }
interface KeyRef { hash: Hex; source: string; level: Level }
interface SigSpec {
  who: (a: A) => string;
  pub: string;
  sig: string;
  key: (a: A, c: Ctx) => Promise<KeyRef>;
  msg: (a: A, c: Ctx) => Promise<Hex> | Hex;
}
interface FnSpec { sigs: SigSpec[]; extra?: (a: A, c: Ctx) => Promise<Check[]>; notChecked?: string[] }

const read = (c: Ctx, address: Address, functionName: any, args: any[], blockNumber: bigint) =>
  c.client.readContract({ address, abi: LINKS, functionName, args, blockNumber } as any) as Promise<any>;
const releasesOf = async (c: Ctx) => (c.name === "ReleaseRegistry" ? c.to : ((await read(c, c.to, "releases", [], c.pre)) as Address));
const fleetOf = async (c: Ctx) => (c.name === "FleetRegistry" ? c.to : ((await read(c, c.to, "fleet", [], c.pre)) as Address));

const roleKey = (role: (a: A) => number) => async (a: A, c: Ctx): Promise<KeyRef> => {
  const r = role(a);
  const rr = await releasesOf(c);
  return { hash: await read(c, rr, "roleKeyHash", [BigInt(r)], c.pre), source: `ReleaseRegistry ${rr}.roleKeyHash(${ROLE_NAME[r] ?? r}) at block ${c.pre}`, level: "chain" };
};
const OPERATOR = roleKey(() => 2);
const machineKey = (id: (a: A, c: Ctx) => Promise<Hex> | Hex) => async (a: A, c: Ctx): Promise<KeyRef> => {
  const m = await id(a, c);
  const fl = await fleetOf(c);
  const rec = await read(c, fl, "getMachine", [m], c.pre);
  return { hash: rec.machineKeyHash, source: `FleetRegistry ${fl}.getMachine(${m.slice(0, 10)}…).machineKeyHash at block ${c.pre}`, level: "chain" };
};
/** the key proves possession of itself: the expected hash is keccak256(pubkey), which the signed message commits to */
const selfKey = (pub: string) => async (a: A): Promise<KeyRef> => ({ hash: keccak256(a[pub]), source: "keccak256 of the presented public key (proof of possession)", level: "crypto" });
const payment = async (c: Ctx, id: Hex) => read(c, c.to, "getPayment", [id], c.pre);
const payArgs = (a: A) => ({
  machineId: a.machineId, providerId: a.providerId, category: a.category, version: Number(a.version), manifestHash: a.manifestHash,
  amount: a.amount, nonce: a.nonce, deadline: a.deadline,
});

const SPECS: Record<string, FnSpec> = {
  "ReleaseRegistry.registerRoleKey": {
    sigs: [{ who: (a) => `${ROLE_NAME[a.role]} role key (proof of possession)`, pub: "pubkey", sig: "popSig", key: selfKey("pubkey"),
      msg: (a, c) => encodeRegisterRoleKey(c.d, { role: Number(a.role), keyHash: keccak256(a.pubkey) }) }],
    extra: async (a, c) => c.ok ? [await stored(c, "the role key the contract now stores", read(c, c.to, "roleKeyHash", [BigInt(a.role)], c.post), keccak256(a.pubkey))] : [],
  },
  "ReleaseRegistry.approveRelease": {
    sigs: [{ who: (a) => `${ROLE_NAME[a.role]} approval`, pub: "pubkey", sig: "sig", key: roleKey((a) => Number(a.role)),
      msg: async (a, c) => {
        const r = await read(c, c.to, "getRelease", [a.releaseId], c.pre);
        return encodeApproveRelease(c.d, { releaseId: a.releaseId, deviceClass: r.deviceClass, version: Number(r.version), manifestHash: r.manifestHash, role: Number(a.role), nonce: a.nonce, deadline: a.deadline });
      } }],
  },
  "ReleaseRegistry.revokeRelease": {
    sigs: [{ who: (a) => `${ROLE_NAME[a.role]} revocation`, pub: "pubkey", sig: "sig", key: roleKey((a) => Number(a.role)),
      msg: (a, c) => encodeRevokeRelease(c.d, { releaseId: a.releaseId, role: Number(a.role), nonce: a.nonce, deadline: a.deadline }) }],
  },
  "ReleaseRegistry.recallRelease": {
    sigs: [{ who: (a) => `${ROLE_NAME[a.role]} recall vote`, pub: "pubkey", sig: "sig", key: roleKey((a) => Number(a.role)),
      msg: (a, c) => encodeRecallRelease(c.d, { releaseId: a.releaseId, reasonHash: a.reasonHash, severity: Number(a.severity), role: Number(a.role), nonce: a.nonce, deadline: a.deadline }) }],
  },
  "FleetRegistry.registerMachine": {
    sigs: [
      { who: () => "maker credential", pub: "makerPubkey", sig: "makerSig", key: roleKey(() => 0),
        msg: (a, c) => encodeRegisterMachine(c.d, { machineId: a.machineId, deviceClass: a.deviceClass, machineKeyHash: keccak256(a.machinePubkey), kind: Number(a.kind), serviceCategory: a.serviceCategory, nonce: a.nonce, deadline: a.deadline }) },
      { who: () => "machine key (proof of possession)", pub: "machinePubkey", sig: "popSig", key: selfKey("machinePubkey"),
        msg: (a, c) => encodeMachinePoP(c.d, { machineId: a.machineId, machineKeyHash: keccak256(a.machinePubkey) }) },
    ],
    extra: async (a, c) => c.ok ? [await stored(c, "the machine key the contract now stores", read(c, c.to, "getMachine", [a.machineId], c.post).then((m) => m.machineKeyHash), keccak256(a.machinePubkey))] : [],
  },
  "FleetRegistry.revokeMachine": {
    sigs: [{ who: () => "operator revocation", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodeRevokeMachine(c.d, { machineId: a.machineId, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "FleetRegistry.bindKemKey": {
    sigs: [{ who: () => "machine binds its ML-KEM-1024 key", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId),
      msg: (a, c) => encodeBindKemKey(c.d, { machineId: a.machineId, kemKeyHash: keccak256(a.kemPubkey), nonce: a.nonce, deadline: a.deadline }) }],
  },
  "Attestation.submitAttestation": {
    sigs: [{ who: () => "machine attestation", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId),
      msg: (a, c) => encodeAttest(c.d, { machineId: a.machineId, version: Number(a.version), manifestHash: a.manifestHash, challenge: a.challenge }) }],
  },
  "HardwareKeyRegistry.bindHardwareKey": {
    sigs: [{ who: () => "machine binds its passkey", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId),
      msg: (a, c) => encodeBindHardwareKey(c.d, { machineId: a.machineId, qx: a.qx, qy: a.qy, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.payService": {
    sigs: [{ who: () => "paying machine", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId), msg: (a, c) => encodePayService(c.d, payArgs(a)) }],
  },
  "MachineWallet.payServiceWithOverride": {
    sigs: [
      { who: () => "paying machine", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.a.machineId), msg: (a, c) => encodePayService(c.d, payArgs(a.a)) },
      { who: () => "operator override", pub: "operatorPubkey", sig: "operatorSig", key: OPERATOR,
        msg: (a, c) => encodeOverride(c.d, { machineId: a.a.machineId, paymentHash: keccak256(encodePayService(c.d, payArgs(a.a))), expiresAt: a.expiresAt }) },
    ],
  },
  "MachineWallet.payServiceWithPasskey": {
    sigs: [{ who: () => "paying machine", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.a.machineId), msg: (a, c) => encodePayService(c.d, payArgs(a.a)) }],
    // the passkey: hardware key read from the HardwareKeyRegistry the wallet uses, at the block before the tx
    extra: async (a, c) => {
      const hk = (await read(c, c.to, "hardwareKeys", [], c.pre)) as Address;
      const [bound, qx, qy] = (await read(c, hk, "hardwareKey", [a.a.machineId], c.pre)) as [boolean, Hex, Hex];
      const out: Check[] = [{ label: "Passkey: the machine has a P-256 hardware key bound on-chain (HardwareKeyRegistry, bound with its ML-DSA-87 signature)", level: "chain", ok: bound, detail: `${hk} at block ${c.pre}`, informational: !c.ok }];
      if (!bound) return out;
      const challenge = hexToBytes(keccak256(encodePayService(c.d, payArgs(a.a))));
      return [...out, ...(await verifyWebAuthn(challenge, a.auth, qx, qy)).map((x) => ({ ...x, informational: !c.ok }))];
    },
  },
  "MachineWallet.confirmDelivery": {
    sigs: [{ who: () => "provider's delivery receipt", pub: "providerPubkey", sig: "sig", key: machineKey(async (a, c) => (await payment(c, a.paymentId)).provider),
      msg: (a, c) => encodeConfirmDelivery(c.d, { paymentId: a.paymentId, units: a.units, resultHash: a.resultHash, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.dispute": {
    sigs: [{ who: () => "payer's dispute", pub: "machinePubkey", sig: "sig", key: machineKey(async (a, c) => (await payment(c, a.paymentId)).payer),
      msg: (a, c) => encodeDispute(c.d, { paymentId: a.paymentId, reasonHash: a.reasonHash, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.reclaim": {
    sigs: [{ who: () => "payer's reclaim", pub: "machinePubkey", sig: "sig", key: machineKey(async (a, c) => (await payment(c, a.paymentId)).payer),
      msg: (a, c) => encodeReclaim(c.d, { paymentId: a.paymentId, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.resolveDispute": {
    sigs: [{ who: () => "operator decision", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodeResolveDispute(c.d, { paymentId: a.paymentId, payProvider: a.payProvider, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.setPolicy": {
    sigs: [{ who: () => "operator spending policy", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodeSetPolicy(c.d, { machineId: a.machineId, categories: [...a.categories], dailyCaps: [...a.dailyCaps], perTxMax: [...a.perTxMax], providers: [...a.providers], nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.setVelocity": {
    sigs: [{ who: () => "operator velocity limit", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodeSetVelocity(c.d, { machineId: a.machineId, maxPaymentsPerHour: Number(a.maxPerHour), nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.unfreeze": {
    sigs: [{ who: () => "operator unfreeze", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodeUnfreeze(c.d, { machineId: a.machineId, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "MachineWallet.withdraw": {
    sigs: [
      { who: () => "machine's withdrawal", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId),
        msg: (a, c) => encodeWithdraw(c.d, { machineId: a.machineId, to: a.to, amount: a.amount, nonce: a.nonce, deadline: a.deadline }) },
      { who: () => "operator co-signature", pub: "operatorPubkey", sig: "operatorSig", key: OPERATOR,
        msg: (a, c) => encodeWithdraw(c.d, { machineId: a.machineId, to: a.to, amount: a.amount, nonce: a.nonce, deadline: a.deadline }) },
    ],
  },
  "FixChannel.publishFix": {
    sigs: [{ who: (a) => `${ROLE_NAME[a.role]} publishes the sealed fix`, pub: "pubkey", sig: "sig", key: roleKey((a) => Number(a.role)),
      msg: (a, c) => encodePublishFix(c.d, { recalledReleaseId: a.recalledReleaseId, fixedReleaseId: a.fixedReleaseId, envelopeHash: a.envelopeHash, recipientsHash: a.recipientsHash, recipientCount: Number(a.recipientCount), vaultUri: a.vaultUri, role: Number(a.role), nonce: a.nonce, deadline: a.deadline }) }],
    notChecked: ["The sealed fix itself (ML-KEM-1024 envelope) can only be opened by its recipients; only its hash and the signatures over it are checked."],
  },
  "FixChannel.ackFix": {
    sigs: [{ who: () => "machine confirms it installed the fix", pub: "machinePubkey", sig: "sig", key: machineKey((a) => a.machineId),
      msg: (a, c) => encodeAckFix(c.d, { machineId: a.machineId, fixId: a.fixId, installedManifestHash: a.installedManifestHash, nonce: a.nonce, deadline: a.deadline }) }],
  },
  "IncidentFeed.registerInsurer": {
    sigs: [{ who: () => "insurer key (proof of possession)", pub: "insurerPubkey", sig: "popSig", key: selfKey("insurerPubkey"),
      msg: (a, c) => encodeRegisterInsurer(c.d, { insurerKeyHash: keccak256(a.insurerPubkey), insurerKemKeyHash: a.kemKeyHash }) }],
    extra: async (a, c) => c.ok ? [await stored(c, "the insurer key the contract now stores", read(c, c.to, "insurerKeyHash", [], c.post), keccak256(a.insurerPubkey))] : [],
  },
  "IncidentFeed.postIncident": {
    sigs: [{ who: () => "operator's incident report", pub: "operatorPubkey", sig: "sig", key: OPERATOR,
      msg: (a, c) => encodePostIncident(c.d, { machineId: a.machineId, kind: Number(a.kind), envelopeHash: a.envelopeHash, refTxHash: a.refTxHash, uri: a.uri, nonce: a.nonce, deadline: a.deadline }) }],
    notChecked: ["The sealed report (ML-KEM-1024 envelope) can only be opened by the insurer and auditor; only its hash and the operator's signature are checked."],
  },
  "RollupTrustCourt.registerSubmitter": {
    sigs: [{ who: () => "batch submitter key (proof of possession)", pub: "pubkey", sig: "popSig", key: selfKey("pubkey"),
      msg: (a, c) => encodeRegisterSubmitter(c.d, { submitterKeyHash: keccak256(a.pubkey) }) }],
  },
  "RollupTrustCourt.commitBatch": {
    sigs: [{ who: () => "bonded batch submitter", pub: "submitterPubkey", sig: "sig",
      key: async (a, c) => {
        const kh = keccak256(a.submitterPubkey);
        const reg = await read(c, c.to, "submitterRegistered", [kh], c.pre);
        return { hash: reg ? kh : ("0x" + "00".repeat(32)) as Hex, source: `RollupTrustCourt.submitterRegistered(keccak256(pubkey)) = ${reg} at block ${c.pre}`, level: "chain" };
      },
      msg: (a, c) => encodeCommitBatch(c.d, { submitterKeyHash: keccak256(a.submitterPubkey), batchIndex: a.batchIndex, payRoot: a.payRoot, batchTime: a.batchTime, anchorRef: a.anchorRef, nonce: a.nonce, deadline: a.deadline }) }],
  },
};

async function stored(_c: Ctx, label: string, p: Promise<Hex>, expect: Hex): Promise<Check> {
  try {
    const v = await p;
    return { label: `Contract state: ${label} equals keccak256(public key)`, level: "chain", ok: v.toLowerCase() === expect.toLowerCase(), detail: `${v}` };
  } catch (e) {
    return { label: `Contract state: ${label}`, level: "chain", ok: false, detail: `could not read: ${(e as Error).message.split("\n")[0]}` };
  }
}

// Older MachineWallet versions: ABIs built from their git commits (forge build at that commit; packages/verify/legacy/).
// Their calls are decoded and named, but their signed-message layouts are not re-derived here, so they are never "verified".
import LEGACY_V2 from "../legacy/MachineWallet-ad4d3cc.json" with { type: "json" };
import LEGACY_V3 from "../legacy/MachineWallet-312e66b.json" with { type: "json" };
import LEGACY_V4 from "../legacy/MachineWallet-4f9b4ba.json" with { type: "json" };
import LEGACY_V5 from "../legacy/MachineWallet-a08d87f.json" with { type: "json" };
export const LEGACY: Record<string, { label: string; commit: string; abi: Abi }> = {
  "0xa2fc5a0799b89afd6062dc75c05d8b5f8d058252": { label: "MachineWallet v2", commit: "ad4d3cc", abi: LEGACY_V2 as Abi },
  "0x7da336fb5636d271c426246ed12368ef35d6ed5d": { label: "MachineWallet v3", commit: "312e66b", abi: LEGACY_V3 as Abi },
  "0x147c2edf6b05322ff3ae28945ebb27f21e1cba00": { label: "MachineWallet v4", commit: "4f9b4ba", abi: LEGACY_V4 as Abi },
  "0xb247445d663e343d15b9958ca93c7ded487d78f2": { label: "MachineWallet v5", commit: "a08d87f", abi: LEGACY_V5 as Abi },
};
/** current deployment (deployments/diana.json): decode by the contract actually called when it is known */
const CURRENT: Record<string, ContractName> = {
  "0xf8b2555b1b60dda376e8c48d09cbb7e57666bd04": "ReleaseRegistry", "0x0eb82a1b72961d9319b46611e36abe796eeaf81a": "FleetRegistry",
  "0xb4ee37ad032e409813ee754c1d2434f4fcfd79a9": "Attestation", "0x242f1ee6dd0da625405b13328c53b4b704b9df84": "MachineWallet",
  "0x6ea20e44887efef263fc7806a1d422a44c00f368": "ClassicalMachineWallet", "0x53723a248c30dec69d53f996bd167bda02d719f9": "FixChannel",
  "0x88e13d444274273f89b8faa749cbc01b86f38658": "HardwareKeyRegistry", "0xac69b213e9e948509dda70f71a9be7aaf09d2881": "IncidentFeed",
  "0x14bd04fe313a17a237d72b09fd808e26f9478d5d": "TrustJournal", "0xa8b52d788fcc22e23fd6b37a2b0048259dc5437c": "RollupTrustCourt",
} as Record<string, ContractName>;
const FUSD = "0x97143b771d34ddb9130b807b135ae675a5a963ca";
const ALL_ERRORS: Abi = [...Object.values(ABI), ...Object.values(LEGACY).map((l) => l.abi)].flatMap((a) => (a as readonly any[]).filter((x) => x.type === "error"))
  .filter((x: any, i, arr: any[]) => arr.findIndex((y) => y.name === x.name && JSON.stringify(y.inputs) === JSON.stringify(x.inputs)) === i) as Abi;

export function decodeCall(input: Hex, to?: string): { name: ContractName; fn: string; args: A } | undefined {
  const known = to ? CURRENT[to.toLowerCase()] : undefined;
  if (known && (ABI as any)[known]) {
    try {
      const abi = (ABI as any)[known] as Abi;
      const r = decodeFunctionData({ abi, data: input }) as { functionName: string; args?: readonly unknown[] };
      const item = (abi as any[]).find((x) => x.type === "function" && x.name === r.functionName && (x.inputs?.length ?? 0) === (r.args?.length ?? 0));
      if (item) {
        const args: A = {};
        item.inputs.forEach((inp: any, i: number) => (args[inp.name || `arg${i}`] = (r.args as any[])[i]));
        return { name: known, fn: r.functionName, args };
      }
    } catch { /* fall through */ }
  }
  for (const [name, abi] of Object.entries(ABI) as [ContractName, Abi][]) {
    try {
      const r = decodeFunctionData({ abi, data: input }) as { functionName: string; args?: readonly unknown[] };
      const item = (abi as any[]).find((x) => x.type === "function" && x.name === r.functionName && (x.inputs?.length ?? 0) === (r.args?.length ?? 0));
      if (!item) continue;
      const args: A = {};
      item.inputs.forEach((inp: any, i: number) => (args[inp.name || `arg${i}`] = (r.args as any[])[i]));
      // prefer the contract that actually has a spec for this function (several contracts share helper names)
      if (SPECS[`${name}.${r.functionName}`] || !Object.keys(SPECS).some((k) => k.endsWith(`.${r.functionName}`))) return { name, fn: r.functionName, args };
    } catch { /* not this contract */ }
  }
  return undefined;
}

export interface TxVerification {
  hash: Hex;
  found: boolean;
  status?: "success" | "reverted";
  block?: bigint;
  contract?: string;
  to?: Address;
  fn?: string;
  revertReason?: string;
  signatures: { who: string; ok: boolean }[];
  checks: Check[];
  notChecked: string[];
  verified: boolean;
}

export interface VerifyOptions {
  client?: PublicClient;
  /** test hook: change the decoded calldata before checking (tamper tests) */
  tamper?: (input: Hex) => Hex;
  /** test hook: sign-domain contract address to use instead of tx.to (tamper tests) */
  domainContract?: Address;
}

export async function verifyEvmTx(hash: Hex, opts: VerifyOptions = {}): Promise<TxVerification> {
  const client = opts.client ?? dianaClient();
  const out: TxVerification = { hash, found: false, signatures: [], checks: [], notChecked: [], verified: false };
  const chk = (c: Check) => out.checks.push(c);
  let tx, rc;
  try {
    [tx, rc] = await Promise.all([client.getTransaction({ hash }), client.getTransactionReceipt({ hash })]);
  } catch (e) {
    chk({ label: "Transaction found on QoreChain Diana", level: "chain", ok: false, detail: (e as Error).message.split("\n")[0] });
    return out;
  }
  out.found = true;
  out.status = rc.status;
  out.block = rc.blockNumber;
  out.to = tx.to ?? undefined;
  chk({ label: `Included in Diana block ${rc.blockNumber}, receipt status ${rc.status}`, level: "chain", ok: true, detail: `${DIANA.evmRpc} eth_getTransactionReceipt` });
  chk({ label: "Chain id is Diana testnet (9800)", level: "chain", ok: Number(tx.chainId ?? DIANA.chainId) === DIANA.chainId, detail: String(tx.chainId) });
  if (!tx.to) { out.notChecked.push("Contract creation; nothing to check against a deployed contract."); return out; }

  const input = opts.tamper ? opts.tamper(tx.input) : tx.input;
  const dec = decodeCall(input, tx.to);
  if (!dec) {
    const leg = LEGACY[tx.to.toLowerCase()];
    let legFn: string | undefined;
    if (leg) try { legFn = (decodeFunctionData({ abi: leg.abi, data: input }) as any).functionName; } catch { /* not decodable */ }
    if (tx.to.toLowerCase() === FUSD) {
      try { out.fn = (decodeFunctionData({ abi: erc20Abi, data: input }) as any).functionName; } catch { /* keep */ }
      out.contract = "fUSD (ERC-20 test token)";
      out.notChecked.push("A plain ERC-20 call to the fUSD test token: it is authorised by the sender's classical EVM key only, so there is no ML-DSA-87 signature to check. Inclusion and status are shown.");
    } else if (leg && legFn) {
      out.contract = leg.label; out.fn = legFn;
      out.notChecked.push(`Decoded with the ${leg.label} ABI, built from git commit ${leg.commit} (packages/verify/legacy). That version's signed-message layout is not re-derived here, so its ML-DSA-87 signatures are not re-checked: inclusion, status and the decoded function only.`);
    } else {
      out.notChecked.push("The calldata does not match any BRONT contract ABI, current or older. Not independently checked here.");
    }
    if (rc.status === "reverted") {
      try { await client.call({ account: tx.from, to: tx.to, data: tx.input, gas: tx.gas, blockNumber: rc.blockNumber - 1n }); }
      catch (e) {
        let d: any = e;
        while (d && !(typeof d.data === "string" || typeof d.data?.data === "string") && d.cause) d = d.cause;
        try { out.revertReason = decodeErrorResult({ abi: [...ALL_ERRORS, ...erc20Abi.filter((x: any) => x.type === "error")] as Abi, data: (d?.data?.data ?? d?.data) as Hex }).errorName; } catch { /* keep */ }
      }
      if (out.revertReason) chk({ label: `Refusal re-derived: replaying the tx against the state before its block reverts with ${out.revertReason}`, level: "chain", ok: true, detail: `eth_call at block ${rc.blockNumber - 1n}` });
    }
    // a refusal is verified when its reason is re-derived from the chain (same rule as for current contracts)
    out.verified = rc.status === "reverted" && !!out.revertReason;
    return out;
  }
  out.contract = dec.name;
  out.fn = dec.fn;
  const spec = SPECS[`${dec.name}.${dec.fn}`];
  const ctx: Ctx = {
    client, to: tx.to, name: dec.name, pre: rc.blockNumber - 1n, post: rc.blockNumber,
    d: { chainId: BigInt(DIANA.chainId), verifyingContract: opts.domainContract ?? tx.to }, ok: rc.status === "success",
  };

  if (rc.status === "reverted") {
    let reason = "not re-derivable";
    try {
      await client.call({ account: tx.from, to: tx.to, data: tx.input, gas: tx.gas, blockNumber: ctx.pre });
      reason = "replay did not revert";
    } catch (e) {
      let d: any = e;
      while (d && !(typeof d.data === "string" || typeof d.data?.data === "string") && d.cause) d = d.cause;
      const raw = (d?.data?.data ?? d?.data) as Hex | undefined;
      try { reason = decodeErrorResult({ abi: ALL_ERRORS, data: raw! }).errorName; } catch { /* keep */ }
    }
    out.revertReason = reason;
    chk({ label: `Refusal re-derived: replaying the tx against the state before its block reverts with ${reason}`, level: "chain",
      ok: reason !== "replay did not revert" && reason !== "not re-derivable", detail: `eth_call at block ${ctx.pre}` });
  }

  if (!spec) {
    out.notChecked.push(`${dec.name}.${dec.fn} carries no ML-DSA-87 signature (or has no spec here); only inclusion and status are checked.`);
    out.verified = out.status === "reverted" ? out.checks.every((c) => c.ok) : false;
    return out;
  }
  const refused = rc.status === "reverted";
  for (const s of spec.sigs) {
    const who = s.who(dec.args);
    const pub = dec.args[s.pub] as Hex, sig = dec.args[s.sig] as Hex;
    let ok = false;
    try {
      const k = await s.key(dec.args, ctx);
      const kh = keccak256(pub);
      const keyOk = kh.toLowerCase() === k.hash.toLowerCase();
      chk({ label: `${who}: public key matches the registered key hash`, level: k.level === "chain" ? "chain" : "crypto", ok: keyOk,
        detail: `keccak256(pubkey) = ${kh}; expected ${k.hash} (${k.source})`, informational: refused });
      const msg = await s.msg(dec.args, ctx);
      const sigOk = verify(pub, msg, sig);
      chk({ label: `${who}: ML-DSA-87 signature verified in this browser over the rebuilt message`, level: "crypto", ok: sigOk,
        detail: `message ${msg.length / 2 - 1} bytes, keccak256 ${keccak256(msg)}; signature ${sig.length / 2 - 1} bytes`, informational: refused });
      ok = keyOk && sigOk;
    } catch (e) {
      chk({ label: `${who}: could not be checked`, level: "chain", ok: false, detail: (e as Error).message.split("\n")[0], informational: refused });
    }
    out.signatures.push({ who, ok });
  }
  if (spec.extra) for (const c of await spec.extra(dec.args, ctx)) chk(c);
  if (spec.notChecked) out.notChecked.push(...spec.notChecked);
  // a refusal is verified when its revert reason is re-derived from the chain; a success when every key and signature check passes
  out.verified = refused ? out.checks.filter((c) => !c.informational).every((c) => c.ok) : verdictOf(out.checks);
  return out;
}
