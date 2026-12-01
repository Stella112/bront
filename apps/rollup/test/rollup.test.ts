// node:test — bront-1 records and qledger replay protection (change order 11.6). No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_INBOX_ACC, QledgerLedger, QLEDGER_MAX_POST_BYTES, encodeQledgerDeposit, encodeQledgerTx, executeQledger, qledgerKeypairFromSeed, signQledgerTx,
} from "@qorechain/rdk";
import { keyFromSeed, sign, verify, encodeCheckin, encodeRollupAccount } from "@bront/pq";
import { bytesToHex } from "viem";
import { decodeRecord, encodeBind, encodeCheckinRecord } from "../src/records.js";

const env = { chainId: "qorechain-diana", rollupId: "bront-1" };
const machine = keyFromSeed(new Uint8Array(32).fill(0x22)); // PUBLIC TEST SEED
const A = qledgerKeypairFromSeed(new Uint8Array(32).fill(0x0a));
const B = qledgerKeypairFromSeed(new Uint8Array(32).fill(0x0b));
const machineId = ("0x" + "11".repeat(32)) as `0x${string}`;

test("BIND and CHECKIN records fit one qledger-v1 post and round-trip, with a verifiable ML-DSA-87 signature", () => {
  const accountId = bytesToHex(A.accountId) as `0x${string}`;
  const bindSig = sign(machine, encodeRollupAccount({ machineId, accountId }));
  const b = encodeBind({ machineId, accountId, sig: bindSig });
  assert.ok(b.length <= Number(QLEDGER_MAX_POST_BYTES));
  const rb = decodeRecord(b)!;
  assert.equal(rb.kind, "BIND");
  assert.ok(verify(machine.publicKey, encodeRollupAccount({ machineId: rb.machineId, accountId: (rb as any).accountId }), rb.sig));
  const ck = { machineId, releaseId: 5n, manifestHash: ("0x" + "33".repeat(32)) as `0x${string}`, challengeRef: ("0x" + "44".repeat(32)) as `0x${string}`, timestamp: 1_796_000_000n };
  const c = encodeCheckinRecord({ ...ck, sig: sign(machine, encodeCheckin(ck)) });
  assert.ok(c.length <= Number(QLEDGER_MAX_POST_BYTES));
  const rc = decodeRecord(c) as any;
  assert.equal(rc.releaseId, 5n);
  assert.ok(verify(machine.publicKey, encodeCheckin({ machineId: rc.machineId, releaseId: rc.releaseId, manifestHash: rc.manifestHash, challengeRef: rc.challengeRef, timestamp: rc.timestamp }), rc.sig));
});

test("anything else posted to the inbox is not a BRONT record", () => {
  assert.equal(decodeRecord(new TextEncoder().encode('{"bront":"CHECKIN/v1"}')), undefined);
  assert.equal(decodeRecord(new Uint8Array(10)), undefined);
  const truncated = encodeBind({ machineId, accountId: bytesToHex(A.accountId) as `0x${string}`, sig: ("0x" + "ab".repeat(4627)) as `0x${string}` }).slice(0, 4000);
  assert.equal(decodeRecord(truncated), undefined);
});

test("a replayed PAY (same signed tx, same nonce) moves money once; a non-ledger record moves nothing", () => {
  const pay = encodeQledgerTx(signQledgerTx({ ...env, ...A, nonce: 0, to: B.accountId, amount: 100_000 }));
  const entries = [
    { height: 1, poster: "deposit:qor1test", payload: encodeQledgerDeposit(A.accountId, 2_000_000) },
    { height: 2, poster: "qor1test", payload: pay },
    { height: 3, poster: "qor1test", payload: pay }, // replay
    { height: 4, poster: "qor1test", payload: encodeCheckinRecord({ machineId, releaseId: 1n, manifestHash: machineId, challengeRef: machineId, timestamp: 1n, sig: ("0x" + "00".repeat(4627)) as `0x${string}` }) },
  ];
  const l = new QledgerLedger();
  executeQledger(env, l as any, entries);
  const bal = Object.fromEntries(l.accounts().map((a: any) => [bytesToHex(a.id), a.balance]));
  assert.equal(bal[bytesToHex(A.accountId)], 1_900_000n);
  assert.equal(bal[bytesToHex(B.accountId)], 100_000n);
  void EMPTY_INBOX_ACC;
});
