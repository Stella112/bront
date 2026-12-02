// Build an ML-DSA-87-signed BRONT intent WITHOUT submitting it, so ANY account can relay it (relay-self).
// The signature is made with a Bront Devices role key (keys/maker/<role>.seed, git-ignored; never printed).
// Usage: node scripts/dist/sign-intent.js set-velocity <machineId> <maxPerHour> > intent.json
//        node scripts/dist/sign-intent.js unfreeze <machineId> > intent.json
import { type Address, type Hex } from "viem";
import { encodeSetVelocity, encodeUnfreeze, keyHash, pubHex, sign } from "@bront/pq";
import { ABI, loadDemoKeys, loadDeployment, publicClient } from "./lib/index.js";

const [cmd, machineId, arg] = process.argv.slice(2);
const d = loadDeployment();
const wallet = d.contracts.MachineWallet as Address;
const dom = { chainId: 9800n, verifyingContract: wallet };
const op = loadDemoKeys().operator;
const head = await publicClient.getBlock();
const deadline = head.timestamp + 3600n;
let nonce = BigInt(Date.now());
while (await publicClient.readContract({ address: wallet, abi: ABI.MachineWallet, functionName: "nonceUsed", args: [keyHash(op), nonce] })) nonce++;

const str = (o: unknown) => JSON.stringify(o, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2);
if (!/^0x[0-9a-fA-F]{64}$/.test(machineId ?? "")) throw new Error("machineId must be bytes32 hex");
if (cmd === "set-velocity") {
  const max = Number(arg ?? 0);
  const msg = encodeSetVelocity(dom, { machineId: machineId as Hex, maxPaymentsPerHour: max, nonce, deadline });
  console.log(str({ action: "setVelocity", args: [machineId, max, nonce, deadline, pubHex(op), sign(op, msg)] }));
} else if (cmd === "unfreeze") {
  const msg = encodeUnfreeze(dom, { machineId: machineId as Hex, nonce, deadline });
  console.log(str({ action: "unfreeze", args: [machineId, nonce, deadline, pubHex(op), sign(op, msg)] }));
} else {
  throw new Error("usage: sign-intent set-velocity <machineId> <max> | unfreeze <machineId>");
}
