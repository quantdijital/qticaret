#!/bin/sh
# The shared Postgres's watchdog (compose.prod.yml `pg-watchdog`, docs/08
# "Rol sınırları"): every few seconds, ends a shop runtime role's session
# whose statement ran longer than PG_WATCHDOG_STATEMENT_SECONDS or whose
# transaction sat idle longer than PG_WATCHDOG_IDLE_TX_SECONDS. This is the
# limit a shop cannot lift: the role's statement_timeout is a default it may
# `SET` away, and PgBouncer's query_timeout drops the client while the query
# goes on running on the server. It signs in as qt_watchdog, which can only
# call watchdog.end_overruns() (postgres/platform-roles.sh); it logs the
# ended session's pid, role and reason, never a statement.
set -eu
umask 077

statement=${PG_WATCHDOG_STATEMENT_SECONDS:-60}
idle=${PG_WATCHDOG_IDLE_TX_SECONDS:-90}
every=${PG_WATCHDOG_INTERVAL_SECONDS:-5}
for value in "$statement" "$idle" "$every"; do
  case $value in
    '' | *[!0-9]*) echo "watchdog: limits must be whole seconds" >&2; exit 64 ;;
  esac
done

# The password in a 0600 file in tmpfs: never on a command line or in the environment
printf 'pg-data:5432:postgres:qt_watchdog:%s\n' "$(cat /run/secrets/pg_watchdog_password)" > /tmp/pgpass
export PGPASSFILE=/tmp/pgpass PGCONNECT_TIMEOUT=5 PGAPPNAME=qt-watchdog

echo "watchdog: statement ${statement}s, idle transaction ${idle}s, every ${every}s"
while :; do
  if ended=$(psql -X -q -At -h pg-data -U qt_watchdog -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT ended_pid, shop_role, reason FROM watchdog.end_overruns($statement, $idle)" 2>&1); then
    if [ -n "$ended" ]; then
      printf '%s\n' "$ended" | while IFS='|' read -r pid role reason; do
        echo "watchdog: ended pid=$pid role=$role reason=$reason"
      done
    fi
  else
    # A failed check is loud but never fatal: the next round tries again
    echo "watchdog: check failed" >&2
  fi
  sleep "$every"
done
