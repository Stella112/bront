// Native spending rules as a SECOND cap on the relayer account (description §6, Maris's decision 1 Dec 2026).
//
// Verified first (OPEN_QUESTIONS Q8): x/abstractaccount SpendingRules bound a LINKED AUTHENTICATOR key, not the
// account's own root key, and they cap OUTFLOW (native value, ERC-20 balance/allowance changes), not gas fees. So
// BRONT moves the relayer's money — funding machines with fUSD — only through a rule-bound ed25519 authenticator key
// (keys/relayer-funding.ed25519, git-ignored) with `MsgExecuteEVM`:
//   - permission "evm" only; expires after <= 1 day (chain default session TTL 86400 s) — `link` renews it
//   - allowed calls: fUSD.approve and MachineWallet.deposit only (allowed_evm_calls)
//   - allowed denom: the fUSD ERC-20 only; at most 2 fUSD per execution, 10 fUSD per UTC day (denom_limits)
// The chain itself refuses anything else (success=false in a code-0 tx, event abstractaccount_execution_failed).
// Honest limit: the relayer's ROOT key (in .env) is not bound by the rule; it is still used for window renewal,
// gas, and the EVM-lane BRONT intents. The rule bounds what the day-to-day funding key can move.
//
// API: installed @qorechain/sdk 0.14.0 dist/index.d.ts — linkAuthenticatorMsgs ~14863, signAuthenticatorLinkEd25519,
// buildPhantomExecuteEvm, fetchAuthNonce, resolveEvmAuthDigestVersion, fetchSpendingRules, fetchAuthenticators.
//
//   node scripts/dist/spending-rules.js link            -> (re)link the funding key with the rule (owner-signed, hybrid)
//   node scripts/dist/spending-rules.js status          -> rules + linked keys, read from chain
//   node scripts/dist/spending-rules.js fund <machineId> <uFUSD>   -> approve + deposit through MsgExecuteEVM
//   node scripts/dist/spending-rules.js over            -> try a 3 fUSD approve (over the 2 fUSD per-execution limit)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPrivateKey, generateKeyPairSync, sign as edSign, type KeyObject } from "node:crypto";
import {
  buildPhantomExecuteEvm, fetchAuthNonce, fetchAuthenticators, fetchSpendingRules, linkAuthenticatorMsgs,
  resolveEvmAuthDigestVersion, signAuthenticatorLinkEd25519, type AuthenticatorWallet,
} from "@qorechain/sdk";
import { encodeFunctionData, erc20Abi, parseAbi, type Hex } from "viem";
import { FUSD, NET, json, relayerAccount, repoPath, sendNative } from "./lib/chain.js";
import { loadDeployment } from "./lib/deployments.js";

const KEY_FILE = repoPath("keys/relayer-funding.ed25519");
export const RULE = { perTxFusd: 2_000_000n, dailyFusd: 10_000_000n }; // 2 fUSD / execution, 10 fUSD / day
const DEPOSIT_SELECTOR = "0x" + encodeFunctionData({ abi: parseAbi(["function deposit(bytes32,uint256)"]), functionName: "deposit", args: ["0x" + "0".repeat(64) as Hex, 0n] }).slice(2, 10);
const APPROVE_SELECTOR = "0x095ea7b3";

function fundingKey(): { priv: KeyObject; seed: Uint8Array; pub: Uint8Array } {
  if (!existsSync(KEY_FILE)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(KEY_FILE, privateKey.export({ format: "pem", type: "pkcs8" }) as string, { mode: 0o600 });
  }
  const priv = createPrivateKey(readFileSync(KEY_FILE, "utf8"));
  const jwk = priv.export({ format: "jwk" }) as { d: string; x: string };
  return { priv, seed: Buffer.from(jwk.d, "base64url"), pub: Buffer.from(jwk.x, "base64url") };
}

function wallet(): AuthenticatorWallet {
  const k = fundingKey();
  return { publicKey: k.pub, signMessage: async (m: Uint8Array) => new Uint8Array(edSign(null, m, k.priv)) };
}

/** Did the delivered tx's authenticator execution succeed? (code-0 tx + abstractaccount_execution_failed event = refused) */
async function executionOutcome(cosmosHash: string) {
  for (let i = 0; i < 10; i++) {
    const r = await fetch(`${NET.rest}/cosmos/tx/v1beta1/txs/${cosmosHash}`);
    if (r.ok) {
      const j: any = await r.json();
      const ev = (j.tx_response?.events ?? []).find((e: any) => e.type === "abstractaccount_execution_failed");
      if (!ev) return { success: true };
      const attr = Object.fromEntries(ev.attributes.map((a: any) => [a.key, a.value]));
      return { success: false, reason: attr.reason ?? "refused", lane: attr.lane, nonce: attr.nonce };
    }
    await new Promise((res) => setTimeout(res, 2500));
  }
  return { success: false, reason: "tx not found" };
}

export async function executeAsFundingKey(to: string, data: Hex, gasLimit = 300_000) {
  const relayer = await relayerAccount();
  const w = wallet();
  const { nonce } = await fetchAuthNonce({ rest: NET.rest, address: relayer.cosmos, pubkey: fundingKey().pub });
  const digestVersion = await resolveEvmAuthDigestVersion({ rest: NET.rest });
  const msg = await buildPhantomExecuteEvm({
    wallet: w, relayer: relayer.cosmos, chainId: NET.chainId, account: relayer.cosmos,
    to, value: "0", data: Buffer.from(data.slice(2), "hex"), gasLimit, nonce, digestVersion,
  });
  const res = await sendNative(relayer, [msg], gasLimit + 400_000, 120_000);
  if (res.code !== 0) return { cosmosHash: res.transactionHash, explorerUrl: `${NET.explorer}/tx/${res.transactionHash}`, code: res.code, success: false, reason: res.rawLog };
  return { cosmosHash: res.transactionHash, explorerUrl: `${NET.explorer}/tx/${res.transactionHash}`, ...(await executionOutcome(res.transactionHash)) };
}

