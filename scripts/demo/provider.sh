#!/usr/bin/env bash
# BRONT change order 9.2 demo: two-sided trust between REAL machines on the VPS (no simulation).
#   agent-1 = consumer edge node, agent-2 = COMPUTE provider edge node (both Bront Node, ML-DSA-87 keys on the VPS)
#
#   (a) agent-1 pays agent-2 into escrow, sends a payload, agent-2 returns SHA-256 and signs a delivery receipt
#       (confirmDelivery) that releases the escrow; agent-1 checks the hash itself
#   (c) agent-2 stops (systemctl stop = process killed); agent-1 pays, gets no receipt, and reclaims its money
#       after the receipt window (150 blocks)
#   (b) the operator revokes agent-2 (ML-DSA-87); agent-1's next payment to it reverts ProviderNotTrusted(3) on-chain
#   then agent-2 is re-provisioned with a NEW key (revocation is permanent) and registers again as a provider.
# (c) runs before (b) because a revoked provider can never be paid again.
#
# Every step prints its tx hash + explorer link (explore.qore.network, switch the network to Testnet).
# Usage: scripts/demo/provider.sh
set -euo pipefail
HOST="${BRONT_VPS:-hbar-vps}"
SSHO="-o ConnectTimeout=20 -o ConnectionAttempts=4"
cd "$(dirname "$0")/../.."
OUT="evidence/provider-demo.jsonl"; mkdir -p evidence

j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log($1)})"; }
vps() { ssh $SSHO "$HOST" "$@"; }
post() { vps "curl -s -m 400 -X POST -H 'content-type: application/json' ${2:+-d '$2'} http://127.0.0.1:$1"; }
rec() { echo "$1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync('$OUT',JSON.stringify({at:new Date().toISOString(),step:'$2',result:JSON.parse(s)})+'\n')})"; }
P2=$(vps "curl -s http://127.0.0.1:8812/status" | j "j.machineId")
echo "provider agent-2 = $P2"

echo "== (a) agent-1 buys a compute job from agent-2 =="
R=$(post 8811/demo/pay-now); rec "$R" a-pay-job
echo "$R" | j "'  payService (escrow): '+j.status+' '+(j.explorerUrl||'')+'\n  job: result '+(j.job&&j.job.result)+' resultOk='+(j.job&&j.job.resultOk)+' receiptOk='+(j.job&&j.job.receiptOk)+'\n  confirmDelivery (provider receipt): '+(j.job&&j.job.receiptTx)+' '+(j.job&&j.job.receiptExplorer||'')"

echo "== (c) agent-2 stops replying; agent-1 pays, no receipt, reclaims after the window =="
vps "systemctl stop bront-agent@agent-2"
R=$(post 8811/demo/pay-now); rec "$R" c-pay-provider-down
echo "$R" | j "'  payService (escrow): '+j.status+' '+(j.explorerUrl||'')+'\n  job: '+((j.job&&j.job.error)||JSON.stringify(j.job))"
WIN=$(node -e "console.log(require('./deployments/diana.json').params.receiptWindowBlocks)")
echo "  waiting $WIN blocks for the receipt window to close..."
for i in $(seq 1 60); do
  R=$(post 8811/demo/reclaim-due)
  N=$(echo "$R" | j "j.reclaimed.filter(x=>x.status==='success').length")
  [ "$N" -gt 0 ] && break; sleep 15
done
rec "$R" c-reclaim
echo "$R" | j "j.reclaimed.map(x=>'  reclaim: '+x.status+' '+(x.error||'')+' '+(x.explorerUrl||'')).join('\n')"
vps "systemctl start bront-agent@agent-2"
echo "  agent-2 restarted; waiting for its attestation (a provider must be freshly attested)..."
for i in $(seq 1 40); do
  OK=$(vps "curl -s http://127.0.0.1:8812/status" 2>/dev/null | j "(j.lastAttestation&&j.lastAttestation.ok)?'yes':''" 2>/dev/null || true)
  [ "$OK" = "yes" ] && break; sleep 10
done

echo "== (b) operator revokes agent-2; agent-1's next payment to it is refused on-chain =="
R=$(post 8791/machines/revoke "{\"machineId\":\"$P2\"}"); rec "$R" b-revoke-provider
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"
R=$(post 8811/demo/pay-now); rec "$R" b-pay-revoked-provider
echo "$R" | j "'  payService to revoked provider: '+j.status+' '+((j.error&&j.error.name)||j.error||'')+' '+JSON.stringify((j.error&&j.error.args)||[])+' '+(j.explorerUrl||'')"

echo "== re-provision agent-2 with a NEW ML-DSA-87 key (revocation is permanent) =="
vps "cd /opt/bront/apps/agent && systemctl stop bront-agent@agent-2 && mv env/agent-2.env env/agent-2.revoked-\$(date -u +%Y%m%dT%H%M%SZ).env \
  && node dist/src/agent.js init agent-2 8812 >/dev/null && printf 'AGENT_ROLE=provider\nAGENT_CATEGORY=COMPUTE\n' >> env/agent-2.env \
  && systemctl start bront-agent@agent-2"
sleep 5
echo "  new agent-2 = $(vps "curl -s http://127.0.0.1:8812/status" | j "j.machineId") (registers itself as a COMPUTE provider)"
echo "Done. Results appended to $OUT"
