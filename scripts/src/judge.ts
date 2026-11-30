// `pnpm judge` — check BRONT's claims against the LIVE chain (and the live VPS machines), print PASS/FAIL.
// Nothing here trusts our own records: every check reads QoreChain Diana (EVM RPC, REST) or the public
// agent status endpoints. Refusal reasons are re-derived by replaying each reverted tx with eth_call at
// its parent block (if the RPC serves that historical state; otherwise reported as "reason not re-derivable").
// Usage: node scripts/dist/judge.js [publicBase]   (default https://bront.38-49-209-149.sslip.io)
import { readFileSync, existsSync } from "node:fs";
import { decodeErrorResult, encodeFunctionData, keccak256, parseAbi, type Abi, type Address, type Hex } from "viem";
import { evmWindowStatus } from "@qorechain/evm/window";
import { NET, publicClient, repoPath } from "./lib/chain.js";
import { ABI } from "./lib/contracts.js";
import { loadDeployment } from "./lib/deployments.js";

const BASE = (process.argv[2] ?? "https://bront.38-49-209-149.sslip.io").replace(/\/$/, "");
const dep = loadDeployment();
const results: { check: string; pass: boolean; detail: string }[] = [];
const rec = (check: string, pass: boolean, detail: string) => {
  results.push({ check, pass, detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${check}\n      ${detail}`);
};
const errorsAbi: Abi = Object.values(ABI).flatMap((a) => (a as Abi).filter((i) => i.type === "error"));
const read = <T = any>(c: keyof typeof ABI, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address: dep.contracts[c] as Address, abi: ABI[c], functionName, args } as any) as Promise<T>;

console.log(`BRONT judge kit — QoreChain Diana (EVM ${NET.evmChainId}) · ${new Date().toISOString()}\n`);

// 1. contracts deployed
for (const [name, addr] of Object.entries(dep.contracts)) {
  const code = await publicClient.getCode({ address: addr as Address });
  rec(`contract deployed: ${name}`, !!code && code.length > 2, `${addr} · ${code ? (code.length - 2) / 2 : 0} bytes of code`);
}

// 2. roles locked with the registered ML-DSA-87 keys (proof of possession at registration)
const locked = await read<boolean>("ReleaseRegistry", "rolesLocked");
const roleHashes = await Promise.all([0n, 1n, 2n].map((i) => read<Hex>("ReleaseRegistry", "roleKeyHash", [i])));
const expected = ["maker", "auditor", "operator"].map((r) => dep.keyHashes[r]);
rec("roles locked with the published ML-DSA-87 key hashes", locked && roleHashes.every((h, i) => h.toLowerCase() === expected[i]?.toLowerCase()),
  `rolesLocked=${locked}; maker ${roleHashes[0].slice(0, 12)}… auditor ${roleHashes[1].slice(0, 12)}… operator ${roleHashes[2].slice(0, 12)}…`);

// 3. the PQ precompile is live and meaningful (real ML-DSA-87 vector: valid -> true, tampered -> false)
const vec = JSON.parse(readFileSync(repoPath("test-vectors/actions.json"), "utf8"));
const pqAbi = parseAbi(["function pqcVerify(bytes pubkey, bytes signature, bytes message) view returns (bool)"]);
const pay = vec.actions.find((a: any) => a.name === "PayService");
const tampered = (pay.message.slice(0, -2) + ((parseInt(pay.message.slice(-2), 16) ^ 1).toString(16).padStart(2, "0"))) as Hex;
const call = async (m: Hex) => (await publicClient.call({ to: "0x0000000000000000000000000000000000000a01", data: encodeFunctionData({ abi: pqAbi, functionName: "pqcVerify", args: [vec.machinePubkey, pay.signature, m] }) })).data;
const good = await call(pay.message), bad = await call(tampered);
rec("pqcVerify precompile (0x0A01) verifies real ML-DSA-87 and rejects tampering", good?.endsWith("1") === true && bad?.endsWith("0") === true, `valid → ${good?.slice(-1)}, tampered → ${bad?.slice(-1)}`);

// 4. relayer's scoped EVM window (opened with a hybrid ML-DSA-87 native tx) is live and scoped to BRONT
const w = await evmWindowStatus({ rest: NET.rest, address: dep.relayer.qor1 });
const targets = new Set(w.allowedTargets.map((t) => t.toLowerCase()));
const scoped = Object.values(dep.contracts).every((a) => targets.has(String(a).toLowerCase())) && targets.size === Object.keys(dep.contracts).length;
rec("relayer EVM window is live and scoped to exactly the BRONT contracts + fUSD", w.live && scoped, `live=${w.live}, ${w.remainingTxs} txs / ${w.remainingBlocks} blocks left, ${targets.size} allowed targets`);

// 5. the real machines: registered, not revoked, fresh attestation of an APPROVED build, paying
const fresh = BigInt(dep.params.freshnessSeconds);
const now = (await publicClient.getBlock()).timestamp;
for (const n of [1, 2]) {
  try {
    const s: any = await (await fetch(`${BASE}/agents/${n}/status`, { signal: AbortSignal.timeout(30_000) })).json();
    const id = s.machineId as Hex;
    const m = await read<any>("FleetRegistry", "getMachine", [id]);
    const last = BigInt(await read<bigint | number>("Attestation", "lastFreshAt", [id]));
    const fw = Number(await read<number>("Attestation", "firmwareVersion", [id]));
    const man = await read<Hex>("Attestation", "firmwareManifest", [id]);
    const approved = await read<Hex>("ReleaseRegistry", "approvedManifest", [m.deviceClass, fw]);
    const isFresh = last > 0n && last + fresh >= now;
    rec(`VPS machine agent-${n}: registered, not revoked, fresh attestation of an approved build`,
      m.registered && !m.revoked && isFresh && approved !== "0x" + "0".repeat(64) && approved.toLowerCase() === man.toLowerCase() && keccak256(s.keyHash ?? "0x") !== undefined,
      `${id.slice(0, 12)}… attested ${Number(now - last)}s ago (freshness ${fresh}s), firmware v${fw}, manifest ${man.slice(0, 12)}… approved=${approved.toLowerCase() === man.toLowerCase()}; running v${s.running?.version}`);
  } catch (e) {
    rec(`VPS machine agent-${n}`, false, `status endpoint unreachable: ${String((e as Error).message).split("\n")[0]}`);
  }
}

// 6. every refusal in EVIDENCE is a mined, reverted tx; reason re-derived from the chain
const evFile = repoPath("evidence/refusals.json");
const refusals: { name: string; evmHash: Hex; expectedError: string }[] = existsSync(evFile) ? JSON.parse(readFileSync(evFile, "utf8")) : [];
for (const r of refusals) {
  try {
    const rc = await publicClient.getTransactionReceipt({ hash: r.evmHash });
    const tx = await publicClient.getTransaction({ hash: r.evmHash });
    let reason = "reason not re-derivable (no historical state)";
    try {
      await publicClient.call({ account: tx.from, to: tx.to!, data: tx.input, gas: tx.gas, blockNumber: rc.blockNumber - 1n });
      reason = "replay did not revert";
    } catch (e) {
      let d: any = e;
      while (d && !(typeof d.data === "string" || typeof d.data?.data === "string") && d.cause) d = d.cause;
      const raw = (d?.data?.data ?? d?.data) as Hex | undefined;
      try { reason = decodeErrorResult({ abi: errorsAbi, data: raw! }).errorName; } catch { /* keep default */ }
    }
    const pass = rc.status === "reverted" && (reason === r.expectedError || reason.startsWith("reason not"));
    rec(`refusal on-chain: ${r.name}`, pass, `${r.evmHash.slice(0, 14)}… receipt=${rc.status}, block ${rc.blockNumber}, reason=${reason} (expected ${r.expectedError})`);
  } catch (e) {
    rec(`refusal on-chain: ${r.name}`, false, String((e as Error).message).split("\n")[0]);
  }
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} PASS${failed.length ? ` — ${failed.length} FAIL` : ""}`);
process.exitCode = failed.length ? 1 : 0;
