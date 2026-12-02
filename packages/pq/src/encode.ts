// BRONT action messages, byte-identical to the Solidity contracts (contracts/src/*.sol).
// Format: abi.encode("BRONT", chainId, verifyingContract, TYPEHASH, ...params[, nonce, deadline])
// viem encodeAbiParameters mirrors Solidity abi.encode: https://viem.sh/docs/abi/encodeAbiParameters
// Parity is enforced by contracts/test/EncodingParity.t.sol against test-vectors/actions.json.
import { encodeAbiParameters, keccak256, toBytes, type Address, type Hex } from "viem";

export const DOMAIN = "BRONT";

export const TYPES = {
  RegisterRoleKey: "RegisterRoleKey(uint8 role,bytes32 keyHash)",
  ApproveRelease:
    "ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)",
  RevokeRelease: "RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)",
  RegisterMachine:
    "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint8 kind,bytes32 serviceCategory,uint256 nonce,uint256 deadline)",
  MachinePoP: "MachinePoP(bytes32 machineId,bytes32 machineKeyHash)",
  RevokeMachine: "RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)",
  Attest: "Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)",
  SetPolicy:
    "SetPolicy(bytes32 machineId,bytes32[] categories,uint256[] dailyCaps,uint256[] perTxMax,bytes32[] providers,uint256 nonce,uint256 deadline)",
  Override: "Override(bytes32 machineId,bytes32 paymentHash,uint256 expiresAt)",
  BindHardwareKey: "BindHardwareKey(bytes32 machineId,bytes32 qx,bytes32 qy,uint256 nonce,uint256 deadline)",
  RegisterInsurer: "RegisterInsurer(bytes32 insurerKeyHash,bytes32 insurerKemKeyHash)",
  RegisterSubmitter: "RegisterSubmitter(bytes32 submitterKeyHash)",
  CommitBatch: "CommitBatch(bytes32 submitterKeyHash,uint256 batchIndex,bytes32 payRoot,uint64 batchTime,bytes32 anchorRef,uint256 nonce,uint256 deadline)",
  PayLeaf: "PayLeaf(uint256 batchIndex,bytes32 payerId,bytes32 providerId,uint256 payerReleaseId,uint256 providerReleaseId,uint256 amount,uint256 payIndex)",
  PostIncident:
    "PostIncident(bytes32 machineId,uint8 kind,bytes32 envelopeHash,bytes32 refTxHash,string uri,uint256 nonce,uint256 deadline)",
  PayService:
    "PayService(bytes32 machineId,bytes32 providerId,bytes32 category,uint32 version,bytes32 manifestHash,uint256 amount,uint256 nonce,uint256 deadline)",
  RecallRelease:
    "RecallRelease(uint256 releaseId,bytes32 reasonHash,uint8 severity,uint8 role,uint256 nonce,uint256 deadline)",
  BindKemKey: "BindKemKey(bytes32 machineId,bytes32 kemKeyHash,uint256 nonce,uint256 deadline)",
  ConfirmDelivery: "ConfirmDelivery(bytes32 paymentId,uint256 units,bytes32 resultHash,uint256 nonce,uint256 deadline)",
  Reclaim: "Reclaim(bytes32 paymentId,uint256 nonce,uint256 deadline)",
  /** v5: the payer disputes a delivery receipt inside the dispute window. */
  Dispute: "Dispute(bytes32 paymentId,bytes32 reasonHash,uint256 nonce,uint256 deadline)",
  /** v5: the operator decides a disputed payment. */
  ResolveDispute: "ResolveDispute(bytes32 paymentId,bool payProvider,uint256 nonce,uint256 deadline)",
  /** v5: the operator sets one machine's payments-per-hour limit. */
  SetVelocity: "SetVelocity(bytes32 machineId,uint32 maxPaymentsPerHour,uint256 nonce,uint256 deadline)",
  /** v5: the operator unfreezes a machine frozen by the velocity limit. */
  Unfreeze: "Unfreeze(bytes32 machineId,uint256 nonce,uint256 deadline)",
  Withdraw: "Withdraw(bytes32 machineId,address to,uint256 amount,uint256 nonce,uint256 deadline)",
  PublishFix:
    "PublishFix(uint256 recalledReleaseId,uint256 fixedReleaseId,bytes32 envelopeHash,bytes32 recipientsHash,uint32 recipientCount,string vaultUri,uint8 role,uint256 nonce,uint256 deadline)",
  AckFix: "AckFix(bytes32 machineId,bytes32 fixId,bytes32 installedManifestHash,uint256 nonce,uint256 deadline)",
  /** OFF-CHAIN (bront-1): a machine binds its rollup (qledger) account to its BRONT ML-DSA-87 identity. */
  RollupAccount: "RollupAccount(bytes32 machineId,bytes32 accountId)",
  /** OFF-CHAIN (bront-1): a machine's health check-in, posted to the rollup inbox (no balance change). */
  Checkin: "Checkin(bytes32 machineId,uint256 releaseId,bytes32 manifestHash,bytes32 challengeRef,uint256 timestamp)",
  /** OFF-CHAIN (bront-1): the watchtower's signed verdict on one batch. */
  WatchVerdict: "WatchVerdict(uint256 batchIndex,bytes32 stateRoot,bool rootOk,uint32 checkedPays,uint32 violations)",
  /** OFF-CHAIN: the maker's ML-DSA-87 signature over a sealed fix envelope (checked by machines before opening). */
  FixEnvelope: "FixEnvelope(bytes32 envelopeHash,uint256 fixedReleaseId,bytes32 fixedManifestHash)",
} as const;

