// Fleet + release state for the dashboard, read straight from the BRONT contracts on Diana.
import { existsSync, readFileSync } from "node:fs";
import { DEVICE_CLASS } from "@bront/scripts";
import { dep, read, blockTime } from "./chain.js";
import { robots, fmtV } from "./scenarios.js";
import { relayerHealth } from "./relayer-client.js";

const ROLE_NAMES = ["maker", "auditor", "operator"];

export async function fleetState() {
  const now = await blockTime();
  const day = now / 86400n;
  const freshness = BigInt(dep.params.freshnessSeconds);
  const fleet = await Promise.all(
    robots.map(async (r) => {
      const [m, freshRaw, fwRaw, spent, bal, payeeApproved] = await Promise.all([
        read<any>("FleetRegistry", "getMachine", [r.id]),
        read<bigint | number>("Attestation", "lastFreshAt", [r.id]),
        read<number>("Attestation", "firmwareVersion", [r.id]),
        read<bigint>("MachineWallet", "spentOnDay", [r.id, day]),
        read<bigint>("MachineWallet", "balanceOf", [r.id]),
        read<boolean>("MachineWallet", "isApprovedPayee", [r.id, dep.payees.chargingStation]),
      ]);
      const fresh = BigInt(freshRaw);
      const fw = Number(fwRaw);
      const local = new URL(`../../data/robots/${r.name}.json`, import.meta.url);
      return {
        name: r.name,
        machineId: r.id,
        registered: m.registered,
        revoked: m.revoked,
        attestedFirmware: fw ? fmtV(fw) : null,
        installedFirmware: existsSync(local) ? fmtV(JSON.parse(readFileSync(local, "utf8")).firmware) : null, // simulated
        lastAttestationAgeSec: fresh ? Number(now - fresh) : null,
        attestationFresh: fresh > 0n && fresh + freshness >= now,
        spentToday: Number(spent) / 1e6,
        dailyCap: Number(dep.params.dailyCap) / 1e6,
        balance: Number(bal) / 1e6,
        payeeApproved,
      };
    }),
  );
  const count = Number(await read<bigint>("ReleaseRegistry", "releaseCount"));
  const rels = await Promise.all(Array.from({ length: count }, (_, i) => read<any>("ReleaseRegistry", "getRelease", [BigInt(i)])));
  const releases = [];
  for (let i = 0; i < count; i++) {
    const rel = rels[i];
    releases.push({
      id: i,
      deviceClass: rel.deviceClass === DEVICE_CLASS ? "robot-class/charging-v1" : rel.deviceClass === "0x" ? "?" : "other (e.g. relayer-selftest)",
      version: fmtV(Number(rel.version)),
      approvals: ROLE_NAMES.filter((_, b) => (Number(rel.approvalMask) >> b) & 1),
      revocationVotes: ROLE_NAMES.filter((_, b) => (Number(rel.revokeMask) >> b) & 1),
      status: rel.revoked ? "revoked" : rel.approved ? "approved" : "pending",
    });
  }
  const [lastApproved, relayer] = await Promise.all([
    read<number>("ReleaseRegistry", "lastApprovedVersion", [DEVICE_CLASS]).then(Number),
    relayerHealth(),
  ]);
  return {
    network: { name: "QoreChain Diana testnet", evmChainId: 9800, explorer: "https://explore.qore.network" },
    contracts: dep.contracts,
    chargingStation: dep.payees.chargingStation,
    blockTime: Number(now),
    relayer,
    fleet,
    releases: releases.reverse(),
    lastApproved: lastApproved ? fmtV(lastApproved) : null,
  };
}