const [cmd, ...a] = process.argv.slice(2);
if (/[\\/]spending-rules\.js$/.test(process.argv[1] ?? "")) {
  const d = loadDeployment();
  const relayer = await relayerAccount();
  const wallet_ = d.contracts.MachineWallet.toLowerCase();
  if (cmd === "link") {
    const k = fundingKey();
    const proof = signAuthenticatorLinkEd25519({ chainId: NET.chainId, account: relayer.cosmos, privateKey: k.seed });
    const fusdDenom = `erc20/${FUSD.toLowerCase()}`;
    const msgs = linkAuthenticatorMsgs({
      owner: relayer.cosmos, chainId: NET.chainId, scheme: "ed25519", pubkey: proof.pubkey, possessionProof: proof.possessionProof,
      permissions: ["evm"], expiryUnix: Math.floor(Date.now() / 1000) + 86_000, label: "bront-machine-funding",
      spendingRule: {
        id: "bront-funding", enabled: true,
        dailyLimit: 1n, perTxLimit: 1n, // every other denom: effectively nothing (1 base unit)
        allowedDenoms: [fusdDenom],
        denomLimits: [{ denom: fusdDenom, perTxLimit: RULE.perTxFusd.toString(), dailyLimit: RULE.dailyFusd.toString() }],
        allowedEvmCalls: [`${FUSD.toLowerCase()}/${APPROVE_SELECTOR}`, `${wallet_}/${DEPOSIT_SELECTOR}`],
      },
    });
    const res = await sendNative(relayer, msgs, 600_000, 120_000);
    console.log(json({ linked: res.code === 0, code: res.code, cosmosHash: res.transactionHash, rawLog: res.code ? res.rawLog : undefined, explorerUrl: `${NET.explorer}/tx/${res.transactionHash}` }));
  } else if (cmd === "renew") {
    // re-link (same key, same rule) when the link expires within 6 h — run by the 5-hourly renewal timer
    const keys = await fetchAuthenticators({ rest: NET.rest, address: relayer.cosmos });
    const pub = Buffer.from(fundingKey().pub).toString("hex");
    const k = keys.find((x) => x.pubkeyHex.toLowerCase() === pub && !x.revoked);
    const left = k ? Number(k.expiryUnix) - Math.floor(Date.now() / 1000) : -1;
    if (left > 6 * 3600) { console.log(json({ renewed: false, secondsLeft: left })); process.exit(0); }
    process.argv[2] = "link";
    const fusdDenom = `erc20/${FUSD.toLowerCase()}`;
    const proof = signAuthenticatorLinkEd25519({ chainId: NET.chainId, account: relayer.cosmos, privateKey: fundingKey().seed });
    const msgs = linkAuthenticatorMsgs({
      owner: relayer.cosmos, chainId: NET.chainId, scheme: "ed25519", pubkey: proof.pubkey, possessionProof: proof.possessionProof,
      permissions: ["evm"], expiryUnix: Math.floor(Date.now() / 1000) + 86_000, label: "bront-machine-funding",
      spendingRule: {
        id: "bront-funding", enabled: true, dailyLimit: 1n, perTxLimit: 1n, allowedDenoms: [fusdDenom],
        denomLimits: [{ denom: fusdDenom, perTxLimit: RULE.perTxFusd.toString(), dailyLimit: RULE.dailyFusd.toString() }],
        allowedEvmCalls: [`${FUSD.toLowerCase()}/${APPROVE_SELECTOR}`, `${wallet_}/${DEPOSIT_SELECTOR}`],
      },
    });
    const res = await sendNative(relayer, msgs, 600_000, 120_000);
    console.log(json({ renewed: res.code === 0, cosmosHash: res.transactionHash }));
  } else if (cmd === "status") {
    console.log(json({ account: relayer.cosmos, rules: await fetchSpendingRules({ rest: NET.rest, address: relayer.cosmos }), keys: await fetchAuthenticators({ rest: NET.rest, address: relayer.cosmos }) }));
  } else if (cmd === "fund") {
    const [machineId, amountStr] = a;
    const amount = BigInt(amountStr);
    const approve = await executeAsFundingKey(FUSD, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.contracts.MachineWallet, amount] }));
    const deposit = approve.success
      ? await executeAsFundingKey(d.contracts.MachineWallet, encodeFunctionData({ abi: parseAbi(["function deposit(bytes32,uint256)"]), functionName: "deposit", args: [machineId as Hex, amount] }))
      : null;
    console.log(json({ approve, deposit }));
  } else if (cmd === "over") {
    // 3 fUSD in ONE execution: over the 2 fUSD per-execution limit -> the chain refuses it natively
    const r = await executeAsFundingKey(FUSD, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [d.contracts.MachineWallet, 3_000_000n] }));
    // and a call outside the allowlist (the deliberately weak wallet) -> refused too
    const w = d.contracts.ClassicalMachineWallet
      ? await executeAsFundingKey(d.contracts.ClassicalMachineWallet, encodeFunctionData({ abi: parseAbi(["function withdraw(address,uint256)"]), functionName: "withdraw", args: [relayer.evm as Hex, 1n] }))
      : null;
    console.log(json({ overPerExecutionLimit: r, callOutsideAllowlist: w }));
  } else {
    console.log("usage: link | status | fund <machineId> <uFUSD> | over");
  }
}
