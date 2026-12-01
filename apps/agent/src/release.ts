// Release note compiled INTO the agent build. Changing it (with the version in package.json) produces a
// different dist/ — and therefore a different manifestHash the chain must approve (2-of-3) before this
// machine may attest or pay again. scripts/demo/unapproved-update.sh edits this file for the killer demo.
export const RELEASE_NOTE = "v2.1.0 — fixes recall: BD-2026-01: v2.0.0 has no sealed-fix channel; machines cannot receive confidential patches";
