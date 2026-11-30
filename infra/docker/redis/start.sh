#!/bin/sh
# Starts the shared Redis (compose.prod.yml) with its ACL file on the volume.
# The platform's own users are written from the Compose secrets on every
# start (a changed secret takes effect on restart); every other user line
# (one a control plane added with ACL SETUSER + ACL SAVE) is kept as it is.
# The file holds SHA-256 hashes of the passwords, never the passwords.
#
# - default:          off (no unauthenticated or password-only access)
# - qt-provisioner:   the control plane's administrative login
#                     (CP_DOCKER_REDIS_ADMIN_URL): writes each shop's own
#                     user qt-s<no> (ACL SETUSER + ACL SAVE), cuts its
#                     connections, cleans a removed shop's keys (SCAN +
#                     UNLINK). Exactly docs/08 "Ortak Redis'te mağazanın
#                     kendi kullanıcısı": nothing else, no key reads
# - qt-control-plane: the control plane's own REDIS_URL (its sessions,
#                     locks, rate limits). Keys of every name (its own are
#                     not under one prefix), no admin commands, no flushing,
#                     no MIGRATE; never given to a shop
# Shops sign in as their own qt-s<no>, which only the control plane writes.
set -eu

acl=/data/users.acl
hash() { tr -d '\n' < "/run/secrets/$1" | sha256sum | cut -d' ' -f1; }

umask 077
touch "$acl"
tmp="$acl.tmp"
grep -vE '^user (default|qt-admin|qt-shared|qt-provisioner|qt-control-plane) ' "$acl" > "$tmp" || true
{
  echo "user default off resetchannels -@all"
  echo "user qt-provisioner on #$(hash redis_admin_password) ~* resetchannels -@all +acl +scan +unlink +ping +info +client|setinfo +client|setname +client|kill +script|kill +function|kill"
  echo "user qt-control-plane on #$(hash redis_shared_password) ~* &* +@all -@admin -flushall -flushdb -swapdb -migrate"
} >> "$tmp"
mv "$tmp" "$acl"
chown redis:redis "$acl" 2> /dev/null || true

exec docker-entrypoint.sh redis-server /etc/qticaret/redis.conf --maxmemory "${REDIS_MAXMEMORY:-200mb}"
