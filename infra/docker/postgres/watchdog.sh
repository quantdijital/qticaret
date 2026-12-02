#!/bin/sh
# The shared Postgres's watchdog (compose.prod.yml `pg-watchdog`, docs/08
# "Rol sınırları"): every few seconds, ends a shop runtime role's session
# whose statement ran longer than PG_WATCHDOG_STATEMENT_SECONDS, whose
# transaction sat idle longer than PG_WATCHDOG_IDLE_TX_SECONDS or stayed open
# longer than PG_WATCHDOG_TRANSACTION_SECONDS. This is the
# limit a shop cannot lift: the role's statement_timeout is a default it may
# `SET` away, and PgBouncer's query_timeout drops the client while the query
# goes on running on the server. It signs in as qt_watchdog, which can only
# call watchdog.end_overruns() (postgres/platform-roles.sh); it logs the
# ended session's pid, role and reason, never a statement.
set -eu
umask 077

statement=${PG_WATCHDOG_STATEMENT_SECONDS:-60}
idle=${PG_WATCHDOG_IDLE_TX_SECONDS:-90}
transaction=${PG_WATCHDOG_TRANSACTION_SECONDS:-300}
every=${PG_WATCHDOG_INTERVAL_SECONDS:-5}
# Whole seconds in range, or no start (a value out of range would fail every check quietly)
within() {
  case $1 in '' | *[!0-9]*) return 1 ;; esac
  [ ${#1} -le 5 ] && [ "$1" -ge "$2" ] && [ "$1" -le "$3" ]
}
if ! within "$statement" 10 3600 || ! within "$idle" 10 3600 ||
  ! within "$transaction" 60 86400 || ! within "$every" 1 60; then
  echo "watchdog: limits out of range (statement/idle 10-3600, transaction 60-86400, interval 1-60)" >&2
  exit 64
fi

# The password in a 0600 file in tmpfs: never on a command line or in the environment
printf 'pg-data:5432:postgres:qt_watchdog:%s\n' "$(cat /run/secrets/pg_watchdog_password)" > /tmp/pgpass
export PGPASSFILE=/tmp/pgpass PGCONNECT_TIMEOUT=5 PGAPPNAME=qt-watchdog

echo "watchdog: statement ${statement}s, idle transaction ${idle}s, transaction ${transaction}s, every ${every}s"
failures=0
while :; do
  if ended=$(psql -X -q -At -h pg-data -U qt_watchdog -d postgres -v ON_ERROR_STOP=1 \
    -c "SELECT ended_pid, shop_role, reason FROM watchdog.end_overruns($statement, $idle, $transaction)" 2>&1); then
    failures=0
    # The healthcheck's mark: a check went through (compose.prod.yml)
    : > /tmp/ok
    if [ -n "$ended" ]; then
      printf '%s\n' "$ended" | while IFS='|' read -r pid role reason; do
        echo "watchdog: ended pid=$pid role=$role reason=$reason"
      done
    fi
  else
    # Loud; after a minute of failures the container exits and its restart shows in Docker
    failures=$((failures + 1))
    echo "watchdog: check failed ($failures)" >&2
    if [ $((failures * every)) -ge 60 ]; then
      exit 1
    fi
  fi
  sleep "$every"
done