export type ActionName = keyof typeof TYPES;
export const typehash = (name: ActionName): Hex => keccak256(toBytes(TYPES[name]));

export interface Domain {
  chainId: bigint;
  verifyingContract: Address;
}

const head = [{ type: "string" }, { type: "uint256" }, { type: "address" }, { type: "bytes32" }] as const;
const h = (d: Domain, name: ActionName) => [DOMAIN, d.chainId, d.verifyingContract, typehash(name)] as const;

export const ROLE = { MAKER: 0, AUDITOR: 1, OPERATOR: 2 } as const;
export const KIND = { CONSUMER: 0, PROVIDER: 1 } as const;
export const SEVERITY = { ADVISORY: 1, STOP_PAYMENTS: 2 } as const;
/** service categories are keccak256 of the upper-case name, e.g. keccak256("COMPUTE") */
export const category = (name: string): Hex => keccak256(toBytes(name));
/** escrow id, same as MachineWallet: keccak256(abi.encode(machineId, providerId, nonce)) */
export const paymentIdOf = (machineId: Hex, providerId: Hex, nonce: bigint): Hex =>
  keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }], [machineId, providerId, nonce]));
/** same as FixChannel.fixIdOf */
export const fixIdOf = (recalledReleaseId: bigint, fixedReleaseId: bigint, envelopeHash: Hex): Hex =>
  keccak256(
    encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "bytes32" }], [recalledReleaseId, fixedReleaseId, envelopeHash]),
  );

/** major.minor.patch -> uint32 (major*1e6 + minor*1e3 + patch), same as the contracts' convention. */
export const versionToUint = (major: number, minor: number, patch = 0): number => major * 1_000_000 + minor * 1_000 + patch;

export const encodeRegisterRoleKey = (d: Domain, p: { role: number; keyHash: Hex }): Hex =>
  encodeAbiParameters([...head, { type: "uint8" }, { type: "bytes32" }], [...h(d, "RegisterRoleKey"), p.role, p.keyHash]);

export const encodeApproveRelease = (
  d: Domain,
  p: { releaseId: bigint; deviceClass: Hex; version: number; manifestHash: Hex; role: number; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "uint256" }, { type: "bytes32" }, { type: "uint32" }, { type: "bytes32" }, { type: "uint8" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "ApproveRelease"), p.releaseId, p.deviceClass, p.version, p.manifestHash, p.role, p.nonce, p.deadline],
  );

export const encodeRevokeRelease = (d: Domain, p: { releaseId: bigint; role: number; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "uint256" }, { type: "uint8" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "RevokeRelease"), p.releaseId, p.role, p.nonce, p.deadline],
  );

