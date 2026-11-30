#!/bin/bash
# Deneme platformu (docs/runbooks/docker-kurulum-akisi.md): ağ, Postgres (+roller), PgBouncer, aclfile'lı ortak Redis.
# Sırlar ve üretilen dosyalar $QT_DENEME_DIR'de (varsayılan ~/qt-deneme), depoda değil.
set -euo pipefail
P=$(cd "$(dirname "$0")" && pwd); D=${QT_DENEME_DIR:-$HOME/qt-deneme}; S=$D/secrets; umask 077; mkdir -p "$S"
gen() { [ -s "$S/$1" ] || openssl rand -hex 24 > "$S/$1"; }
for s in pg_super provisioner control_plane pgbouncer redis_admin redis_cp; do gen $s; done
docker network create qtd-net >/dev/null
docker run -d --name qtd-pg --network qtd-net -v qtd-pgdata:/var/lib/postgresql/data -e POSTGRES_PASSWORD="$(cat $S/pg_super)" postgres:16.15-alpine >/dev/null
until docker exec qtd-pg pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 1; done; sleep 2
docker exec -i qtd-pg psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres -v provisioner_pw="$(cat $S/provisioner)" -v control_plane_pw="$(cat $S/control_plane)" -v pgbouncer_pw="$(cat $S/pgbouncer)" < $P/roles.sql
docker run -d --name qtd-pgb --network qtd-net -v $P/pgbouncer.ini:/etc/pgbouncer/pgbouncer.ini:ro -e PGB_PW="$(cat $S/pgbouncer)" --entrypoint /bin/sh edoburu/pgbouncer:v1.24.1-p1 -c 'printf "\"qt_pgbouncer_auth\" \"%s\"\n" "$PGB_PW" > /tmp/userlist.txt; unset PGB_PW; exec pgbouncer /etc/pgbouncer/pgbouncer.ini' >/dev/null
H=$(printf %s "$(cat $S/redis_admin)" | sha256sum | cut -d' ' -f1); HC=$(printf %s "$(cat $S/redis_cp)" | sha256sum | cut -d' ' -f1)
printf 'user default off\nuser qt-provisioner on #%s ~* resetchannels -@all +acl +scan +unlink +ping +info +client|setinfo +client|setname +client|kill +script|kill +function|kill\nuser qt-cp on #%s ~* &* +@all -@admin -@dangerous +info\n' "$H" "$HC" > $D/users.acl
docker volume create qtd-redisdata >/dev/null
docker run --rm -v qtd-redisdata:/data -v $D/users.acl:/src.acl:ro redis:7.4.11-alpine sh -c 'cp /src.acl /data/users.acl && chown redis /data/users.acl && chmod 600 /data/users.acl'
docker run -d --name qtd-redis --network qtd-net -v qtd-redisdata:/data redis:7.4.11-alpine redis-server --aclfile /data/users.acl --appendonly no >/dev/null
echo up
