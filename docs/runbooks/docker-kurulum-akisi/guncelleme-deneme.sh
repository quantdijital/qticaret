#!/usr/bin/env bash
# F16 (PR "shop upgrade with automatic rollback"): one Docker shop upgraded,
# an image that cannot boot rolled back automatically, a manual rollback,
# with the measured outage of each switch. Runs the control plane's own
# workflow (CP_PROVISIONER=docker, NODE_ENV=staging) on throwaway services.
#
# Everything it starts is named qt-f16upg-* (the shop's own containers
# qt-s<no>-*, labelled with its id); all of it is removed at the end
# (trap), the images it built too unless KEEP_IMAGES=1. Made-up secrets
# only, generated into $WORK and deleted. Never touches the dev stack.
#
# Needs these images first (docker compose build, as section 1 of the
# runbook, with these tags and build args):
#   qt-f16upg-backend:a1 (QT_VERSION 0.0.0-a.1), qt-f16upg-backend:a2 (0.0.0-a.2),
#   qt-f16upg-storefront:a1, qt-f16upg-control-plane:dev (this branch)
#
#   bash docs/runbooks/docker-kurulum-akisi/guncelleme-deneme.sh
#   log: $QT_DENEME_DIR/f16upg/guncelleme-deneme.log (PASS/FAIL lines at the end)
set -uo pipefail

RB=$(cd "$(dirname "$0")" && pwd)
TREE=$(cd "$RB/../../.." && pwd)
HERE=${QT_DENEME_DIR:-$HOME/qt-deneme}/f16upg
mkdir -p "$HERE"
WORK="$HERE/work"
LOG="$HERE/guncelleme-deneme.log"
REPORT="$WORK/report.txt"
P=qt-f16upg
NET=$P-net PG=$P-pg PGB=$P-pgb WD=$P-watchdog RD=$P-redis SW=$P-sw TLS=$P-tls CP=$P-cp PROBE=$P-probe
CPI=$P-control-plane:dev
BE1=$P-backend:a1 BE2=$P-backend:a2 BE3=$P-backend:a3-broken
WEB1=$P-storefront:a1 WEB2=$P-storefront:a2
SW_IMAGE="chrislusf/seaweedfs:4.48@sha256:4e61d15fd35994cb1e43e1e553dff106794841fd9a99ade2fc8c8bfce4d7872d"
NGINX_IMAGE="nginx:1.28.0-alpine@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284"
SLUG=kahve-duragi
NO=""

exec > >(tee "$LOG") 2>&1
echo "f16upg e2e $(date -Is)"

if [ -n "$(docker ps -aq --filter name=$P-)" ] || [ -n "$(docker network ls -q --filter name=$P-)" ]; then
  echo "$P-* containers or networks exist already; remove them first. Nothing done."
  exit 2
fi
for image in $BE1 $BE2 $WEB1 $CPI; do
  docker image inspect "$image" > /dev/null 2>&1 || { echo "missing image $image (build.yml)"; exit 2; }
done

summary() {
  local pass fail
  pass=$(grep -c '^PASS' "$REPORT" 2> /dev/null || true)
  fail=$(grep -c '^FAIL' "$REPORT" 2> /dev/null || true)
  echo
  echo "=== results"
  cat "$REPORT" 2> /dev/null || true
  echo "=== summary: ${pass:-0} passed, ${fail:-0} failed"
  [ "${fail:-0}" = "0" ] && [ "${pass:-0}" != "0" ]
}
cleanup() {
  local code=$?
  summary || code=1
  echo "=== cleanup"
  [ -n "$NO" ] && docker rm -f -v $(docker ps -aq --filter "label=com.quantticaret.shop-no=$NO") > /dev/null 2>&1
  docker rm -f -v $CP $PROBE $TLS $SW $RD $WD $PGB $PG > /dev/null 2>&1
  [ -n "$NO" ] && docker network rm "qt-s$NO" "qt-s$NO-web" > /dev/null 2>&1
  [ -n "$NO" ] && docker volume rm "qt-s$NO-redis-data" > /dev/null 2>&1
  docker volume rm $P-pgdata $P-redisdata $P-cpstate $P-swdata > /dev/null 2>&1
  docker network rm $NET > /dev/null 2>&1
  [ "${KEEP_IMAGES:-0}" = 1 ] || docker rmi $BE3 $WEB2 > /dev/null 2>&1
  rm -rf "$WORK"
  echo "log: $LOG"
  exit "$code"
}
trap cleanup EXIT
trap "exit 130" INT TERM

