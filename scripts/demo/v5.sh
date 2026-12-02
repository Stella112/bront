#!/usr/bin/env bash
# BRONT MachineWallet v5 demo on Diana testnet, with the REAL VPS machines (agent-1 consumer, agent-2 COMPUTE provider).
#
#   (a) dispute window: agent-2 is told to answer ONE job with a deliberately wrong result (DEMO, labelled); it signs a
#       receipt for it. The receipt is held for the dispute window; agent-1 checks the SHA-256 itself, sees the
#       mismatch and disputes on its own (ML-DSA-87). The operator refunds agent-1 (ML-DSA-87).
#   (b) honest job: receipt held, then released by finalize() after the dispute window (no signature needed).
#   (c) velocity freeze: the operator sets agent-1's limit to 1 payment per hour; the payment over the limit is NOT
#       made and agent-1 is frozen (the tx succeeds so the freeze is recorded); its next payment reverts MachineFrozen.
#   (d) the operator unfreezes agent-1 and restores the default limit. The restore is relayed by a DIFFERENT account
#       (relay-self), not the BRONT relayer: the contract trusts the operator's ML-DSA-87 signature, not msg.sender.
#
# Every step prints its tx hash / explorer link (explore.qore.network, switch the network to Testnet).
# Usage: scripts/demo/v5.sh            (needs: ssh alias hbar-vps, local keys/maker/operator.seed, keys/self-relayer.mnemonic)
set -euo pipefail
HOST="${BRONT_VPS:-hbar-vps}"
SSHO="-o ConnectTimeout=20 -o ConnectionAttempts=4"
cd "$(dirname "$0")/../.."
OUT="evidence/v5-demo.jsonl"; mkdir -p evidence

j() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log($1)})"; }
vps() { ssh $SSHO "$HOST" "$@"; }
post() { vps "curl -s -m 400 -X POST -H 'content-type: application/json' ${2:+-d '$2'} http://127.0.0.1:$1"; }
rec() { echo "$1" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{require('fs').appendFileSync('$OUT',JSON.stringify({at:new Date().toISOString(),step:'$2',result:JSON.parse(s)})+'\n')})"; }
A1=$(vps "curl -s http://127.0.0.1:8811/status" | j "j.machineId")
echo "agent-1 (consumer) = $A1"

echo "== (a) a wrong receipt: agent-1 disputes it itself, the operator refunds =="
R=$(post 8812/demo/faulty-next); rec "$R" a-faulty-next
R=$(post 8811/demo/pay-now); rec "$R" a-pay-job
echo "$R" | j "'  payService (escrow): '+j.status+' '+(j.explorerUrl||'')+'\n  provider result matches our SHA-256: '+(j.job&&j.job.resultOk)+'\n  confirmDelivery (wrong receipt, held): '+(j.job&&j.job.receiptExplorer||'')+'\n  dispute by agent-1: '+(j.job&&j.job.disputed&&j.job.disputed.status)+' '+(j.job&&j.job.disputed&&j.job.disputed.explorerUrl||'')"
PID=$(echo "$R" | j "j.returnValue.paymentId")
R=$(post 8791/dispute/resolve "{\"paymentId\":\"$PID\",\"payProvider\":false}"); rec "$R" a-resolve-refund
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"

echo "== (b) an honest job: the receipt is held, then released after the dispute window =="
R=$(post 8811/demo/pay-now); rec "$R" b-pay-job
echo "$R" | j "'  payService (escrow): '+j.status+' '+(j.explorerUrl||'')+'\n  receipt (held): '+(j.job&&j.job.receiptExplorer||'')+' receiptOk='+(j.job&&j.job.receiptOk)"
WIN=$(node -e "console.log(require('./deployments/diana.json').params.disputeWindowBlocks)")
echo "  waiting $WIN blocks for the dispute window..."
for i in $(seq 1 40); do
  R=$(post 8812/demo/finalize-due)
  N=$(echo "$R" | j "j.finalized.filter(x=>x.status==='success').length")
  [ "$N" -gt 0 ] && break; sleep 15
done
rec "$R" b-finalize
echo "$R" | j "j.finalized.map(x=>'  finalize: '+x.status+' '+(x.explorerUrl||'')).join('\n')"

echo "== (c) velocity freeze =="
R=$(post 8791/velocity "{\"machineId\":\"$A1\",\"max\":1}"); rec "$R" c-set-velocity-1
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"
for i in 1 2 3; do
  R=$(post 8811/demo/pay-no-job); rec "$R" c-pay-$i
  F=$(echo "$R" | j "(j.returnValue&&j.returnValue.frozen)?'yes':''")
  echo "$R" | j "'  payment $i: '+j.status+(j.returnValue&&j.returnValue.frozen?' -> NOT made, machine FROZEN ('+j.returnValue.paymentsThisHour+' > limit '+j.returnValue.limit+')':'')+' '+(j.explorerUrl||'')"
  [ "$F" = "yes" ] && break
done
R=$(post 8811/demo/pay-no-job); rec "$R" c-pay-while-frozen
echo "$R" | j "'  payment while frozen: '+j.status+' '+((j.error&&j.error.name)||j.error||'')+' '+(j.explorerUrl||'')"

echo "== (d) operator unfreezes; the default limit is restored through relay-self (not the BRONT relayer) =="
R=$(post 8791/unfreeze "{\"machineId\":\"$A1\"}"); rec "$R" d-unfreeze
echo "$R" | j "j.steps.map(x=>'  '+x.title+': '+x.status+' '+(x.explorerUrl||'')).join('\n')"
node scripts/dist/sign-intent.js set-velocity "$A1" 0 > evidence/v5-self-relay-intent.json
R=$(node apps/relayer/dist/src/relay-self.js submit evidence/v5-self-relay-intent.json); rec "$R" d-self-relay-set-velocity
echo "$R" | j "'  relay-self (sender '+j.sender+', not the BRONT relayer) setVelocity default: '+j.status+' '+(j.explorerUrl||'')"
R=$(post 8811/demo/pay-no-job); rec "$R" d-pay-after-unfreeze
echo "$R" | j "'  payment after unfreeze: '+j.status+' '+(j.explorerUrl||'')"
echo "done; results in $OUT"