export const encodeRegisterMachine = (
  d: Domain,
  p: { machineId: Hex; deviceClass: Hex; machineKeyHash: Hex; kind: number; serviceCategory: Hex; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint8" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "RegisterMachine"), p.machineId, p.deviceClass, p.machineKeyHash, p.kind, p.serviceCategory, p.nonce, p.deadline],
  );

export const encodeMachinePoP = (d: Domain, p: { machineId: Hex; machineKeyHash: Hex }): Hex =>
  encodeAbiParameters([...head, { type: "bytes32" }, { type: "bytes32" }], [...h(d, "MachinePoP"), p.machineId, p.machineKeyHash]);

export const encodeRevokeMachine = (d: Domain, p: { machineId: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "RevokeMachine"), p.machineId, p.nonce, p.deadline],
  );

export const encodeAttest = (d: Domain, p: { machineId: Hex; version: number; manifestHash: Hex; challenge: Hex }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint32" }, { type: "bytes32" }, { type: "bytes32" }],
    [...h(d, "Attest"), p.machineId, p.version, p.manifestHash, p.challenge],
  );

/** v4 (change order 9.4): per category a daily cap and a per-payment maximum; optional approved providers (empty = any trusted). */
export const encodeSetPolicy = (
  d: Domain,
  p: { machineId: Hex; categories: Hex[]; dailyCaps: bigint[]; perTxMax: bigint[]; providers: Hex[]; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [
      ...head, { type: "bytes32" }, { type: "bytes32[]" }, { type: "uint256[]" }, { type: "uint256[]" }, { type: "bytes32[]" },
      { type: "uint256" }, { type: "uint256" },
    ],
    [...h(d, "SetPolicy"), p.machineId, p.categories, p.dailyCaps, p.perTxMax, p.providers, p.nonce, p.deadline],
  );

/** The operator lets ONE payment exceed the caps: paymentHash = keccak256(encodePayService(...)). Single use, expiring. */
export const encodeOverride = (d: Domain, p: { machineId: Hex; paymentHash: Hex; expiresAt: bigint }): Hex =>
  encodeAbiParameters([...head, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }], [...h(d, "Override"), p.machineId, p.paymentHash, p.expiresAt]);

/** The machine binds its passkey (P-256 public key x, y) with its ML-DSA-87 key (HardwareKeyRegistry). */
export const encodeBindHardwareKey = (d: Domain, p: { machineId: Hex; qx: Hex; qy: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "BindHardwareKey"), p.machineId, p.qx, p.qy, p.nonce, p.deadline],
  );

/** Insurer proof of possession (IncidentFeed.registerInsurer). */
export const encodeRegisterInsurer = (d: Domain, p: { insurerKeyHash: Hex; insurerKemKeyHash: Hex }): Hex =>
  encodeAbiParameters([...head, { type: "bytes32" }, { type: "bytes32" }], [...h(d, "RegisterInsurer"), p.insurerKeyHash, p.insurerKemKeyHash]);

export const INCIDENT_KIND = { RECALL: 1, REVOCATION: 2, REFUSED_PAYMENT: 3, FIX_PUBLISHED: 4, LATE_FIX_ACK: 5 } as const;