check() { # check <what> <expected> <observed>
  local mark=FAIL
  [ "$2" = "$3" ] && mark=PASS
  echo "$mark  $1  expected=$2 observed=$3" | tee -a "$REPORT"
}
note() { echo "INFO  $*" | tee -a "$REPORT"; }
die() { echo "FAIL  setup: $*" | tee -a "$REPORT"; exit 1; }
psql_cp() { docker exec $PG psql -U postgres -d qticaret_cp -Atc "$1"; }
label() { docker image inspect "$1" --format "{{index .Config.Labels \"org.opencontainers.image.$2\"}}"; }
idof() { docker image inspect "$1" --format '{{.Id}}'; }

mkdir -p "$WORK/secrets" "$WORK/tls" "$WORK/sw"
: > "$REPORT"
S=$WORK/secrets
umask 077
for s in pg_super provisioner control_plane pgbouncer watchdog redis_admin redis_cp; do openssl rand -hex 24 > "$S/$s"; done
for s in jwt cookie hashkey mfa master; do openssl rand -hex 32 > "$S/$s"; done
umask 022

# --- 1. images: a storefront that differs, and a backend that cannot boot
printf 'FROM %s\nLABEL org.opencontainers.image.version="0.0.0-a.2" org.opencontainers.image.revision="%s"\n' \
  "$WEB1" "$(label $BE2 revision)" | docker build -q -t $WEB2 - > /dev/null || die "storefront a2"
# Migrations and commands run as on a2 (explicit argv); its server exits at once
C3=a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3a3
printf 'FROM %s\nLABEL org.opencontainers.image.version="0.0.0-a.3" org.opencontainers.image.revision="%s"\nCMD ["node","-e","process.exit(1)"]\n' \
  "$BE2" "$C3" | docker build -q -t $BE3 - > /dev/null || die "broken backend"
for i in $BE1 $BE2 $BE3 $WEB1 $WEB2; do note "image $i $(idof $i | cut -c8-19) version=$(label $i version)"; done

