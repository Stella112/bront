// Attacker model for demo scenario 2: holds a CLASSICAL EVM key (it can get transactions mined — here through
// the relayer, i.e. a classical-key sender) and its OWN ML-DSA key, but NOT the maker's ML-DSA key.
import { encodeApproveRelease, keyHash, sign, type PQKey } from "@bront/pq";
import { intent, type RelayerResult } from "./relayer-client.js";
import { domain, freshNonce, deadline } from "./chain.js";
import type { ReleaseInfo } from "./roles.js";

export class Attacker {
  constructor(readonly ownKey: PQKey, readonly makerPubkeyHex: `0x${string}`) {}

  propose(rel: Omit<ReleaseInfo, "releaseId">, force = false): Promise<RelayerResult> {
    return intent("proposeRelease", [rel.deviceClass, rel.version, rel.manifestHash], force);
  }

  /** Push the release live with no ML-DSA approvals at all. */
  activate(releaseId: bigint): Promise<RelayerResult> {
    return intent("activateRelease", [releaseId], true);
  }

  /** Present the maker's PUBLIC key with a signature made by the attacker's own key. */
  async forgeMakerApproval(rel: ReleaseInfo): Promise<RelayerResult> {
    const nonce = await freshNonce("ReleaseRegistry", keyHash(this.ownKey));
    const dl = await deadline();
    const msg = encodeApproveRelease(domain("ReleaseRegistry"), { ...rel, role: 0, nonce, deadline: dl });
    return intent("approveRelease", [rel.releaseId, 0, this.makerPubkeyHex, nonce, dl, sign(this.ownKey, msg)], true);
  }
}
