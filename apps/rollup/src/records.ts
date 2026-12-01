// Compact binary BRONT records for the bront-1 inbox. A qledger-v1 post is at most 6,144 bytes (chain rule, so every
// fraud proof fits one transaction — QLEDGER_MAX_POST_BYTES), and an ML-DSA-87 signature alone is 4,627 bytes, so the
// records are binary and carry no public key. The machine's ML-DSA-87 public key is public already: it is in the
// calldata of its FleetRegistry.registerMachine transaction (machineKeyHash = keccak256(pubkey)).
//   BIND    "BRB1" | machineId[32] | accountId[32] | sig[4627]                                         = 4,695 bytes
//   CHECKIN "BRC1" | machineId[32] | releaseId[8] | manifestHash[32] | challengeRef[32] | timestamp[8] | sig[4627] = 4,743 bytes
import { bytesToHex, concat, decodeFunctionData, hexToBytes, parseAbiItem, toBytes, type Address, type Hex } from "viem";
import { ABI, loadDeployment, publicClient } from "@bront/scripts";

const MAGIC_BIND = toBytes("BRB1");
const MAGIC_CHECKIN = toBytes("BRC1");
const be64 = (n: bigint) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, n); return b; };
const rd64 = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, 8).getBigUint64(0);
const eq = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);

export const encodeBind = (r: { machineId: Hex; accountId: Hex; sig: Hex }) => concat([MAGIC_BIND, hexToBytes(r.machineId), hexToBytes(r.accountId), hexToBytes(r.sig)]);
export const encodeCheckinRecord = (r: { machineId: Hex; releaseId: bigint; manifestHash: Hex; challengeRef: Hex; timestamp: bigint; sig: Hex }) =>
  concat([MAGIC_CHECKIN, hexToBytes(r.machineId), be64(r.releaseId), hexToBytes(r.manifestHash), hexToBytes(r.challengeRef), be64(r.timestamp), hexToBytes(r.sig)]);

export type Rec =
  | { kind: "BIND"; machineId: Hex; accountId: Hex; sig: Hex }
  | { kind: "CHECKIN"; machineId: Hex; releaseId: bigint; manifestHash: Hex; challengeRef: Hex; timestamp: bigint; sig: Hex };

/** Parse a BRONT record; undefined for anything else (anyone can post to the inbox). */
export function decodeRecord(p: Uint8Array): Rec | undefined {
  if (p.length < 4) return undefined;
  const m = p.slice(0, 4);
  if (eq(m, MAGIC_BIND) && p.length === 4 + 32 + 32 + 4627) {
    return { kind: "BIND", machineId: bytesToHex(p.slice(4, 36)), accountId: bytesToHex(p.slice(36, 68)), sig: bytesToHex(p.slice(68)) };
  }
  if (eq(m, MAGIC_CHECKIN) && p.length === 4 + 32 + 8 + 32 + 32 + 8 + 4627) {
    return {
      kind: "CHECKIN", machineId: bytesToHex(p.slice(4, 36)), releaseId: rd64(p.slice(36, 44)), manifestHash: bytesToHex(p.slice(44, 76)),
      challengeRef: bytesToHex(p.slice(76, 108)), timestamp: rd64(p.slice(108, 116)), sig: bytesToHex(p.slice(116)),
    };
  }
  return undefined;
}

/** A machine's ML-DSA-87 public key, from the calldata of its registerMachine transaction (public data). */
const keys = new Map<string, Hex>();
export async function machinePubkey(machineId: Hex): Promise<Hex | undefined> {
  const k = machineId.toLowerCase();
  if (keys.has(k)) return keys.get(k);
  const dep = loadDeployment();
  const head = await publicClient.getBlockNumber();
  const start = BigInt((dep as any).deployBlock ?? 0);
  const ev = parseAbiItem("event MachineRegistered(bytes32 indexed machineId, bytes32 indexed deviceClass, bytes32 machineKeyHash, uint8 kind, bytes32 serviceCategory)");
  for (let from = start; from <= head; from += 9_000n) {
    const logs = await publicClient.getLogs({ address: dep.contracts.FleetRegistry as Address, event: ev, args: { machineId }, fromBlock: from, toBlock: from + 8_999n > head ? head : from + 8_999n });
    if (!logs.length) continue;
    const tx = await publicClient.getTransaction({ hash: logs[0].transactionHash! });
    // the registration may be direct, or forwarded; decode against FleetRegistry's ABI
    try {
      const { args } = decodeFunctionData({ abi: ABI.FleetRegistry, data: tx.input }) as { args: readonly unknown[] };
      const pk = args[4] as Hex;
      keys.set(k, pk);
      return pk;
    } catch {
      return undefined;
    }
  }
  return undefined;
}
