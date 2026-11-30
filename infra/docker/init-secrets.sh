#!/usr/bin/env bash
# Makes the shared services' password files for compose.prod.yml (docs/08
# "Canlı sunucu"). Only missing files are made: running it again changes
# nothing, so a moved server keeps the files it was restored with.
#
#   sudo infra/docker/init-secrets.sh [/etc/qticaret/secrets]
#
# The folder is 0700 root: nobody but root reaches the files on the host.
# The files themselves are 0444 because each service reads its own as a
# non-root user inside its container (Compose bind-mounts the file; the
# folder's mode is what keeps the host's other users out). Values are 32
# random bytes as hex: no character needs escaping in a URL or a config.
set -euo pipefail

dir="${1:-${QT_SECRETS_DIR:-/etc/qticaret/secrets}}"
names=(
  postgres_password
  pg_provisioner_password
  pg_control_plane_password
  pgbouncer_auth_password
  redis_admin_password
  redis_shared_password
  s3_access_key_id
  s3_secret_access_key
  s3_admin_access_key_id
  s3_admin_secret_access_key
)

umask 077
mkdir -p "$dir"
chmod 0700 "$dir"
for name in "${names[@]}"; do
  file="$dir/$name"
  if [ -s "$file" ]; then
    echo "kept    $name"
    continue
  fi
  if [ "$name" = s3_access_key_id ] || [ "$name" = s3_admin_access_key_id ]; then
    # S3 access key ids are conventionally upper-case alphanumerics
    value="QT$(od -An -N10 -tx1 /dev/urandom | tr -d ' \n' | tr 'a-f' 'A-F')"
  else
    value=$(od -An -N32 -tx1 /dev/urandom | tr -d ' \n')
  fi
  printf '%s' "$value" > "$file.tmp"
  chmod 0444 "$file.tmp"
  mv "$file.tmp" "$file"
  echo "made    $name"
done
