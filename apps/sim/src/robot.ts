// SIMULATED robot: an identity with a real ML-DSA-87 key that verifies bundles locally, "installs" firmware
// (a local JSON file — no hardware), answers on-chain attestation challenges and pays for charging.
import { writeFileSync, mkdirSync } from "node:fs";
import type { Address, Hex } from "viem";
import { encodeAttest, encodePayService, keyHash, pubHex, sign, type PQKey } from "@bront/pq";
import { machineId as idOf } from "@bront/scripts";
import { intent, type RelayerResult } from "./relayer-client.js";
import { verifyBundle, type Bundle } from "./bundle.js";
import { dep, domain, freshNonce, deadline, read, roleKeyHashes } from "./chain.js";

const STATE = new URL("../../data/robots/", import.meta.url);

export class Robot {
  readonly id: Hex;
  firmware = 0;
  constructor(readonly name: string, readonly key: PQKey) {
    this.id = idOf(name);
  }

  /** Local PQ check of the bundle + on-chain approval check, then SIMULATED install. */
  async install(b: Bundle): Promise<{ ok: boolean; reason?: string; validRoles?: number[] }> {
    const check = verifyBundle(b, await roleKeyHashes());
    if (!check.ok) return check;
    if (!(await read<boolean>("ReleaseRegistry", "isApproved", [b.deviceClass, b.version]))) {
      return { ok: false, reason: "release not approved on-chain" };
    }
    this.firmware = b.version;
    mkdirSync(STATE, { recursive: true });
    writeFileSync(new URL(`${this.name}.json`, STATE), JSON.stringify({ simulated: true, name: this.name, firmware: b.version, releaseId: b.releaseId, installedAt: new Date().toISOString() }, null, 2));
    return check;
  }

  async requestChallenge(): Promise<RelayerResult> {
    return intent("requestChallenge", [this.id]);
  }

  /** Signed answer to a challenge: ML-DSA-87 over (machineId, firmware version, challenge). */
  attestationArgs(challenge: Hex, version = this.firmware): unknown[] {
    const msg = encodeAttest(domain("Attestation"), { machineId: this.id, version, challenge });
    return [this.id, version, challenge, pubHex(this.key), sign(this.key, msg)];
  }

  async attest(): Promise<{ challenge: RelayerResult; answer: RelayerResult; args: unknown[] }> {
    const challenge = await this.requestChallenge();
    const ch = challenge.returnValue?.challenge as Hex;
    if (!ch) throw new Error(`${this.name}: no challenge returned (${challenge.status})`);
    const args = this.attestationArgs(ch);
    const answer = await intent("submitAttestation", args);
    return { challenge, answer, args };
  }

  /** Signed payment intent to an approved payee. `force` = submit even if simulation predicts a revert. */
  async buyCharging(amount: bigint, force = false, payee: Address = dep.payees.chargingStation): Promise<RelayerResult> {
    const nonce = await freshNonce("MachineWallet", keyHash(this.key));
    const dl = await deadline();
    const msg = encodePayService(domain("MachineWallet"), { machineId: this.id, payee, amount, nonce, deadline: dl });
    return intent("payService", [this.id, payee, amount, nonce, dl, pubHex(this.key), sign(this.key, msg)], force);
  }
}