# --- 2. platform: network, Postgres with the platform's own roles (infra/docker/postgres/
# platform-roles.sh: provisioner, control plane, PgBouncer's lookup, the watchdog), PgBouncer
# with infra's settings, the watchdog, Redis (ACL file), SeaweedFS behind TLS. Postgres
# answers as `pg-data` too (the name infra's PgBouncer and watchdog use). pg_hba.conf stays
# the image's (no fixed addresses here); the owner/runtime split is the roles' own.
INFRA="$TREE/infra/docker"
mkdir -p "$WORK/pgsecrets"
cp "$S/provisioner" "$WORK/pgsecrets/pg_provisioner_password"
cp "$S/control_plane" "$WORK/pgsecrets/pg_control_plane_password"
cp "$S/pgbouncer" "$WORK/pgsecrets/pgbouncer_auth_password"
cp "$S/watchdog" "$WORK/pgsecrets/pg_watchdog_password"
chmod 644 "$WORK"/pgsecrets/*
docker network create $NET > /dev/null
docker run -d --name $PG --network $NET --network-alias pg-data -v $P-pgdata:/var/lib/postgresql/data \
  -v "$WORK/pgsecrets:/run/secrets:ro" \
  -v "$INFRA/postgres/platform-roles.sh:/docker-entrypoint-initdb.d/10-platform-roles.sh:ro" \
  -e POSTGRES_PASSWORD="$(cat $S/pg_super)" postgres:16.15-alpine \
  -c shared_preload_libraries=pg_stat_statements > /dev/null
until docker exec $PG pg_isready -h 127.0.0.1 -U postgres > /dev/null 2>&1; do sleep 1; done
sleep 2
[ "$(docker exec $PG psql -U postgres -Atc "select count(*) from pg_roles where rolname in ('qt_provisioner','qt_control_plane','qt_pgbouncer_auth','qt_watchdog')")" = 4 ] || die "platform roles"
: > "$WORK/databases.ini"
docker run -d --name $PGB --network $NET -v "$INFRA/pgbouncer/pgbouncer.ini:/etc/pgbouncer/pgbouncer.ini:ro" \
  -v "$WORK/databases.ini:/etc/pgbouncer/databases.ini:ro" \
  -e PGB_PW="$(cat $S/pgbouncer)" --entrypoint /bin/sh edoburu/pgbouncer:v1.24.1-p1 \
  -c 'printf "\"qt_pgbouncer_auth\" \"%s\"\n" "$PGB_PW" > /tmp/userlist.txt; unset PGB_PW; exec pgbouncer /etc/pgbouncer/pgbouncer.ini' > /dev/null
docker run -d --name $WD --network $NET -v "$WORK/pgsecrets:/run/secrets:ro" \
  -v "$INFRA/postgres/watchdog.sh:/etc/qticaret/watchdog.sh:ro" \
  --entrypoint /bin/sh postgres:16.15-alpine /etc/qticaret/watchdog.sh > /dev/null
H=$(printf %s "$(cat $S/redis_admin)" | sha256sum | cut -d' ' -f1)
HC=$(printf %s "$(cat $S/redis_cp)" | sha256sum | cut -d' ' -f1)
printf 'user default off\nuser qt-provisioner on #%s ~* resetchannels -@all +acl +scan +unlink +ping +info +client|setinfo +client|setname +client|kill +script|kill +function|kill\nuser qt-cp on #%s ~* &* +@all -@admin -@dangerous +info\n' "$H" "$HC" > "$WORK/users.acl"
docker volume create $P-redisdata > /dev/null
docker run --rm -v $P-redisdata:/data -v "$WORK/users.acl:/src.acl:ro" redis:7.4.11-alpine \
  sh -c 'cp /src.acl /data/users.acl && chown redis /data/users.acl && chmod 600 /data/users.acl'
docker run -d --name $RD --network $NET -v $P-redisdata:/data redis:7.4.11-alpine \
  redis-server --aclfile /data/users.acl --appendonly no > /dev/null

ADMIN_KEY=FAKEADMINKEY01
ADMIN_SECRET=$(openssl rand -hex 16)
printf '%s' "$ADMIN_KEY" > "$WORK/sw/s3_admin_access_key_id"
printf '%s' "$ADMIN_SECRET" > "$WORK/sw/s3_admin_secret_access_key"
chmod 644 "$WORK"/sw/*
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj "/CN=$TLS" \
  -keyout "$WORK/tls/key.pem" -out "$WORK/tls/cert.pem" -addext "subjectAltName=DNS:$TLS" 2> /dev/null
chmod 644 "$WORK"/tls/*
cat > "$WORK/nginx.conf" << EOF
events {}
http {
  server {
    listen 443 ssl;
    ssl_certificate /tls/cert.pem;
    ssl_certificate_key /tls/key.pem;
    location / {
      proxy_http_version 1.1;
      proxy_set_header Host \$http_host;
      proxy_pass http://$SW:8333;
    }
  }
}
EOF
docker run -d --name $SW --network $NET -v $P-swdata:/data -v "$WORK/sw:/run/secrets:ro" \
  -v "$TREE/infra/docker/seaweedfs/start.sh:/etc/qticaret/start.sh:ro" \
  --tmpfs /etc/seaweedfs:size=1m,mode=0700 --tmpfs /tmp:size=64m \
  --entrypoint /bin/sh "$SW_IMAGE" /etc/qticaret/start.sh > /dev/null
for _ in $(seq 1 120); do
  docker logs $SW 2>&1 | grep -q 'platform identities in place' && break
  sleep 1
done
docker logs $SW 2>&1 | grep -q 'platform identities in place' || die "seaweedfs"
docker run -d --name $TLS --network $NET -v "$WORK/nginx.conf:/etc/nginx/nginx.conf:ro" \
  -v "$WORK/tls:/tls:ro" "$NGINX_IMAGE" > /dev/null

# --- 3. the control plane (this branch's image), staging, docker provisioner
AGE=$(docker run --rm --entrypoint age-keygen $CPI 2> /dev/null | grep -o 'age1[a-z0-9]*' | head -1)
cpenv() { # cpenv <backend image> <storefront image>
  cat > "$WORK/cp.env" << E
NODE_ENV=staging
DATABASE_URL=postgres://qt_control_plane:$(cat $S/control_plane)@$PG:5432/qticaret_cp?sslmode=disable
REDIS_URL=redis://qt-cp:$(cat $S/redis_cp)@$RD:6379
ADMIN_CORS=https://cp.qticaret-ci.dev
AUTH_CORS=https://cp.qticaret-ci.dev
CP_PANEL_URL=https://cp.qticaret-ci.dev
JWT_SECRET=$(cat $S/jwt)
COOKIE_SECRET=$(cat $S/cookie)
CP_HASH_KEY=$(cat $S/hashkey)
AUTH_MFA_ENCRYPTION_KEY=$(cat $S/mfa)
CP_MASTER_KEY=$(cat $S/master)
CP_ESCROW_RECIPIENTS=$AGE
PLATFORM_DOMAIN=qticaret-ci.dev
CP_TENANT_API_HOSTS=.tenants.internal
CP_PROVISIONER=docker
CP_DOCKER_PG_ADMIN_URL=postgres://qt_provisioner:$(cat $S/provisioner)@$PG:5432/postgres
CP_DOCKER_REDIS_ADMIN_URL=redis://qt-provisioner:$(cat $S/redis_admin)@$RD:6379
CP_DOCKER_S3_ADMIN_URL=https://$ADMIN_KEY:$ADMIN_SECRET@$TLS
NODE_EXTRA_CA_CERTS=/tls/cert.pem
CP_DOCKER_IMAGE=$1
CP_DOCKER_REDIS_IMAGE=redis:7.4.11-alpine
CP_DOCKER_STOREFRONT_IMAGE=$2
CP_DOCKER_NETWORK=$NET
CP_DOCKER_STATE_DIR=/var/lib/qt-control-plane
CP_DOCKER_TENANT_ZONE=tenants.internal
CP_DOCKER_CONTROL_PLANE_URL=http://$CP:9100
CP_DOCKER_SHOP_ENV_FILE=/var/lib/qt-control-plane/shop.env
CP_DOCKER_PG_TLS=off
CP_DOCKER_PG_POOLER=$PGB:6432
CP_DOCKER_BACKUP_SCRIPT=/app/infra/backup/backup.sh
MEDUSA_DISABLE_TELEMETRY=true
EMAIL_TRANSPORT=smtp
EMAIL_FROM=destek@quantticaret.test
EMAIL_SMTP_HOST=$P-mail.invalid
EMAIL_SMTP_PORT=587
EMAIL_SMTP_USER=deneme
EMAIL_SMTP_PASSWORD=$(cat $S/master | cut -c1-24)
E
}
cpenv $BE1 $WEB1
printf 'S3_ENDPOINT=https://%s\nS3_REGION=us-east-1\nTURNSTILE_SITE_KEY=0x4AAAAAAAthrowawaysite\nTURNSTILE_SECRET_KEY=0x4AAAAAAAthrowawaysecretvalue0000\n' "$TLS" > "$WORK/shop.env"
docker volume create $P-cpstate > /dev/null
docker run --rm --user 0 -v $P-cpstate:/s -v "$WORK/shop.env:/src:ro" --entrypoint sh $CPI \
  -c 'chown 1000:1000 /s && chmod 700 /s && cp /src /s/shop.env && chown 1000:1000 /s/shop.env && chmod 600 /s/shop.env'
GID=$(stat -c %g /var/run/docker.sock)
common=(--network $NET --env-file "$WORK/cp.env" -v $P-cpstate:/var/lib/qt-control-plane
  -v /var/run/docker.sock:/var/run/docker.sock --group-add "$GID" -v "$WORK/tls:/tls:ro"
  -v "$RB/surucu.js:/app/apps/control-plane/.medusa/server/src/scripts/surucu.js:ro"
  -e NODE_OPTIONS="--conditions=qt-compiled --max-old-space-size=768")
once() { docker run --rm "${common[@]}" $CPI medusa exec "$@"; }
drive() { once ./src/scripts/surucu.js "$@" 2>&1 | grep -E '^(RUN|  [a-z_]+ |record|target|package|company|tenant)' ; }

docker run --rm "${common[@]}" $CPI medusa db:migrate --skip-scripts --execute-safe-links > "$HERE/migrate.log" 2>&1 || { tail -30 "$HERE/migrate.log"; die "cp migrate"; }
once ./src/scripts/keys.js signing-init > "$HERE/keys.log" 2>&1 || { tail -20 "$HERE/keys.log"; die "signing key"; }
drive package
docker run -d --name $CP "${common[@]}" --memory 1g $CPI > /dev/null
drive record $SLUG
NO=$(psql_cp "select shop_no from tenant where slug='$SLUG'")
note "shop number $NO"

# The outage probe: backend /health and the storefront's own answer every 100 ms
cat > "$WORK/probe.js" << 'EOF'
const [b, w] = process.argv.slice(2)
const get = async (u) => {
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(1000), redirect: "manual" })
    await r.body?.cancel()
    return r.status
  } catch {
    return 0
  }
}
;(async () => {
  for (;;) {
    const t = Date.now()
    const [x, y] = await Promise.all([get(b), get(w)])
    console.log(`${t} ${x} ${y}`)
    await new Promise((r) => setTimeout(r, Math.max(0, 100 - (Date.now() - t))))
  }
})()
EOF
outage() { # outage <from ms> <to ms> <column 2|3>: the longest run of non-200 answers, in seconds
  docker logs $PROBE 2> /dev/null | awk -v a="$1" -v b="$2" -v c="$3" '
    $1 >= a && $1 <= b { if ($c != 200) { if (!s) s = $1 } else if (s) { d = $1 - s; if (d > m) m = d; s = 0 } }
    END { if (s) { d = b - s; if (d > m) m = d } printf "%.1f", m / 1000 }'
}
now() { date +%s%3N; }
image_of() { docker inspect "qt-s$NO-$1" --format '{{.Image}}' 2> /dev/null; }
release_of() { docker exec "qt-s$NO-shared" node -p "require('/app/apps/backend/.medusa/server/release.json').version" 2> /dev/null; }
health() { docker exec $PROBE node -e "fetch('http://s$NO.tenants.internal:9000/health').then(r=>console.log(r.status),()=>console.log(0))"; }
record() { psql_cp "select coalesce(version,'-')||' prev='||coalesce(previous_version,'-')||' backend='||substr(backend_image_id,8,12)||' prev_backend='||coalesce(substr(previous_backend_image_id,8,12),'-') from provisioning_shop_image where tenant_id=(select id from tenant where slug='$SLUG')"; }
short() { idof "$1" | cut -c8-19; }
timed() { # timed <log> <command...>: its output into <log> and on screen, its seconds in LAST_S
  local out=$1 t0 t1
  shift
  t0=$(now)
  "$@" > "$out"
  t1=$(now)
  cat "$out"
  LAST_S=$(awk -v a="$t0" -v b="$t1" 'BEGIN { printf "%.1f", (b - a) / 1000 }')
}

# --- 4. the shop on a1 (setup)
echo "=== create on a1"
timed "$WORK/create.log" drive create $SLUG
check "create succeeded" succeeded "$(awk '/^RUN create/{print $3}' "$WORK/create.log")"
note "create took ${LAST_S}s"
check "backend runs a1" "$(idof $BE1)" "$(image_of shared)"
check "storefront runs a1" "$(idof $WEB1)" "$(image_of web)"
check "owner role made, no login at rest" "f" "$(docker exec $PG psql -U postgres -Atc "select rolcanlogin from pg_roles where rolname='qt_tenant_s${NO}_owner'")"
check "database owned by the owner role" "qt_tenant_s${NO}_owner" "$(docker exec $PG psql -U postgres -Atc "select pg_get_userbyid(datdba) from pg_database where datname='qt_tenant_s$NO'")"
check "running shop signs in as the runtime role" "qt_tenant_s$NO" "$(docker inspect qt-s$NO-shared --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's#^DATABASE_URL=postgres://\([^:]*\):.*@\([^/]*\)/.*#\1#p')"
check "running shop goes through PgBouncer" "$PGB:6432" "$(docker inspect qt-s$NO-shared --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's#^DATABASE_URL=postgres://[^@]*@\([^/]*\)/.*#\1#p')"
check "record after create" "0.0.0-a.1 prev=- backend=$(short $BE1) prev_backend=-" "$(record)"
docker run -d --name $PROBE --network $NET --entrypoint node -v "$WORK/probe.js:/probe.js:ro" $CPI \
  /probe.js "http://s$NO.tenants.internal:9000/health" "http://s$NO-web.tenants.internal:8000/icon.svg" > /dev/null
sleep 2

# --- 5. upgrade to a2
echo "=== upgrade a1 -> a2"
cpenv $BE2 $WEB2
drive target $SLUG 0.0.0-a.2 "$(label $BE2 revision)"
T0=$(now)
timed "$WORK/upgrade.log" drive upgrade $SLUG
T1=$(now)
check "upgrade succeeded" succeeded "$(awk '/^RUN upgrade/{print $3}' "$WORK/upgrade.log")"
check "owner login closed again after the migration" "f" "$(docker exec $PG psql -U postgres -Atc "select rolcanlogin from pg_roles where rolname='qt_tenant_s${NO}_owner'")"
check "upgrade kept the old running through the migration" skipped "$(awk '$1=="upgrade_stop"{print $2}' "$WORK/upgrade.log")"
check "backend runs a2" "$(idof $BE2)" "$(image_of shared)"
check "storefront runs a2" "$(idof $WEB2)" "$(image_of web)"
check "release.json says a2" 0.0.0-a.2 "$(release_of)"
check "health after upgrade" 200 "$(health)"
check "record after upgrade" "0.0.0-a.2 prev=0.0.0-a.1 backend=$(short $BE2) prev_backend=$(short $BE1)" "$(record)"
note "upgrade took ${LAST_S}s; outage backend $(outage $T0 $T1 2)s, storefront $(outage $T0 $T1 3)s; step: $(grep -o '"down_ms":[0-9]*' "$WORK/upgrade.log")"

# --- 6. an image that cannot boot: back on a2 by itself
echo "=== upgrade a2 -> a3 (cannot boot)"
cpenv $BE3 $WEB2
drive target $SLUG 0.0.0-a.3 $C3
T0=$(now)
timed "$WORK/upgrade-broken.log" drive upgrade $SLUG
T1=$(now)
check "broken upgrade failed" failed "$(awk '/^RUN upgrade/{print $3}' "$WORK/upgrade-broken.log")"
check "broken upgrade code" provisioning.upgrade_rolled_back "$(awk '/^RUN upgrade/{print $4}' "$WORK/upgrade-broken.log")"
check "backend back on a2" "$(idof $BE2)" "$(image_of shared)"
check "storefront back on a2" "$(idof $WEB2)" "$(image_of web)"
check "health after automatic rollback" 200 "$(health)"
check "record unchanged" "0.0.0-a.2 prev=0.0.0-a.1 backend=$(short $BE2) prev_backend=$(short $BE1)" "$(record)"
note "broken upgrade took ${LAST_S}s; outage backend $(outage $T0 $T1 2)s, storefront $(outage $T0 $T1 3)s (includes the 180 s health wait)"

# --- 7. a restart keeps the recorded images, whatever the control plane's are now (a3)
echo "=== stop + start with CP_DOCKER_IMAGE=a3"
drive stop $SLUG > /dev/null
drive start $SLUG | tee "$WORK/start.log"
check "start succeeded" succeeded "$(awk '/^RUN start/{print $3}' "$WORK/start.log")"
check "start runs the recorded a2, not the configured a3" "$(idof $BE2)" "$(image_of shared)"

# --- 8. manual rollback to a1 (images only)
echo "=== rollback a2 -> a1"
T0=$(now)
timed "$WORK/rollback.log" drive rollback $SLUG
T1=$(now)
check "rollback succeeded" succeeded "$(awk '/^RUN rollback/{print $3}' "$WORK/rollback.log")"
check "backend on a1" "$(idof $BE1)" "$(image_of shared)"
check "storefront on a1" "$(idof $WEB1)" "$(image_of web)"
check "release.json says a1" 0.0.0-a.1 "$(release_of)"
check "health after rollback" 200 "$(health)"
check "record after rollback" "0.0.0-a.1 prev=- backend=$(short $BE1) prev_backend=-" "$(record)"
note "rollback took ${LAST_S}s; outage backend $(outage $T0 $T1 2)s, storefront $(outage $T0 $T1 3)s; step: $(grep -o '"down_ms":[0-9]*' "$WORK/rollback.log")"
drive rollback $SLUG | tee "$WORK/rollback-2.log"
check "second rollback refused" provisioning.no_previous_images "$(awk '/^RUN rollback/{print $4}' "$WORK/rollback-2.log")"
check "still on a1" "$(idof $BE1)" "$(image_of shared)"
# The summary and the cleanup run in the trap
