#!/usr/bin/env bash
# Deploy BRONT to the VPS (default ssh alias: hbar-vps = 38.49.209.149) under /opt/bront.
#   - ships the repo (no node_modules/.git/secrets) with tar over ssh (rsync is not available in Git Bash)
#   - copies secrets ONLY if missing on the VPS (.env relayer mnemonic, keys/demo-keys.json), mode 600 — never printed
#   - pnpm install --frozen-lockfile, builds, creates the 2 agent identities (ML-DSA-87 seeds generated ON the VPS)
#   - installs systemd units (Restart=always) + the 5-hourly window-renewal timer
#   - appends ONE Caddy site block (backup + `caddy validate` first; rollback on failure). Never touches ufw or other sites.
# Usage: scripts/vps/deploy.sh [--web] [--no-agent-restart]
#   --web               also build + run the Next.js dashboard
#   --no-agent-restart  do not rebuild/restart the machine agents (keeps their running build + uptime)
set -euo pipefail
HOST="${BRONT_VPS:-hbar-vps}"
# the VPS sometimes times out new SSH connections: retry each connection
SSHO="-o ConnectTimeout=20 -o ConnectionAttempts=4 -o ServerAliveInterval=15"
DEST=/opt/bront
WEB=0; AGENTS=1
for a in "$@"; do case "$a" in --web) WEB=1;; --no-agent-restart) AGENTS=0;; esac; done
cd "$(dirname "$0")/../.."

echo "==> shipping code to $HOST:$DEST"
# a sealed-fix install (change order 9.3) leaves apps/agent/dist as a symlink into apps/agent/releases/<v>/;
# a normal deploy replaces it with a real directory so the build never writes into an installed release
[ $AGENTS = 1 ] && ssh $SSHO "$HOST" "[ -L $DEST/apps/agent/dist ] && rm $DEST/apps/agent/dist || true"
tar -czf - \
  --exclude=node_modules --exclude=.git --exclude=.env --exclude=keys --exclude='*/data' \
  --exclude=apps/agent/env --exclude=apps/control/control.env --exclude=apps/web/.next \
  --exclude=contracts/lib --exclude=contracts/cache --exclude=contracts/broadcast --exclude='*.tsbuildinfo' \
  --exclude=apps/sim/data --exclude=spikes/node_modules \
  $( [ $AGENTS = 0 ] && echo '--exclude=apps/agent' ) \
  . | ssh $SSHO "$HOST" "mkdir -p $DEST && tar -xzf - -C $DEST"

echo "==> secrets (copied only if missing; never printed)"
ssh $SSHO "$HOST" "test -f $DEST/.env" || { scp $SSHO -q .env "$HOST:$DEST/.env"; ssh $SSHO "$HOST" "chmod 600 $DEST/.env"; echo "   .env copied"; }
ssh $SSHO "$HOST" "test -f $DEST/keys/demo-keys.json" || { ssh $SSHO "$HOST" "mkdir -p $DEST/keys && chmod 700 $DEST/keys"; scp $SSHO -q keys/demo-keys.json "$HOST:$DEST/keys/demo-keys.json"; ssh $SSHO "$HOST" "chmod 600 $DEST/keys/demo-keys.json"; echo "   demo role keys copied"; }
# Bront Devices role keys (change order 10.2): one file per role, each copied only if missing
for r in maker auditor operator; do
  [ -f "keys/maker/$r.seed" ] || continue
  ssh $SSHO "$HOST" "test -f $DEST/keys/maker/$r.seed" || { ssh $SSHO "$HOST" "mkdir -p $DEST/keys/maker && chmod 700 $DEST/keys/maker"; scp $SSHO -q "keys/maker/$r.seed" "$HOST:$DEST/keys/maker/$r.seed"; ssh $SSHO "$HOST" "chmod 600 $DEST/keys/maker/$r.seed"; echo "   Bront Devices $r key copied"; }
done
[ -f keys/relayer-funding.ed25519 ] && { ssh $SSHO "$HOST" "test -f $DEST/keys/relayer-funding.ed25519" || { scp $SSHO -q keys/relayer-funding.ed25519 "$HOST:$DEST/keys/relayer-funding.ed25519"; ssh $SSHO "$HOST" "chmod 600 $DEST/keys/relayer-funding.ed25519"; echo "   rule-bound funding key copied"; }; }
# bront-1 rollup (change order 11): operator + watchtower demo accounts, and the spike R3 state (batch 0's ledger)
for f in keys/rollup/operator.json keys/rollup/watchtower.json keys/rollup/watchtower-verdict.seed apps/rollup/data/bront1-state.json; do
  [ -f "$f" ] || continue
  ssh $SSHO "$HOST" "test -f $DEST/$f" || { ssh $SSHO "$HOST" "mkdir -p $DEST/$(dirname $f) && chmod 700 $DEST/$(dirname $f)"; scp $SSHO -q "$f" "$HOST:$DEST/$f"; ssh $SSHO "$HOST" "chmod 600 $DEST/$f"; echo "   $f copied"; }
