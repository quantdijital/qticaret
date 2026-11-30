#!/bin/sh
# Starts the shared Redis (compose.prod.yml) with its ACL file on the volume.
# The platform's own users are written from the Compose secrets on every
# start (a changed secret takes effect on restart); every other user line
# (one a control plane added with ACL SETUSER + ACL SAVE) is kept as it is.
# The file holds SHA-256 hashes of the passwords, never the passwords.
#
# - default:   off (no unauthenticated or password-only access)
# - qt-admin:  everything; the control plane's login for managing users
# - qt-shared: the application login (shops and control plane) until each
#              shop has its own user: every key and channel, but no admin
#              commands (CONFIG, ACL, DEBUG, SHUTDOWN, MONITOR, ...) and no
#              flushing, no MIGRATE (it opens connections to any address)
set -eu

acl=/data/users.acl
hash() { tr -d '\n' < "/run/secrets/$1" | sha256sum | cut -d' ' -f1; }

umask 077
touch "$acl"
tmp="$acl.tmp"
grep -vE '^user (default|qt-admin|qt-shared) ' "$acl" > "$tmp" || true
{
  echo "user default off resetchannels -@all"
  echo "user qt-admin on #$(hash redis_admin_password) ~* &* +@all"
  echo "user qt-shared on #$(hash redis_shared_password) ~* &* +@all -@admin -flushall -flushdb -swapdb -migrate"
} >> "$tmp"
mv "$tmp" "$acl"
chown redis:redis "$acl" 2> /dev/null || true

exec docker-entrypoint.sh redis-server /etc/qticaret/redis.conf --maxmemory "${REDIS_MAXMEMORY:-200mb}"
