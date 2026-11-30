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
    "RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint256 nonce,uint256 deadline)",
  MachinePoP: "MachinePoP(bytes32 machineId,bytes32 machineKeyHash)",
  RevokeMachine: "RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)",
  Attest: "Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)",
  SetPolicy: "SetPolicy(bytes32 machineId,uint256 dailyCap,address[] payees,uint256 nonce,uint256 deadline)",
  PayService:
    "PayService(bytes32 machineId,uint32 version,bytes32 manifestHash,address payee,uint256 amount,uint256 nonce,uint256 deadline)",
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
  p: { machineId: Hex; deviceClass: Hex; machineKeyHash: Hex; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "RegisterMachine"), p.machineId, p.deviceClass, p.machineKeyHash, p.nonce, p.deadline],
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

export const encodeSetPolicy = (
  d: Domain,
  p: { machineId: Hex; dailyCap: bigint; payees: Address[]; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint256" }, { type: "address[]" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "SetPolicy"), p.machineId, p.dailyCap, p.payees, p.nonce, p.deadline],
  );

/** The machine signs the firmware it RUNS (version + manifest hash); MachineWallet checks it equals what it attested. */
export const encodePayService = (
  d: Domain,
  p: { machineId: Hex; version: number; manifestHash: Hex; payee: Address; amount: bigint; nonce: bigint; deadline: bigint },
): Hex =>
  encodeAbiParameters(
    [...head, { type: "bytes32" }, { type: "uint32" }, { type: "bytes32" }, { type: "address" }, { type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
    [...h(d, "PayService"), p.machineId, p.version, p.manifestHash, p.payee, p.amount, p.nonce, p.deadline],
  );
