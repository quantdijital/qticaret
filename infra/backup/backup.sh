#!/usr/bin/env bash
# A tenant's encrypted backup (F15.5, docs/runbooks/yedek-ve-geri-yukleme.md).
#
#   backup.sh --db <database> --recipients <file> --out <dir> [--files <dir>]
#             [--lock-wait <seconds>]
#
# --lock-wait (or BACKUP_LOCK_WAIT_SECONDS; default 60): how long the backup
# waits for a table another session holds locked (a migration, a long
# transaction). Past it the backup fails, says why and keeps nothing,
# instead of waiting for as long as the lock lasts (a shop's closing waits
# on its final backup).
#
# Writes into <dir>, named <database>-<UTC time>:
#   .dump.age        the database (pg_dump custom format), encrypted to the
#                    recipients' age public keys while it is read: the
#                    plain dump never touches the disk
#   .files.tar.age   with --files: that directory, the same way
#   (each written as `<file>.part` first, renamed once whole; the manifest last)
#   .manifest.json   in the clear, no personal data: what was taken, when,
#                    each encrypted file's sha256 and every table's row count
#                    (restore.sh checks the restored copy against them)
#
# Postgres is reached the usual libpq way (PGHOST, PGPORT, PGUSER,
# PGPASSFILE); PG_EXEC, if set, runs pg_dump and psql through a prefix, as
# `docker exec -i -e PGUSER=postgres <container>` does in development.
# Only public keys are needed here: the key that opens a backup is never
# on the machine that makes one.
set -euo pipefail

usage() {
  echo "usage: $0 --db <database> --recipients <file> --out <dir> [--files <dir>] [--lock-wait <seconds>]" >&2
  exit 2
}

db="" recipients="" out="" files="" lock_wait="${BACKUP_LOCK_WAIT_SECONDS:-60}"
while [ $# -gt 0 ]; do
  case "$1" in
    --db) db="${2:-}"; shift 2 ;;
    --recipients) recipients="${2:-}"; shift 2 ;;
    --out) out="${2:-}"; shift 2 ;;
    --files) files="${2:-}"; shift 2 ;;
    --lock-wait) lock_wait="${2:-}"; shift 2 ;;
    *) usage ;;
  esac
done
[ -n "$db" ] && [ -n "$recipients" ] && [ -n "$out" ] || usage
# A plain name: it goes into file names, the manifest and psql's -d (where
# anything with "=" would read as a connection string)
[[ "$db" =~ ^[A-Za-z0-9_-]{1,63}$ ]] || { echo "not a database name: $db" >&2; exit 2; }
[ -r "$recipients" ] || { echo "recipients file not readable: $recipients" >&2; exit 2; }
grep -q '^age1' "$recipients" || { echo "no age public key (age1...) in $recipients" >&2; exit 2; }
if grep -q 'AGE-SECRET-KEY' "$recipients"; then
  echo "$recipients holds a secret key; only public keys belong on this machine" >&2
  exit 2
fi
[ -z "$files" ] || [ -d "$files" ] || { echo "not a directory: $files" >&2; exit 2; }
[[ "$lock_wait" =~ ^[1-9][0-9]{0,4}$ ]] || { echo "--lock-wait must be whole seconds (1-99999): $lock_wait" >&2; exit 2; }
command -v age > /dev/null || { echo "age is not installed" >&2; exit 2; }

# PG_EXEC is split into words on purpose: a command and its arguments
# shellcheck disable=SC2086
pg() { if [ -n "${PG_EXEC:-}" ]; then ${PG_EXEC} "$@"; else "$@"; fi; }

umask 077
mkdir -p "$out"
name="$db-$(date -u +%Y%m%dT%H%M%SZ)"
taken_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
started=$(date -u +%s)

# A backup that failed halfway is no backup: nothing of it is left behind.
# Each file is written as `.part` and renamed only once whole, the manifest
# last: a backup with a manifest is complete; a `.part` is a crash's leftover
discard() {
  rm -f "$out/$name.dump.age" "$out/$name.files.tar.age" "$out/$name.manifest.json" \
    "$out/$name.dump.age.part" "$out/$name.files.tar.age.part" "$out/$name.manifest.json.part"
}
trap 'discard; exit 1' ERR INT TERM

# Row counts first: a quiet database's counts match the dump exactly; a
# busy one's may differ by what was written meanwhile (restore.sh warns)
# The step's own error line comes first (psql's or pg_dump's); this says what it most
# likely means and that nothing was kept
failed() {
  echo "backup of $db failed at $1: a table locked longer than ${lock_wait}s (a migration or a long transaction), or the error above; nothing was kept, try again later" >&2
  discard
  exit 1
}

# Each count waits for a table's lock no longer than the dump would
counts=$(pg psql -X -q -At -v ON_ERROR_STOP=1 -d "$db" -c "SET lock_timeout = '${lock_wait}s'" -c "
  select coalesce(json_object_agg(table_name, rows order by table_name), '{}')
  from (
    select table_name,
      (xpath('/row/c/text()', query_to_xml(
        format('select count(*) as c from %I.%I', table_schema, table_name),
        false, true, '')))[1]::text::bigint as rows
    from information_schema.tables
    where table_schema = 'public' and table_type = 'BASE TABLE'
  ) t") || failed "the row counts"
server=$(pg psql -X -At -d "$db" -c "show server_version")

pg pg_dump --format=custom --no-owner --no-acl --lock-wait-timeout="${lock_wait}s" --dbname="$db" \
  | age --encrypt --recipients-file "$recipients" --output "$out/$name.dump.age.part" \
  || failed "the dump"
mv "$out/$name.dump.age.part" "$out/$name.dump.age"

if [ -n "$files" ]; then
  tar -C "$files" -cf - . \
    | age --encrypt --recipients-file "$recipients" --output "$out/$name.files.tar.age.part"
  mv "$out/$name.files.tar.age.part" "$out/$name.files.tar.age"
fi

sha() {
  if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}
size() { wc -c < "$1" | tr -d ' '; }
dump_entry="{\"file\": \"$name.dump.age\", \"sha256\": \"$(sha "$out/$name.dump.age")\", \"bytes\": $(size "$out/$name.dump.age")}"
files_entry="null"
if [ -n "$files" ]; then
  files_entry="{\"file\": \"$name.files.tar.age\", \"sha256\": \"$(sha "$out/$name.files.tar.age")\", \"bytes\": $(size "$out/$name.files.tar.age")}"
fi

cat > "$out/$name.manifest.json.part" <<JSON
{
  "database": "$db",
  "taken_at": "$taken_at",
  "seconds": $(( $(date -u +%s) - started )),
  "postgres": "$server",
  "dump": $dump_entry,
  "files": $files_entry,
  "rows": $counts
}
JSON
mv "$out/$name.manifest.json.part" "$out/$name.manifest.json"

echo "$out/$name.manifest.json"
