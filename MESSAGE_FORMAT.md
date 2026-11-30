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

| Action | Signed by | Contract | Type string | TYPEHASH |
|---|---|---|---|---|
| RegisterRoleKey (proof of possession) | the role key | ReleaseRegistry | `RegisterRoleKey(uint8 role,bytes32 keyHash)` | `0x5d0272151eff841310f3b1cd110b554738668a66ca506a65b99d733f634080c8` |
| ApproveRelease | maker / auditor / operator | ReleaseRegistry | `ApproveRelease(uint256 releaseId,bytes32 deviceClass,uint32 version,bytes32 manifestHash,uint8 role,uint256 nonce,uint256 deadline)` | `0xb4ec07d560433bb045acdddd8a93632a019a19309fe71f6028d838d4ebb0bb03` |
| RevokeRelease | maker / auditor / operator (2-of-3) | ReleaseRegistry | `RevokeRelease(uint256 releaseId,uint8 role,uint256 nonce,uint256 deadline)` | `0xe79e443cb9e5badfcd2495b9205af6bab9ce6212fc26d813a6c1a7c4d602d788` |
| RegisterMachine (maker credential) | maker | FleetRegistry | `RegisterMachine(bytes32 machineId,bytes32 deviceClass,bytes32 machineKeyHash,uint256 nonce,uint256 deadline)` | `0xeb079eb9cffea568e22048e79b4f497dde1448a2978849ed18a0510d92fcb402` |
| MachinePoP (proof of possession) | the machine key | FleetRegistry | `MachinePoP(bytes32 machineId,bytes32 machineKeyHash)` | `0xde1e29b63e37b21bd0a7563e9ee0c58458ce31d08cece4cc9854d88f3ed0bc64` |
| RevokeMachine | operator | FleetRegistry | `RevokeMachine(bytes32 machineId,uint256 nonce,uint256 deadline)` | `0xcc222847d287fddff9d04262579569eca9659cdff9c5f4e8af49383a616a7322` |
| Attest | the machine | Attestation | `Attest(bytes32 machineId,uint32 version,bytes32 manifestHash,bytes32 challenge)` | `0x5bc4b3b316e34b6170544d733ac0d7c47e60d99c524ebf34735d340495d3eaa4` |
| SetPolicy | operator | MachineWallet | `SetPolicy(bytes32 machineId,uint256 dailyCap,address[] payees,uint256 nonce,uint256 deadline)` | `0x274b2a83d638c9792d99b2b85b6b9680047d6418bf466e7a35b244a0059f3e9b` |
| PayService | the machine | MachineWallet | `PayService(bytes32 machineId,uint32 version,bytes32 manifestHash,address payee,uint256 amount,uint256 nonce,uint256 deadline)` | `0x9c993233b1b9d380acbb1e0c990d577af0411dc0b84631793d1b5fbef937f631` |

Notes:
- `Attest` has no nonce or deadline. The `challenge` plays that role: it is issued on-chain, single-use, and expires after `challengeBlocks` blocks.
- `version` is `uint32`, computed as major·10⁶ + minor·10³ + patch (v1.0.0 = 1000000).
- `manifestHash` is the keccak256 of the software the machine runs. For the VPS agents it is computed over their own `dist/` files; for the phone it is the deployed web build id.
- `machineId` is the keccak256 of the machine's 2,592-byte ML-DSA-87 public key.

## Example (PayService, from `test-vectors/actions.json`)

`chainId 9800`, `verifyingContract 0x00000000000000000000000000000000b4040004`, `machineId keccak256("robot-1")`, `version 1003000`, `manifestHash keccak256("dist bundle of bront-agent v1.3.0")`, `payee 0x…c4a6`, `amount 30000000`, `nonce 10`, `deadline 1800003600`. That encodes to 416 bytes (13 words), and the ML-DSA-87 signature over them is 4,627 bytes. See the vector file for the exact hex. `forge test --match-contract EncodingParity` re-encodes it in Solidity and compares byte for byte.