done
ssh $SSHO "$HOST" "test -f $DEST/apps/control/control.env" || ssh $SSHO "$HOST" "umask 077; echo CONTROL_ADMIN_TOKEN=\$(openssl rand -hex 24) > $DEST/apps/control/control.env; echo '   control admin token generated (read it on the VPS: $DEST/apps/control/control.env)'"

echo "==> install + build on the VPS"
ssh $SSHO "$HOST" "rm -rf $DEST/apps/sim"   # removed from the repo (change order 8.1); tar never deletes stale dirs
ssh $SSHO "$HOST" "cd $DEST && pnpm install --frozen-lockfile --reporter=silent \
  && pnpm -C packages/pq build && pnpm -C packages/verify build && pnpm -C scripts build && pnpm -C apps/relayer build \
  && pnpm -C apps/control build && pnpm -C apps/rollup build $( [ $AGENTS = 1 ] && echo '&& pnpm -C apps/agent build' ) $( [ $WEB = 1 ] && echo '&& NEXT_PUBLIC_CONTROL_URL=/api/control NEXT_PUBLIC_RELAYER_URL=/api/relayer pnpm -C apps/web build' )"

echo "==> agent identities (ML-DSA-87 keys generated on the VPS; only public data printed)"
ssh $SSHO "$HOST" "cd $DEST && node apps/agent/dist/src/agent.js init agent-1 8811 && node apps/agent/dist/src/agent.js init agent-2 8812"
# roles (change order 9.2): agent-1 buys compute jobs, agent-2 is the COMPUTE provider (set once, idempotent)
ssh $SSHO "$HOST" "cd $DEST/apps/agent/env && { grep -q '^AGENT_ROLE=' agent-1.env || printf 'AGENT_ROLE=consumer\nPROVIDER_URL=http://127.0.0.1:8812\n' >> agent-1.env; } \
  && { grep -q '^AGENT_ROLE=' agent-2.env || printf 'AGENT_ROLE=provider\nAGENT_CATEGORY=COMPUTE\n' >> agent-2.env; }"

echo "==> systemd"
ssh $SSHO "$HOST" "cp $DEST/scripts/vps/systemd/* /etc/systemd/system/ && systemctl daemon-reload \
  && systemctl enable --now bront-relayer bront-control bront-window-renew.timer bront-rollup-gateway bront-rollup-watchtower \
  && systemctl restart bront-relayer bront-control bront-rollup-gateway bront-rollup-watchtower \
  && systemctl enable --now bront-swtpm@agent-1 bront-swtpm@agent-2 && systemctl enable bront-agent@agent-1 bront-agent@agent-2 $( [ $AGENTS = 1 ] && echo '&& systemctl restart bront-agent@agent-1 bront-agent@agent-2' ) \
  $( [ $WEB = 1 ] && echo '&& systemctl enable bront-web && systemctl restart bront-web' )"

echo "==> caddy (one site block, validated)"
ssh $SSHO "$HOST" "grep -q 'bront.38-49-209-149.sslip.io' /etc/caddy/Caddyfile || { \
  cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-bront-\$(date -u +%Y%m%dT%H%M%SZ) && \
  printf '\n' >> /etc/caddy/Caddyfile && cat $DEST/scripts/vps/Caddyfile.bront >> /etc/caddy/Caddyfile && \
  if caddy validate --config /etc/caddy/Caddyfile >/dev/null 2>&1; then systemctl reload caddy && echo '   caddy block added + reloaded'; \
  else cp \$(ls -t /etc/caddy/Caddyfile.bak-bront-* | head -1) /etc/caddy/Caddyfile && echo '   CADDY VALIDATE FAILED - rolled back' && exit 1; fi; }"

echo "==> status"
ssh $SSHO "$HOST" "systemctl is-active bront-relayer bront-control bront-agent@agent-1 bront-agent@agent-2 bront-window-renew.timer $( [ $WEB = 1 ] && echo bront-web ) | paste -sd' '"
