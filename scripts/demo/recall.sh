#!/usr/bin/env bash
# BRONT change order 9.1 demo (merged with 8.4): fleet recall stops payments at once; a newer approved release
# restores them with no human on the VPS beyond shipping the approved build.
#
#   1. both VPS agents run vN and work normally (agent-1 buys compute jobs from agent-2)
#   2. maker + auditor recall vN (2-of-3 ML-DSA-87, severity 2 = stop payments)
#   3. agent-1's next payment reverts ReleaseRecalled although its attestation is fresh;
#      agent-2 (provider) can no longer attest vN: ReleaseRecalled
#   4. Bront Devices releases vN+1 through the release pipeline (approved 2-of-3 BEFORE deploy)
#   5. vN+1 is deployed; the agents re-attest on vN+1 and payments resume by themselves
#
# Usage: scripts/demo/recall.sh <new-version> "<reason>"     e.g. scripts/demo/recall.sh 2.0.1 "BD-2026-01: unbounded job payload"
set -euo pipefail
NEW="${1:?usage: recall.sh <new-version> \"<reason>\"}"
REASON="${2:-advisory: recalled by Bront Devices}"
HOST="${BRONT_VPS:-hbar-vps}"
SSHO="-o ConnectTimeout=20 -o ConnectionAttempts=4"
cd "$(dirname "$0")/../.."
OUT="evidence/recall-demo.jsonl"; mkdir -p evidence

j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log($1)})"; }
vps() { ssh $SSHO "$HOST" "$@"; }
post() { vps "curl -s -m 400 -X POST -H 'content-type: application/json' ${2:+-d '$2'} http://127.0.0.1:$1"; }
rec() { echo "$1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync('$OUT',JSON.stringify({at:new Date().toISOString(),step:'$2',result:JSON.parse(s)})+'\n')})"; }
status() { vps "curl -s http://127.0.0.1:$1/status"; }

echo "== 1. fleet on the current release =="
for p in 8811 8812; do status $p | j "'  :$p '+j.machine+' ('+j.role+') v'+j.running.version+' approved='+j.running.approvedOnChain+' lastAttestation ok='+(j.lastAttestation&&j.lastAttestation.ok)"; done
OLD=$(status 8811 | j "j.running.version")
RID=$(node scripts/dist/maker/release-id.js "$OLD")
echo "  release id of v$OLD = #$RID"
R=$(post 8811/demo/pay-now); rec "$R" 1-pay-before-recall
echo "$R" | j "'  agent-1 pays (before recall): '+j.status+' '+(j.explorerUrl||'')+' job receiptOk='+(j.job&&j.job.receiptOk)"

echo "== 2. recall v$OLD (maker + auditor, severity 2) =="
R=$(post 8791/release/recall "{\"releaseId\":\"$RID\",\"reason\":\"$REASON\",\"severity\":2}"); rec "$R" 2-recall
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"

echo "== 3. payments stop at once =="
R=$(post 8811/demo/pay-now); rec "$R" 3-pay-after-recall
echo "$R" | j "'  agent-1 pays (fresh attestation, recalled release): '+j.status+' '+((j.error&&j.error.name)||j.error||'')+' '+(j.explorerUrl||'')"
R=$(post 8812/demo/attest-now); rec "$R" 3-provider-attest-after-recall
echo "$R" | j "'  agent-2 attests v$OLD: '+JSON.stringify(j.lastAttestation)"

echo "== 4. Bront Devices releases v$NEW (approved before deploy) =="
node -e "const f='apps/agent/package.json';const p=require('./'+f);p.version='$NEW';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
sed -i "s|^export const RELEASE_NOTE = .*|export const RELEASE_NOTE = \"v$NEW — fixes recall: $REASON\";|" apps/agent/src/release.ts
node scripts/dist/maker/release.js | tail -n 25

echo "== 5. ship v$NEW; agents re-attest and resume by themselves =="
bash scripts/vps/deploy.sh --web >/dev/null
for i in $(seq 1 60); do
  OK=$(status 8811 | j "(j.running.version==='$NEW'&&j.lastJob&&j.lastJob.receiptOk&&j.lastAttestation&&j.lastAttestation.ok)?'yes':''" 2>/dev/null || true)
  [ "$OK" = "yes" ] && break; sleep 15
done
R=$(status 8811); rec "$R" 5-agent-1-status-after-fix
echo "$R" | j "'  agent-1 v'+j.running.version+' attestation '+JSON.stringify(j.lastAttestation)+'\n  payment '+JSON.stringify(j.lastPayment)+'\n  job receiptOk='+(j.lastJob&&j.lastJob.receiptOk)"
R=$(status 8812); rec "$R" 5-agent-2-status-after-fix
echo "$R" | j "'  agent-2 v'+j.running.version+' attestation '+JSON.stringify(j.lastAttestation)"
echo "Done. Results appended to $OUT. Commit the version bump."
