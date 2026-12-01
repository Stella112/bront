#!/usr/bin/env bash
# BRONT change order 9.3 demo: recall -> sealed fix -> machines open, install, re-attest and resume BY THEMSELVES.
#
#   0. both VPS agents run vN with a bound ML-KEM-1024 key (MsgRegisterKEMKey + FleetRegistry.bindKemKey)
#   1. Bront Devices builds vN+1 and approves it 2-of-3 (release pipeline; NOT deployed to the VPS)
#   2. maker + auditor recall vN (severity 2): payments stop (ReleaseRecalled)
#   3. publish-fix: seal the vN+1 tarball with QoreSeal to the on-chain recipient list (+ auditor), maker signs,
#      upload ciphertext to the vault, publishFix 2-of-3 on FixChannel
#   4. NO HUMAN ON THE VPS: on their next cycle the agents see FixPublished, verify hash + maker signature, open with
#      their own KEM key, check the manifest against the approved release, install (symlink switch), restart,
#      re-attest on vN+1, ackFix, and resume paying
#   5. fixStats from chain (recipients, acks, recall->publish, median publish->install)
#
# Usage: scripts/demo/sealed-fix.sh <new-version> "<reason>"     e.g. scripts/demo/sealed-fix.sh 2.1.1 "BD-2026-02: ..."
set -euo pipefail
NEW="${1:?usage: sealed-fix.sh <new-version> \"<reason>\"}"
REASON="${2:-advisory: recalled by Bront Devices}"
HOST="${BRONT_VPS:-hbar-vps}"
SSHO="-o ConnectTimeout=20 -o ConnectionAttempts=4"
cd "$(dirname "$0")/../.."
OUT="evidence/sealed-fix-demo.jsonl"; mkdir -p evidence

j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log($1)})"; }
vps() { ssh $SSHO "$HOST" "$@"; }
post() { vps "curl -s -m 400 -X POST -H 'content-type: application/json' ${2:+-d '$2'} http://127.0.0.1:$1"; }
rec() { echo "$1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync('$OUT',JSON.stringify({at:new Date().toISOString(),step:'$2',result:JSON.parse(s)})+'\n')})"; }
status() { vps "curl -s http://127.0.0.1:$1/status"; }

echo "== 0. fleet: running version + KEM keys =="
for p in 8811 8812; do status $p | j "'  :$p '+j.machine+' v'+j.running.version+' kem bound='+j.kem.bound+' ('+j.kem.note+')'"; done
OLD=$(status 8811 | j "j.running.version")
for p in 8811 8812; do
  B=$(status $p | j "j.kem.bound?'yes':''")
  [ "$B" = "yes" ] || { echo "agent :$p has no bound KEM key yet; wait for its next cycle"; exit 1; }
done

echo "== 1. Bront Devices builds + approves v$NEW (not deployed) =="
node -e "const f='apps/agent/package.json';const p=require('./'+f);p.version='$NEW';require('fs').writeFileSync(f,JSON.stringify(p,null,2)+'\n')"
sed -i "s|^export const RELEASE_NOTE = .*|export const RELEASE_NOTE = \"v$NEW — sealed fix for: $REASON\";|" apps/agent/src/release.ts
node scripts/dist/maker/release.js | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const i=s.lastIndexOf('\n{');const j=JSON.parse(s.slice(i+1));console.log('  v'+j.version+' manifest '+j.manifestHash+' release #'+j.releaseId);j.txs.forEach(t=>console.log('  '+t.step+' '+(t.explorer||t.hash)))})"

echo "== 2. recall v$OLD (maker + auditor, severity 2) =="
RID=$(node scripts/dist/maker/release-id.js "$OLD")
R=$(post 8791/release/recall "{\"releaseId\":\"$RID\",\"reason\":\"$REASON\",\"severity\":2}"); rec "$R" 2-recall
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"
R=$(post 8811/demo/pay-now); rec "$R" 2-pay-after-recall
echo "$R" | j "'  agent-1 pays: '+j.status+' '+((j.error&&j.error.name)||j.error||'')+' '+(j.explorerUrl||'')"
T_RECALL=$(date -u +%s)

echo "== 3. publish the sealed fix (QoreSeal ML-KEM-1024, 2-of-3) =="
node scripts/dist/maker/publish-fix.js "$OLD" > "evidence/.publish-fix.out"
# publish-fix prints one status line per tx, then the result JSON (starts at a line beginning with "{")
jl() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s.slice(s.indexOf('\n{')+1));console.log($1)})"; }
jl "'  fixId '+j.fixId+'\n  envelope '+j.envelope.bytes+' bytes, hash '+j.envelope.hash+'\n  recipients '+j.envelope.recipients.length+' machines + auditor\n'+j.recipientDecisions.map(x=>'    '+(x.included?'IN  ':'OUT ')+x.machineId.slice(0,12)+'… '+x.reason).join('\n')+'\n'+j.txs.map(t=>'  '+t.step+' '+(t.explorer||t.hash)).join('\n')" < evidence/.publish-fix.out
rm -f evidence/.publish-fix.out

echo "== 4. waiting for the agents to install the fix by themselves (next cycle, up to ~20 min) =="
for i in $(seq 1 100); do
  A=$(status 8811 2>/dev/null | j "(j.running.version==='$NEW'&&j.lastJob&&j.lastJob.receiptOk)?'yes':''" 2>/dev/null || true)
  B=$(status 8812 2>/dev/null | j "(j.running.version==='$NEW'&&j.lastAttestation&&j.lastAttestation.ok)?'yes':''" 2>/dev/null || true)
  [ "$A" = "yes" ] && [ "$B" = "yes" ] && break; sleep 15
done
for p in 8811 8812; do
  R=$(status $p); rec "$R" "4-status-$p"
  echo "$R" | j "'  :$p '+j.machine+' now v'+j.running.version+'\n'+j.fixes.history.slice().reverse().map(h=>'    '+(h.ok?'✓ ':'✗ ')+h.step+(h.explorerUrl?' '+h.explorerUrl:'')).join('\n')+'\n    attestation '+JSON.stringify(j.lastAttestation)"
done

echo "== 5. fixStats from chain =="
curl -s -m 120 "${BRONT_PUBLIC:-https://bront.38-49-209-149.sslip.io}/api/control/maker" | j "j.fixes.map(f=>'  fix '+f.fixId.slice(0,12)+'…: '+f.stats.acks+'/'+f.stats.recipients+' acked, recall->publish '+f.stats.recallToPublishSec+'s, median publish->install '+f.stats.medianPublishToAckSec+'s').join('\n')"
echo "Done (recall at $T_RECALL). Results appended to $OUT. Commit the version bump."
