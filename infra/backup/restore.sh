#!/usr/bin/env bash
# A tenant's backup back into a database (F15.5, docs/runbooks/yedek-ve-geri-yukleme.md).
#
#   restore.sh --manifest <file> --identity <file> --target-db <database>
#              [--role <shop role>] [--files-to <dir>] [--strict]
#
# 1. Each encrypted file is checked against the manifest's sha256 first.
# 2. The target database is made if missing; one that already holds tables
#    is refused, so a restore never writes over a live shop.
# 3. The dump is decrypted as it is read into pg_restore: the plain dump
#    never touches the disk.
# 4. Every table's rows are counted against the manifest. A missing table
#    fails the restore; a count that differs is a warning (a busy shop was
#    written to while the backup ran), a failure with --strict.
# 5. With --files-to, the files go into that directory (empty or new).
#
# --role: the shop's own role (qt_tenant_s<no>). The restore then runs as it
# (pg_restore --role, a SET ROLE after signing in): the shop's objects are
# its own, and nothing the dump holds (a default, a check, an index
# expression calling a shop function) ever runs with the administrative
# login's rights (security review 2026-11-30 M5). The database must exist,
# owned by that role (the provisioner makes both); a restore under the
# administrative login without --role is for a developer's machine only.
#
# The identity is the age secret key, kept offline (the runbook says where);
# Postgres is reached as backup.sh reaches it (libpq variables, PG_EXEC).
set -euo pipefail

usage() {
  echo "usage: $0 --manifest <file> --identity <file> --target-db <database> [--role <role>] [--files-to <dir>] [--strict]" >&2
  exit 2
}

manifest="" identity="" target="" role="" files_to="" strict=0
while [ $# -gt 0 ]; do
  case "$1" in
    --manifest) manifest="${2:-}"; shift 2 ;;
    --identity) identity="${2:-}"; shift 2 ;;
    --target-db) target="${2:-}"; shift 2 ;;
    --role) role="${2:-}"; shift 2 ;;
    --files-to) files_to="${2:-}"; shift 2 ;;
    --strict) strict=1; shift ;;
    *) usage ;;
  esac
done
[ -n "$manifest" ] && [ -n "$identity" ] && [ -n "$target" ] || usage
[ -r "$manifest" ] || { echo "manifest not readable: $manifest" >&2; exit 2; }
[ -r "$identity" ] || { echo "identity not readable: $identity" >&2; exit 2; }
# Quoted as an identifier below; anything else is a mistake. Never a system
# database: one restored into template1 would seed every database made after
[[ "$target" =~ ^[A-Za-z0-9_-]{1,63}$ ]] || { echo "not a database name: $target" >&2; exit 2; }
case "$target" in
  postgres | template0 | template1) echo "not into a system database: $target" >&2; exit 2 ;;
esac
[ -z "$role" ] || [[ "$role" =~ ^[A-Za-z0-9_]{1,63}$ ]] || { echo "not a role name: $role" >&2; exit 2; }
command -v age > /dev/null || { echo "age is not installed" >&2; exit 2; }

# PG_EXEC is split into words on purpose: a command and its arguments
# shellcheck disable=SC2086
pg() { if [ -n "${PG_EXEC:-}" ]; then ${PG_EXEC} "$@"; else "$@"; fi; }
sha() {
  if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi | cut -d' ' -f1
}

# What it restores (the shop's files, invoices among them) is for no one else
umask 077

dir=$(dirname "$manifest")
# The manifest is backup.sh's: one entry per line, in its own layout
entry() { sed -n "s/.*\"$1\": {\"file\": \"\\([^\"]*\\)\", \"sha256\": \"\\([0-9a-f]*\\)\".*/\\$2/p" "$manifest"; }
dump=$(entry dump 1)
[ -n "$dump" ] || { echo "no dump named in $manifest" >&2; exit 2; }
files=$(entry files 1)
# A name the backup made, never a path: the manifest sits in a store others may write to
[[ "$dump" =~ ^[A-Za-z0-9._-]+\.dump\.age$ ]] || { echo "not a dump file name: $dump" >&2; exit 2; }
[ -z "$files" ] || [[ "$files" =~ ^[A-Za-z0-9._-]+\.files\.tar\.age$ ]] \
  || { echo "not a files archive name: $files" >&2; exit 2; }