/** Operator posts the hash of a sealed incident report (IncidentFeed.postIncident). */
export const encodePostIncident = (
  d: Domain,
  p: { machineId: Hex; kind: number; envelopeHash: Hex; refTxHash: Hex; uri: string; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint8" }, { type: "bytes32" }, { type: "bytes32" }, { type: "string" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "PostIncident"), p.machineId, p.kind, p.envelopeHash, p.refTxHash, p.uri, p.nonce, p.deadline],
  );

/** QoreSeal context for BRONT incident reports. */
export const INCIDENT_SEAL = { chainId: "qorechain-diana", purpose: "bront-incident-v1" } as const;

/** The machine signs the provider, category and the firmware it RUNS; MachineWallet checks it equals what it attested. */
export const encodePayService = (
  d: Domain,
  p: { machineId: Hex; providerId: Hex; category: Hex; version: number; manifestHash: Hex; amount: bigint; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [
      ...head,
      { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint32" }, { type: "bytes32" },
      { type: "uint256" }, { type: "uint256" }, { type: "uint256" },
    ],
    [...h(d, "PayService"), p.machineId, p.providerId, p.category, p.version, p.manifestHash, p.amount, p.nonce, p.deadline],
  );

export const encodeRecallRelease = (
  d: Domain,
  p: { releaseId: bigint; reasonHash: Hex; severity: number; role: number; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "uint256" }, { type: "bytes32" }, { type: "uint8" }, { type: "uint8" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "RecallRelease"), p.releaseId, p.reasonHash, p.severity, p.role, p.nonce, p.deadline],
  );

export const encodeBindKemKey = (d: Domain, p: { machineId: Hex; kemKeyHash: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "BindKemKey"), p.machineId, p.kemKeyHash, p.nonce, p.deadline],
  );

export const encodeConfirmDelivery = (
  d: Domain,
  p: { paymentId: Hex; units: bigint; resultHash: Hex; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "ConfirmDelivery"), p.paymentId, p.units, p.resultHash, p.nonce, p.deadline],
  );

export const encodeReclaim = (d: Domain, p: { paymentId: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "Reclaim"), p.paymentId, p.nonce, p.deadline],
  );

export const encodeDispute = (d: Domain, p: { paymentId: Hex; reasonHash: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "Dispute"), p.paymentId, p.reasonHash, p.nonce, p.deadline],
  );

export const encodeResolveDispute = (d: Domain, p: { paymentId: Hex; payProvider: boolean; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bool" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "ResolveDispute"), p.paymentId, p.payProvider, p.nonce, p.deadline],
  );

export const encodeSetVelocity = (d: Domain, p: { machineId: Hex; maxPaymentsPerHour: number; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "SetVelocity"), p.machineId, p.maxPaymentsPerHour, p.nonce, p.deadline],
  );

export const encodeUnfreeze = (d: Domain, p: { machineId: Hex; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "Unfreeze"), p.machineId, p.nonce, p.deadline],
  );

export const encodePublishFix = (
  d: Domain,
  p: {
    recalledReleaseId: bigint;
    fixedReleaseId: bigint;
    envelopeHash: Hex;
    recipientsHash: Hex;
    recipientCount: number;
    vaultUri: string;
    role: number;
    nonce: bigint;
    deadline: bigint;
  },
): Hex =>
  encodeAbiParameters(
    [
      ...head,
      { type: "uint256" }, { type: "uint256" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint32" },
      { type: "string" }, { type: "uint8" }, { type: "uint256" }, { type: "uint256" },
    ],
    [
      ...h(d, "PublishFix"),
      p.recalledReleaseId, p.fixedReleaseId, p.envelopeHash, p.recipientsHash, p.recipientCount, p.vaultUri, p.role, p.nonce, p.deadline,
    ],
  );

export const encodeAckFix = (
  d: Domain,
  p: { machineId: Hex; fixId: Hex; installedManifestHash: Hex; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "AckFix"), p.machineId, p.fixId, p.installedManifestHash, p.nonce, p.deadline],
  );

/** A machine (e.g. a provider cashing out) moves its MachineWallet balance to an address. */
export const encodeWithdraw = (d: Domain, p: { machineId: Hex; to: Address; amount: bigint; nonce: bigint; deadline: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "Withdraw"), p.machineId, p.to, p.amount, p.nonce, p.deadline],
  );

/** Off-chain message the maker signs over a sealed fix (domain = the FixChannel contract). */
export const encodeFixEnvelope = (d: Domain, p: { envelopeHash: Hex; fixedReleaseId: bigint; fixedManifestHash: Hex }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "bytes32" }],
    [...h(d, "FixEnvelope"), p.envelopeHash, p.fixedReleaseId, p.fixedManifestHash],
  );

/** QoreSeal context for BRONT fix bundles (HKDF info binds chain + purpose). */
export const FIX_SEAL = { chainId: "qorechain-diana", purpose: "bront-fix-v1" } as const;

