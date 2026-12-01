// Release note compiled INTO the agent build. Changing it (with the version in package.json) produces a
// different dist/ — and therefore a different manifestHash the chain must approve (2-of-3) before this
// machine may attest or pay again. scripts/demo/unapproved-update.sh edits this file for the killer demo.
export const RELEASE_NOTE = "v2.3.0 — bront-1 machine payments rollup: own qledger account bound with ML-DSA-87, signed check-ins and rollup payments";
