#!/usr/bin/env bash
# Nightly backups on the production server (docs/runbooks/sunucu-tasima.md,
# docs/runbooks/yedek-ve-geri-yukleme.md): every shop's database and the
# control plane's, through backup.sh inside the control-plane container
# (its pg_dump matches the server), encrypted to the recipients in its state
# volume, then old backups pruned and, if set, a copy sent off the server.
#
#   sudo infra/backup/scheduled-backup.sh
#
# Settings (environment, /etc/qticaret/backup.env with the systemd unit):
#   QT_COMPOSE        compose file          (infra/docker/compose.prod.yml)
#   QT_COMPOSE_ENV    its settings          (/etc/qticaret/compose.env)
#   QT_SECRETS_DIR    password files        (/etc/qticaret/secrets)
#   QT_COMPOSE_PROJECT  compose project name (unset: the file's, qticaret)
#   QT_KEEP_DAYS      daily backups kept    (35)
#   QT_KEEP_MONTHS    first of each month   (12)
#   QT_STATE_VOLUME   the control plane's volume (qt-control-plane-state)
#   QT_OFFSITE_CMD    run with the backups folder as its one argument, after
#                     pruning (e.g. an rclone/rsync wrapper); unset: none
#   BACKUP_LOCK_WAIT_SECONDS  how long each backup waits for a locked table
#                     (backup.sh checks it; unset: backup.sh's default, 60)
# The recipients file (public keys only) is
# /var/lib/qt-control-plane/recipients.txt in the control plane's volume.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
COMPOSE="${QT_COMPOSE:-$here/../docker/compose.prod.yml}"
ENV_FILE="${QT_COMPOSE_ENV:-/etc/qticaret/compose.env}"
SECRETS="${QT_SECRETS_DIR:-/etc/qticaret/secrets}"
KEEP_DAYS="${QT_KEEP_DAYS:-35}"
KEEP_MONTHS="${QT_KEEP_MONTHS:-12}"
STATE=/var/lib/qt-control-plane
C=(docker compose -f "$COMPOSE" --env-file "$ENV_FILE")
[ -z "${QT_COMPOSE_PROJECT:-}" ] || C+=(-p "$QT_COMPOSE_PROJECT")

# Passwords go to the container by name (-e NAME), never on a command line
PGPASSWORD=$(tr -d '\n' < "$SECRETS/pg_provisioner_password")
export PGPASSWORD
# The lock wait goes on only when set, by name as the password; backup.sh
# validates it and falls back to its own default when it is absent
lock_wait=()
if [ -n "${BACKUP_LOCK_WAIT_SECONDS:-}" ]; then
  export BACKUP_LOCK_WAIT_SECONDS
  lock_wait=(-e BACKUP_LOCK_WAIT_SECONDS)
fi
in_cp() {
  "${C[@]}" exec -T -e PGHOST=postgres -e PGUSER="$1" -e PGPASSWORD \
    ${lock_wait[@]+"${lock_wait[@]}"} control-plane "${@:2}"
}

failed=0
shops=$(in_cp qt_provisioner psql -X -At -d postgres -c \
  "select datname from pg_database where datname ~ '^qt_tenant_s[0-9]+\$' order by 1")
for db in $shops; do
  no=${db#qt_tenant_s}
  if in_cp qt_provisioner bash /app/infra/backup/backup.sh --db "$db" \
    --recipients "$STATE/recipients.txt" --out "$STATE/backups/$no" > /dev/null; then
    echo "ok      $db"
  else
    echo "FAILED  $db" >&2
    failed=$((failed + 1))
  fi
done

PGPASSWORD=$(tr -d '\n' < "$SECRETS/pg_control_plane_password")
export PGPASSWORD
if in_cp qt_control_plane bash /app/infra/backup/backup.sh --db qticaret_cp \
  --recipients "$STATE/recipients.txt" --out "$STATE/backups/control-plane" > /dev/null; then
  echo "ok      qticaret_cp"
else
  echo "FAILED  qticaret_cp" >&2
  failed=$((failed + 1))
fi
unset PGPASSWORD

# Pruning: a backup is its manifest and the files of the same name. Kept:
# the last KEEP_DAYS days, and the first backup of each of the last
# KEEP_MONTHS months. Never the newest of a database, whatever its age.
"${C[@]}" exec -T -e KEEP_DAYS="$KEEP_DAYS" -e KEEP_MONTHS="$KEEP_MONTHS" control-plane bash -c '
  set -euo pipefail
  now=$(date -u +%s)
  for dir in /var/lib/qt-control-plane/backups/*/; do
    newest=$(ls -1 "$dir" | grep "\.manifest\.json$" | sort | tail -1 || true)
    declare -A first_of_month=()
    for m in $(ls -1 "$dir" | grep "\.manifest\.json$" | sort); do
      stamp=${m%.manifest.json}; stamp=${stamp##*-}
      month=${stamp:0:6}
      [ -n "${first_of_month[$month]:-}" ] || first_of_month[$month]=$m
    done
    for m in $(ls -1 "$dir" | grep "\.manifest\.json$"); do
      stamp=${m%.manifest.json}; stamp=${stamp##*-}
      day="${stamp:0:4}-${stamp:4:2}-${stamp:6:2}"
      age_days=$(( (now - $(date -u -d "$day" +%s)) / 86400 ))
      age_months=$(( age_days / 31 ))
      keep=0
      [ "$m" = "$newest" ] && keep=1
      [ "$age_days" -le "$KEEP_DAYS" ] && keep=1
      if [ "${first_of_month[${stamp:0:6}]}" = "$m" ] && [ "$age_months" -lt "$KEEP_MONTHS" ]; then keep=1; fi
      if [ "$keep" -eq 0 ]; then
        base=${m%.manifest.json}
        rm -f "$dir/$base.manifest.json" "$dir/$base.dump.age" "$dir/$base.files.tar.age"
        echo "pruned  $base"
      fi
    done
    unset first_of_month
  done'

if [ -n "${QT_OFFSITE_CMD:-}" ]; then
  # The volume's folder on this host, for the copy tool to read
  src=$(docker volume inspect -f '{{.Mountpoint}}' "${QT_STATE_VOLUME:-qt-control-plane-state}")
  "$QT_OFFSITE_CMD" "$src/backups" || { echo "FAILED  off-site copy" >&2; failed=$((failed + 1)); }
fi

[ "$failed" -eq 0 ] || { echo "$failed backup step(s) failed" >&2; exit 1; }
