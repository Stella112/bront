# BRONT signed message format

Every sensitive BRONT action carries an **ML-DSA-87** (FIPS 204) signature over a domain-separated byte string. The contract rebuilds the same bytes, checks `keccak256(pubkey)` against the stored key hash, checks the deadline and the single-use nonce, then calls the `pqcVerify(pubkey, signature, message)` precompile at `0x0000000000000000000000000000000000000A01`. If the precompile reverts or returns empty data, the call fails (fail closed).

## Layout

```
message = abi.encode(
    string  "BRONT",            // domain tag
    uint256 chainId,            // 9800 on Diana (block.chainid)
    address verifyingContract,  // the contract that checks it (address(this))
    bytes32 TYPEHASH,           // keccak256 of the action's type string (below)
    ...params,                  // action fields, in order
    [uint256 nonce, uint256 deadline]   // when listed in the type string
)
```

This is standard Solidity ABI encoding (head/tail, 32-byte words). The string `"BRONT"` is a dynamic value, so word 0 is its offset and its length and data follow in the tail. The TypeScript encoder in [`packages/pq/src/encode.ts`](packages/pq/src/encode.ts) (viem `encodeAbiParameters`) produces identical bytes. That's proven for every action in [`contracts/test/EncodingParity.t.sol`](contracts/test/EncodingParity.t.sol), against real ML-DSA-87 signatures in [`test-vectors/actions.json`](test-vectors/actions.json).

Rules:
- **Nonces** are single-use per signer key hash: `nonceUsed[keccak256(pubkey)][nonce]`.
- **Deadlines** are block timestamps.
- Both are checked **before** `pqcVerify` (cheap checks first).
- Proof-of-possession messages (`RegisterRoleKey`, `MachinePoP`) carry no nonce or deadline. They are one-time and bind the key hash itself.

## Actions

Contracts v3 (current). Typehashes are computed from the type strings in `packages/pq/src/encode.ts`; `contracts/test/Typehash.t.sol` asserts they equal the contracts' constants.

