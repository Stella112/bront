// Spike R1 (read-only part): what does creating a rollup on Diana cost today?
// API: @qorechain/rdk 0.9.0 (installed; same calls as qorechain/build-before-qday workshop-4/01-rollup/rollup.mjs lines 24-25, 106):
//   createRdkClient({ network: "testnet" }), new RestClient(rest), rest.getParams(), rest.listRollups()
import { createRdkClient, RestClient } from "@qorechain/rdk";
const rdk = createRdkClient({ network: "testnet" });
const rest = new RestClient(rdk.network.endpoints.rest);
const params = await rest.getParams();
const all = await rest.listRollups();
const qor = (u) => Number(u) / 1e6;
console.log(JSON.stringify({
  endpoints: rdk.network.endpoints,
  params: Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === "bigint" ? v.toString() : v])),
  minStakeForRollupQOR: qor(params.minStakeForRollup),
  minSubmitterBondQOR: qor(params.minSubmitterBond),
  rollups: all.length,
  active: all.filter((r) => r.status.includes("ACTIVE")).map((r) => `${r.rollupId} ${r.settlementMode} ${r.vmType} @${r.createdHeight}`).slice(0, 25),
}, (_k, v) => (typeof v === "bigint" ? v.toString() : v), 2));