check() {
  local file="$1" want="$2"
  [ -r "$dir/$file" ] || { echo "missing: $dir/$file" >&2; exit 1; }
  [ "$(sha "$dir/$file")" = "$want" ] || { echo "sha256 differs, not restoring: $file" >&2; exit 1; }
}
check "$dump" "$(entry dump 2)"
[ -z "$files" ] || check "$files" "$(entry files 2)"
if [ -n "$files_to" ]; then
  [ -n "$files" ] || { echo "this backup holds no files" >&2; exit 2; }
  if [ -d "$files_to" ] && [ -n "$(ls -A "$files_to")" ]; then
    echo "not empty, not restoring files into it: $files_to" >&2
    exit 1
  fi
fi

# The key must open the backup before anything is made: age refuses a
# file not encrypted to it before giving out a byte
opens=$(set +o pipefail; age --decrypt --identity "$identity" "$dir/$dump" 2> /dev/null | head -c 1 | wc -c | tr -d ' ')
[ "$opens" = "1" ] || { echo "this identity does not open $dump" >&2; exit 1; }

started=$(date -u +%s)
exists=$(pg psql -X -At -d postgres -c "select 1 from pg_database where datname = '$target'")
if [ -z "$exists" ] && [ -n "$role" ]; then
  echo "$target does not exist: make the shop's database and role first (provisioner), then restore" >&2
  exit 1
elif [ -z "$exists" ]; then
  pg psql -X -q -v ON_ERROR_STOP=1 -d postgres -c "create database \"$target\" template template0"
else
  tables=$(pg psql -X -At -d "$target" -c \
    "select count(*) from information_schema.tables where table_schema = 'public'")
  [ "$tables" = "0" ] || { echo "$target already holds $tables tables; restore into an empty database" >&2; exit 1; }
fi

as_role=()
[ -z "$role" ] || as_role=(--role="$role")
age --decrypt --identity "$identity" "$dir/$dump" \
  | pg pg_restore --no-owner --no-acl --exit-on-error "${as_role[@]}" --dbname="$target"

# The manifest's counts against the restored ones, in the database itself
# (psql reads JSON; no other tool needed). The manifest goes in as a
# variable (`-v`), never inside a command: psql parses no part of it, and
# `:'manifest'` quotes it as a literal
report=$(pg psql -X -At -F ' ' -v ON_ERROR_STOP=1 -v manifest="$(cat "$manifest")" -d "$target" <<'SQL'
with wanted as (
  select key as table_name, value::bigint as rows
  from json_each_text((:'manifest')::json -> 'rows')
), restored as (
  select table_name,
    (xpath('/row/c/text()', query_to_xml(
      format('select count(*) as c from %I.%I', table_schema, table_name),
      false, true, '')))[1]::text::bigint as rows
  from information_schema.tables
  where table_schema = 'public' and table_type = 'BASE TABLE'
)
select case
    when r.table_name is null then 'missing'
    when r.rows <> w.rows then 'differs'
    else 'same' end,
  w.table_name, w.rows, coalesce(r.rows, -1)
from wanted w left join restored r using (table_name)
order by 1, 2;
SQL
)

missing=$(grep -c '^missing ' <<< "$report" || true)
differs=$(grep -c '^differs ' <<< "$report" || true)
same=$(grep -c '^same ' <<< "$report" || true)
grep -E '^(missing|differs) ' <<< "$report" | sed 's/^/  /' >&2 || true

if [ -n "$files_to" ]; then
  mkdir -p "$files_to"
  # Owned by whoever restores, with no permissions the archive brings along
  age --decrypt --identity "$identity" "$dir/$files" \
    | tar --no-same-owner --no-same-permissions -C "$files_to" -xf -
fi

echo "restored into $target in $(( $(date -u +%s) - started ))s: $same tables match, $differs differ, $missing missing"
if [ "$missing" -gt 0 ] || { [ "$strict" -eq 1 ] && [ "$differs" -gt 0 ]; }; then
  exit 1
fi