| Action | Signed by | Contract | Type string | TYPEHASH |
|---|---|---|---|---|
| RegisterRoleKey | the role key (proof of possession) | ReleaseRegistry | `RegisterRoleKey(uint8 role,bytes32 keyHash)` | `0x5d0272151eff841310f3b1cd110b554738668a66ca506a65b99d733f634080c8` |
| ApproveRelease | maker / auditor / operator (2-of-3) | ReleaseRegistry | `ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)` | `0xb4ec07d560433bb045acdddd8a93632a019a19309fe71f6028d838d4ebb0bb03` |
| RevokeRelease | maker / auditor / operator (2-of-3) | ReleaseRegistry | `RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)` | `0xe79e443cb9e5badfcd2495b9205af6bab9ce6212fc26d813a6c1a7c4d602d788` |
| RegisterMachine | maker (credential incl. kind + category) | FleetRegistry | `RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint8 kind,bytes32 serviceCategory,uint256 nonce,uint256 deadline)` | `0xac8862c53e93966f968eb651c13c56e280d8e129724c17e247b57ca26efbbc3a` |
| MachinePoP | the machine key (proof of possession) | FleetRegistry | `MachinePoP(bytes32 machineId,bytes32 machineKeyHash)` | `0xde1e29b63e37b21bd0a7563e9ee0c58458ce31d08cece4cc9854d88f3ed0bc64` |
| RevokeMachine | operator | FleetRegistry | `RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)` | `0xcc222847d287fddff9d04262579569eca9659cdff9c5f4e8af49383a616a7322` |
| Attest | the machine | Attestation | `Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)` | `0x5bc4b3b316e34b6170544d733ac0d7c47e60d99c524ebf34735d340495d3eaa4` |
| SetPolicy | operator | MachineWallet | `SetPolicy(bytes32 machineId,uint256 dailyCap,bytes32[] categories,uint256 nonce,uint256 deadline)` | `0xfea2fa4015543ed7e8f8e3e3b86e8b6cc952c8f0a1a29c8fb757a683c92b1f8b` |
| PayService | the paying machine | MachineWallet | `PayService(bytes32 machineId,bytes32 providerId,bytes32 category,uint32 version,bytes32 manifestHash,uint256 amount,uint256 nonce,uint256 deadline)` | `0x759cb65f6701b2c8cb1bd567084d227b1de12a29dab63b3985da4efe4e81e1d5` |
| RecallRelease | 2 distinct roles, same reason + severity | ReleaseRegistry | `RecallRelease(uint256 releaseId,bytes32 reasonHash,uint8 severity,uint8 role,uint256 nonce,uint256 deadline)` | `0x940fecff3cd43b3ad27f1a8f561ad5a56690157482261ba8700d22e4f054b0ed` |
| BindKemKey | the machine | FleetRegistry | `BindKemKey(bytes32 machineId,bytes32 kemKeyHash,uint256 nonce,uint256 deadline)` | `0x19ceeefcacdcca7147eb968f62e4e9bc1c9f5accdf390134e373d04308aecfe9` |
| ConfirmDelivery | the provider machine (receipt) | MachineWallet | `ConfirmDelivery(bytes32 paymentId,uint256 units,bytes32 resultHash,uint256 nonce,uint256 deadline)` | `0x0bd5ef7f48d60ec2f008023cace3e7ea35edd554062d2f5718ad86ca8fd2e515` |
| Reclaim | the paying machine | MachineWallet | `Reclaim(bytes32 paymentId,uint256 nonce,uint256 deadline)` | `0x6f9789bbcc36b40407bd187194cbffd912eb8849fbaba2bdbaeaa648b7223686` |
| Withdraw | the machine | MachineWallet | `Withdraw(bytes32 machineId,address to,uint256 amount,uint256 nonce,uint256 deadline)` | `0x7fa4dec3b9b232eb49cf9c1d60f21244a96dada03e4a1eca0b50f5f30f4189d9` |
| PublishFix | maker / auditor / operator (2-of-3) | FixChannel | `PublishFix(uint256 recalledReleaseId,uint256 fixedReleaseId,bytes32 envelopeHash,bytes32 recipientsHash,uint32 recipientCount,string vaultUri,uint8 role,uint256 nonce,uint256 deadline)` | `0x17cf64f2605a559700cafaeb602c0a1b958bab58077506b2d246494b990d091a` |
| AckFix | the machine | FixChannel | `AckFix(bytes32 machineId,bytes32 fixId,bytes32 installedManifestHash,uint256 nonce,uint256 deadline)` | `0x9925b6be0a5d4bd4d487a10a0e85a66d5197c98cf32c4f6f30a98cea755a027e` |
| FixEnvelope | maker — OFF-CHAIN, checked by machines before opening a sealed fix | FixChannel (domain only) | `FixEnvelope(bytes32 envelopeHash,uint256 fixedReleaseId,bytes32 fixedManifestHash)` | `0xd6e38ed415ce866a23be42797182ec8359b8619b71d42641bf278dc7d467e564` |

Notes:
- `Attest` has no nonce or deadline. The `challenge` plays that role: it is issued on-chain, single-use, and expires after `challengeBlocks` blocks.
- `version` is `uint32`, computed as major·10⁶ + minor·10³ + patch (v1.0.0 = 1000000).
- `manifestHash` is the keccak256 of the software the machine runs. For the VPS agents it is computed over their own `dist/` files; for the phone it is the deployed web build id.
- `machineId` is the keccak256 of the machine's 2,592-byte ML-DSA-87 public key.
- `kind` is 0 (consumer) or 1 (provider); `serviceCategory`/`category` is keccak256 of the upper-case name, e.g. keccak256("COMPUTE").
- `paymentId` = keccak256(abi.encode(machineId, providerId, nonce)) of the PayService; `fixId` = keccak256(abi.encode(recalledReleaseId, fixedReleaseId, envelopeHash)).
- `kemKeyHash` is keccak256 of the 1,568-byte ML-KEM-1024 public key; `envelopeHash` is keccak256 of the QoreSeal envelope bytes (sealed with chainId `qorechain-diana`, purpose `bront-fix-v1`, mode `mlkem`).
- `Withdraw` and other new actions follow the same rules; `FixEnvelope` is never sent to a contract — machines verify it locally before opening a sealed fix.

## Example (PayService v3, from `test-vectors/actions.json`)

`chainId 9800`, `verifyingContract 0x00000000000000000000000000000000b4040004`, `machineId keccak256("robot-1")`, `providerId keccak256("provider-1")`, `category keccak256("COMPUTE")`, `version 1003000`, `manifestHash keccak256("dist bundle of bront-agent v1.3.0")`, `amount 30000000`, `nonce 10`, `deadline 1800003600`. That encodes to 448 bytes (14 words), and the ML-DSA-87 signature over them is 4,627 bytes. All 16 actions are in the vector file; `forge test --match-contract EncodingParity` re-encodes each in Solidity and compares byte for byte.
