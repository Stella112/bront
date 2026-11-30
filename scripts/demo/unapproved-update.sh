#!/usr/bin/env bash
# BRONT killer demo (change order §8.4): ship an UNAPPROVED agent build to the VPS, watch the chain refuse
# it, approve it 2-of-3 with ML-DSA-87, watch the agents resume by themselves.
#
#   1. bump apps/agent to NEW_VERSION + edit its release note (a real code change -> new dist -> new manifestHash)
#   2. deploy to the VPS (agents rebuild + restart with the new build)
#   3. the agents' next attestation reverts FirmwareNotApproved; their payment reverts FirmwareMismatch
#   4. maker + auditor approve NEW_VERSION for exactly that manifest (2-of-3, via the control service)
#   5. wait for the agents' next cycle: attestation + payment succeed again (no restart, no manual step)
#
# Usage: scripts/demo/unapproved-update.sh <new-version>     e.g. scripts/demo/unapproved-update.sh 1.1.0
set -euo pipefail
NEW="${1:?usage: unapproved-update.sh <new-version, e.g. 1.1.0>}"
HOST="${BRONT_VPS:-hbar-vps}"
cd "$(dirname "$0")/../.."

j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log($1)})"; }
status() { ssh -o ConnectTimeout=20 -o ConnectionAttempts=4 "$HOST" "curl -s http://127.0.0.1:$1/status"; }

echo "== 1. build agent v$NEW (unapproved) =="
node -e "const f='apps/agent/package.json';const p=require('./'+f);p.version='$NEW';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
sed -i "s|^export const RELEASE_NOTE = .*|export const RELEASE_NOTE = \"v$NEW — shipped WITHOUT approval (killer demo)\";|" apps/agent/src/release.ts

echo "== 2. deploy to $HOST (agents restart on the new build) =="
bash scripts/vps/deploy.sh --web >/dev/null
for p in 8811 8812; do status $p | j "'agent :$p running v'+j.running.version+' manifest '+j.running.manifestHash+' approvedOnChain='+j.running.approvedOnChain"; done

echo "== 3. waiting for the chain to refuse the unapproved build =="
for i in $(seq 1 40); do
  S=$(status 8811); A=$(echo "$S" | j "(j.lastAttestation&&j.lastAttestation.error)||''"); P=$(echo "$S" | j "(j.lastPayment&&j.lastPayment.error)||''")
  [ -n "$A" ] && [ -n "$P" ] && break; sleep 6
done
for p in 8811 8812; do status $p | j "'agent :$p attestation: '+JSON.stringify(j.lastAttestation)+'\n          payment:     '+JSON.stringify(j.lastPayment)"; done
MANIFEST=$(status 8811 | j "j.running.manifestHash")

echo "== 4. maker + auditor approve v$NEW for manifest $MANIFEST (2-of-3, ML-DSA-87) =="
ssh -o ConnectTimeout=20 -o ConnectionAttempts=4 "$HOST" "curl -s -m 400 -X POST -H 'content-type: application/json' -d '{\"deviceClass\":\"bront-edge-node\",\"version\":\"$NEW\",\"manifestHash\":\"$MANIFEST\"}' http://127.0.0.1:8791/release/approve" \
  | j "j.steps.map(x=>(x.ok?'  ✓ ':'  ✗ ')+x.title+' | '+x.status+' | '+(x.explorerUrl||'')).join('\n')"

echo "== 5. waiting for the agents to resume by themselves (next 15-min cycle) =="
for i in $(seq 1 100); do
  OK=$(status 8811 | j "(j.lastPayment&&j.lastPayment.ok&&j.lastAttestation&&j.lastAttestation.ok)?'yes':''")
  [ "$OK" = "yes" ] && break; sleep 15
done
for p in 8811 8812; do status $p | j "'agent :$p v'+j.running.version+' approved='+j.running.approvedOnChain+'\n  attestation: '+JSON.stringify(j.lastAttestation)+'\n  payment:     '+JSON.stringify(j.lastPayment)"; done
echo "Done. Commit the version bump: git commit -am \"agent v$NEW (approved 2-of-3 after the unapproved-update demo)\""
