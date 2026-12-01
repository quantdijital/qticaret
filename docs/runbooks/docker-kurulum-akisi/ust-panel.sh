#!/bin/bash
# Deneme üst paneli (NODE_ENV=staging, CP_PROVISIONER=docker). Kullanım: ust-panel.sh env | migrate | start | once <betik> <arg...>
set -euo pipefail
P=$(cd "$(dirname "$0")" && pwd); D=${QT_DENEME_DIR:-$HOME/qt-deneme}; S=$D/secrets; umask 077
hex() { [ -s "$S/$1" ] || openssl rand -hex 32 > "$S/$1"; cat "$S/$1"; }
envfile() {
  [ -s "$S/age.key" ] || docker run --rm --entrypoint age-keygen qticaret-control-plane:deneme 2>/dev/null > "$S/age.key"
  local AGE; AGE=$(grep -o 'age1[a-z0-9]*' "$S/age.key" | head -1)
  cat > $D/cp.env <<E
NODE_ENV=staging
DATABASE_URL=postgres://qt_control_plane:$(cat $S/control_plane)@qtd-pg:5432/qticaret_cp?sslmode=disable
REDIS_URL=redis://qt-cp:$(cat $S/redis_cp)@qtd-redis:6379
ADMIN_CORS=https://cp.qticaret-ci.dev
AUTH_CORS=https://cp.qticaret-ci.dev
CP_PANEL_URL=https://cp.qticaret-ci.dev
JWT_SECRET=$(hex jwt)
COOKIE_SECRET=$(hex cookie)
CP_HASH_KEY=$(hex hashkey)
AUTH_MFA_ENCRYPTION_KEY=$(hex mfa)
CP_MASTER_KEY=$(hex master)
CP_ESCROW_RECIPIENTS=$AGE
PLATFORM_DOMAIN=qticaret-ci.dev
CP_TENANT_API_HOSTS=.tenants.internal
CP_PROVISIONER=docker
CP_DOCKER_PG_ADMIN_URL=postgres://qt_provisioner:$(cat $S/provisioner)@qtd-pg:5432/postgres
CP_DOCKER_REDIS_ADMIN_URL=redis://qt-provisioner:$(cat $S/redis_admin)@qtd-redis:6379
CP_DOCKER_IMAGE=qticaret-backend:deneme
CP_DOCKER_REDIS_IMAGE=redis:7.4.11-alpine
CP_DOCKER_STOREFRONT_IMAGE=qticaret-storefront:deneme
CP_DOCKER_NETWORK=qtd-net
CP_DOCKER_STATE_DIR=/var/lib/qt-control-plane
CP_DOCKER_TENANT_ZONE=tenants.internal
CP_DOCKER_CONTROL_PLANE_URL=http://qtd-cp:9100
CP_DOCKER_SHOP_ENV_FILE=/var/lib/qt-control-plane/shop.env
CP_DOCKER_PG_TLS=off
CP_DOCKER_PG_POOLER=qtd-pgb:6432
CP_DOCKER_BACKUP_SCRIPT=/app/infra/backup/backup.sh
MEDUSA_DISABLE_TELEMETRY=true
E
  printf 'S3_ENDPOINT=https://s3.platform.internal\nS3_REGION=us-east-1\nS3_BUCKET=qticaret\nS3_FILE_URL=https://files.qticaret-ci.dev/qticaret\nS3_ACCESS_KEY_ID=throwaway\nS3_SECRET_ACCESS_KEY=throwaway-secret\nTURNSTILE_SITE_KEY=0x4AAAAAAAthrowawaysite\nTURNSTILE_SECRET_KEY=0x4AAAAAAAthrowawaysecretvalue0000\n' > $D/shop.env
  docker volume create qtd-cpstate >/dev/null
  docker run --rm --user 0 -v qtd-cpstate:/s -v $D/shop.env:/src:ro --entrypoint sh qticaret-control-plane:deneme -c 'chown 1000:1000 /s && chmod 700 /s && cp /src /s/shop.env && chown 1000:1000 /s/shop.env && chmod 600 /s/shop.env'
}
[ -s "$D/cp.env" ] || [ "${1:-}" = env ] || { echo "önce: $0 env"; exit 1; }
GID=$(stat -c %g /var/run/docker.sock)
common=(--network qtd-net --env-file $D/cp.env -v qtd-cpstate:/var/lib/qt-control-plane -v /var/run/docker.sock:/var/run/docker.sock --group-add "$GID" -v $P/surucu.js:/app/apps/control-plane/.medusa/server/src/scripts/surucu.js:ro -e NODE_OPTIONS="--conditions=qt-compiled --max-old-space-size=768")
case "$1" in
  env) envfile ;;
  migrate) docker run --rm "${common[@]}" qticaret-control-plane:deneme medusa db:migrate --skip-scripts --execute-safe-links ;;
  start) docker run -d --name qtd-cp "${common[@]}" --memory 1g qticaret-control-plane:deneme >/dev/null; echo started ;;
  once) shift; docker run --rm "${common[@]}" qticaret-control-plane:deneme medusa exec "$@" ;;
esac