/** bront-1 off-chain messages use this domain: chain 9800, verifyingContract = 0 (no EVM contract checks them). */
export const ROLLUP_DOMAIN: Domain = { chainId: 9800n, verifyingContract: "0x0000000000000000000000000000000000000000" };

export const encodeRollupAccount = (p: { machineId: Hex; accountId: Hex }): Hex =>
  encodeAbiParameters([...head, { type: "bytes32" }, { type: "bytes32" }], [...h(ROLLUP_DOMAIN, "RollupAccount"), p.machineId, p.accountId]);

export const encodeCheckin = (p: { machineId: Hex; releaseId: bigint; manifestHash: Hex; challengeRef: Hex; timestamp: bigint }): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }],
    [...h(ROLLUP_DOMAIN, "Checkin"), p.machineId, p.releaseId, p.manifestHash, p.challengeRef, p.timestamp],
  );

export const encodeWatchVerdict = (p: { batchIndex: bigint; stateRoot: Hex; rootOk: boolean; checkedPays: number; violations: number }): Hex =>
  encodeAbiParameters(
    [...head, { type: "uint256" }, { type: "bytes32" }, { type: "bool" }, { type: "uint32" }, { type: "uint32" }],
    [...h(ROLLUP_DOMAIN, "WatchVerdict"), p.batchIndex, p.stateRoot, p.rootOk, p.checkedPays, p.violations],
  );


// ------------------------------------------------------------------ RollupTrustCourt (change order 11.4)
/** A batch submitter's proof of possession of its ML-DSA-87 key. */
export const encodeRegisterSubmitter = (d: Domain, p: { submitterKeyHash: Hex }): Hex =>
  encodeAbiParameters([...head, { type: "bytes32" }], [...h(d, "RegisterSubmitter"), p.submitterKeyHash]);

/** The submitter's signed statement of the PAYs a bront-1 batch included (Merkle root of PayLeaf hashes). */
export const encodeCommitBatch = (
  d: Domain,
  p: { submitterKeyHash: Hex; batchIndex: bigint; payRoot: Hex; batchTime: bigint; anchorRef: Hex; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "bytes32" }, { type: "uint64" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "CommitBatch"), p.submitterKeyHash, p.batchIndex, p.payRoot, p.batchTime, p.anchorRef, p.nonce, p.deadline],
  );

export interface PayLeaf { batchIndex: bigint; payerId: Hex; providerId: Hex; payerReleaseId: bigint; providerReleaseId: bigint; amount: bigint; payIndex: bigint }

/** keccak256(abi.encode(PAY_LEAF_TYPEHASH, ...)) — same as RollupTrustCourt.leafHash. */
export const payLeafHash = (l: PayLeaf): Hex =>
  keccak256(encodeAbiParameters(
    [{ type: "bytes32" }, { type: "uint256" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
    [typehash("PayLeaf"), l.batchIndex, l.payerId, l.providerId, l.payerReleaseId, l.providerReleaseId, l.amount, l.payIndex],
  ));

/** Sorted-pair keccak Merkle tree, compatible with OpenZeppelin MerkleProof (commutative hashing). */
export function merkle(leaves: Hex[]): { root: Hex; proof: (i: number) => Hex[] } {
  const pair = (a: Hex, b: Hex): Hex => (BigInt(a) < BigInt(b) ? keccak256(`0x${a.slice(2)}${b.slice(2)}`) : keccak256(`0x${b.slice(2)}${a.slice(2)}`));
  const levels: Hex[][] = [leaves.length ? leaves : [keccak256("0x")]];
  while (levels[levels.length - 1].length > 1) {
    const cur = levels[levels.length - 1];
    const next: Hex[] = [];
    for (let i = 0; i < cur.length; i += 2) next.push(i + 1 < cur.length ? pair(cur[i], cur[i + 1]) : cur[i]);
    levels.push(next);
  }
  return {
    root: levels[levels.length - 1][0],
    proof: (i: number) => {
      const out: Hex[] = [];
      for (let l = 0; l < levels.length - 1; l++) {
        const sib = i ^ 1;
        if (sib < levels[l].length) out.push(levels[l][sib]);
        i >>= 1;
      }
      return out;
    },
  };
}
