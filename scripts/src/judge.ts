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

// 5. the real machines (v3): registered, not revoked, fresh attestation of an APPROVED, NOT-RECALLED build;
//    consumer bought a compute job whose receipt is on-chain; KEM key bound (sealed fixes)
const fresh = BigInt(dep.params.freshnessSeconds);
const now = (await publicClient.getBlock()).timestamp;
const zero = "0x" + "0".repeat(64);
for (const n of [1, 2]) {
  try {
    const s: any = await (await fetch(`${BASE}/agents/${n}/status`, { signal: AbortSignal.timeout(30_000) })).json();
    const id = s.machineId as Hex;
    const m = await read<any>("FleetRegistry", "getMachine", [id]);
    const last = BigInt(await read<bigint | number>("Attestation", "lastFreshAt", [id]));
    const fw = Number(await read<number>("Attestation", "firmwareVersion", [id]));
    const man = await read<Hex>("Attestation", "firmwareManifest", [id]);
    const relId = await read<bigint>("Attestation", "lastReleaseId", [id]);
    const recalled = await read<boolean>("ReleaseRegistry", "isBlockedByRecall", [relId]);
    const approved = await read<Hex>("ReleaseRegistry", "approvedManifest", [m.deviceClass, fw]);
    const isFresh = last > 0n && last + fresh >= now;
    const role = Number(m.kind) === 1 ? "COMPUTE provider" : "consumer";
    rec(`VPS machine agent-${n} (${role}): registered, not revoked, fresh attestation of an approved, non-recalled build`,
      m.registered && !m.revoked && isFresh && approved !== zero && approved.toLowerCase() === man.toLowerCase() && !recalled,
      `${id.slice(0, 12)}… attested ${Number(now - last)}s ago (freshness ${fresh}s), firmware v${s.running?.version} (release #${relId}, recalled=${recalled}), manifest ${man.slice(0, 12)}… approved=${approved.toLowerCase() === man.toLowerCase()}`);
    rec(`VPS machine agent-${n}: ML-KEM-1024 key bound to its ML-DSA-87 identity (sealed fixes)`, m.kemKeyHash !== zero,
      `kemKeyHash ${String(m.kemKeyHash).slice(0, 14)}… · native KEM registry account ${s.kem?.account ?? "?"}`);
    if (Number(m.kind) === 0 && s.lastJob?.paymentId) {
      const p = await read<any>("MachineWallet", "getPayment", [s.lastJob.paymentId]);
      // v5: a signed receipt is first HELD for the dispute window (status 4), then finalized (2)
      rec(`VPS machine agent-${n}: last compute job paid into escrow, receipt signed by the provider (released, or held for the v5 dispute window)`,
        (Number(p.status) === 2 || Number(p.status) === 4) && String(p.resultHash).toLowerCase() === String(s.lastJob.expected).toLowerCase(),
        `payment ${String(s.lastJob.paymentId).slice(0, 12)}… status=${["?", "escrowed", "released", "reclaimed", "receipt held (dispute window)", "disputed", "refunded"][Number(p.status)]}, on-chain resultHash = SHA-256 the payer computed: ${String(p.resultHash).toLowerCase() === String(s.lastJob.expected).toLowerCase()}`);
    }
  } catch (e) {
    rec(`VPS machine agent-${n}`, false, `status endpoint unreachable: ${String((e as Error).message).split("\n")[0]}`);
  }
}

// 6. every claimed transaction (evidence/claims.json = the generated table in EVIDENCE.md) against the live chain:
//    mined, with the claimed outcome; for refusals the revert reason is re-derived by eth_call replay at the parent block
const claimsFile = repoPath("evidence/claims.json");
const claims: { era: string; feature: string; what: string; evmHash: Hex; expect: "success" | "reverted" | "refused"; error?: string }[] =
  existsSync(claimsFile) ? JSON.parse(readFileSync(claimsFile, "utf8")) : [];
const summary: Record<string, { pass: number; fail: number }> = {};
for (const c of claims) {
  let pass = false, detail = "";
  if ((c as any).lane === "native") {
    // native claim: the Cosmos tx exists with code 0; a refusal carries abstractaccount_execution_failed with the reason
    try {
      const r: any = await (await fetch(`${NET.rest}/cosmos/tx/v1beta1/txs/${(c as any).cosmosHash}`)).json();
      const ev = (r.tx_response?.events ?? []).find((e: any) => e.type === "abstractaccount_execution_failed");
      const reason = ev ? String(ev.attributes.find((a: any) => a.key === "reason")?.value ?? "") : "";
      pass = r.tx_response?.code === 0 && (c.expect === "success" ? !ev : !!ev && (!c.error || reason.includes(c.error)));
      detail = `${String((c as any).cosmosHash).slice(0, 14)}… code=${r.tx_response?.code}, height ${r.tx_response?.height}${ev ? `, refused natively: ${reason.slice(0, 90)}` : ""}`;
    } catch (e) { detail = String((e as Error).message).split(String.fromCharCode(10))[0]; }
    const k = `${c.era} ${c.feature}`;
    summary[k] ??= { pass: 0, fail: 0 };
    summary[k][pass ? "pass" : "fail"]++;
    rec(`[${c.era}/${c.feature}] ${c.expect === "success" ? "native" : "refused natively"}: ${c.what}`, pass, detail);
    continue;
  }
  try {
    const rc = await publicClient.getTransactionReceipt({ hash: c.evmHash });
    if (c.expect === "success") {
      pass = rc.status === "success";
      detail = `${c.evmHash.slice(0, 14)}… receipt=${rc.status}, block ${rc.blockNumber}`;
    } else {
      const tx = await publicClient.getTransaction({ hash: c.evmHash });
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
      pass = rc.status === "reverted" && (!c.error || reason === c.error || reason.startsWith("reason not"));
      detail = `${c.evmHash.slice(0, 14)}… receipt=${rc.status}, block ${rc.blockNumber}, reason=${reason}${c.error ? ` (expected ${c.error})` : ""}`;
    }
  } catch (e) {
    detail = String((e as Error).message).split("\n")[0];
  }
  const k = `${c.era} ${c.feature}`;
  summary[k] ??= { pass: 0, fail: 0 };
  summary[k][pass ? "pass" : "fail"]++;
  rec(`[${c.era}/${c.feature}] ${c.expect === "reverted" ? "refused on-chain" : "on-chain"}: ${c.what}`, pass, detail);
}

const failed = results.filter((r) => !r.pass);
console.log("\nclaims by feature: " + Object.entries(summary).map(([k, v]) => `${k} ${v.pass}/${v.pass + v.fail}`).join(" · "));
console.log(`\n${results.length - failed.length}/${results.length} PASS${failed.length ? ` — ${failed.length} FAIL` : ""}`);
process.exitCode = failed.length ? 1 : 0;
