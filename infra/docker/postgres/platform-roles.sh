#!/bin/sh
# The platform's own roles on the shared Postgres (compose.prod.yml, docs/08
# "Canlı sunucu"). Runs once on a fresh data directory (docker-entrypoint-
# initdb.d); on an existing one (a moved or restored server) run it again by
# hand, it only converges:
#
#   docker compose -f infra/docker/compose.prod.yml exec -u postgres postgres \
#     sh /docker-entrypoint-initdb.d/10-platform-roles.sh
#
# - qt_provisioner: the control plane's administrative login
#   (CP_DOCKER_PG_ADMIN_URL). Makes, limits, backs up and drops the shops'
#   databases and roles; not a superuser. Every role it makes is granted to
#   it (createrole_self_grant), which is what lets it own-through-membership
#   a shop's database and read it for pg_dump.
# - qt_control_plane: owns the control plane's database qticaret_cp.
# - qt_pgbouncer_auth: PgBouncer's auth_user. It can only call
#   pgbouncer.get_auth(), which answers a shop role's SCRAM verifier and
#   nothing else (no superuser, no platform role).
# - qt_watchdog: the watchdog's login (postgres/watchdog.sh). It can only
#   call watchdog.end_overruns(), which ends a shop runtime role's session
#   whose statement or idle transaction outran the platform's limits: a
#   session may lift its own statement_timeout (`SET`, even `ALTER ROLE
#   itself SET`), and PgBouncer's query_timeout drops the client but leaves
#   the query running on the server (docs/08 "Rol sınırları").
# - Nobody connects to `postgres` or `template1` unless granted.
#
# Passwords come from the Compose secrets, read inside psql: never on a
# command line (`ps`), never in pg_stat_statements.
set -eu

psql -X -v ON_ERROR_STOP=1 --username postgres --dbname postgres <<'SQL'
SET pg_stat_statements.track = 'none';
\set provisioner_pw `tr -d '\n' < /run/secrets/pg_provisioner_password`
\set control_plane_pw `tr -d '\n' < /run/secrets/pg_control_plane_password`
\set pgbouncer_pw `tr -d '\n' < /run/secrets/pgbouncer_auth_password`
\set watchdog_pw `tr -d '\n' < /run/secrets/pg_watchdog_password`
SELECT format('CREATE ROLE %I', r) FROM unnest(ARRAY['qt_provisioner', 'qt_control_plane', 'qt_pgbouncer_auth', 'qt_watchdog']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) \gexec

ALTER ROLE qt_provisioner LOGIN NOSUPERUSER CREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'provisioner_pw';
ALTER ROLE qt_provisioner SET createrole_self_grant = 'set, inherit';
ALTER ROLE qt_control_plane LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'control_plane_pw';
ALTER ROLE qt_pgbouncer_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 10 PASSWORD :'pgbouncer_pw';
ALTER ROLE qt_watchdog LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS
  CONNECTION LIMIT 2 PASSWORD :'watchdog_pw';
-- The 5 reserved slots (reserved_connections) are theirs: a shop that fills
-- max_connections never locks the platform out
GRANT pg_use_reserved_connections TO qt_provisioner, qt_control_plane, qt_pgbouncer_auth, qt_watchdog;

SELECT 'CREATE DATABASE qticaret_cp OWNER qt_control_plane TEMPLATE template0 ENCODING ''UTF8'''
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'qticaret_cp') \gexec
REVOKE ALL ON DATABASE qticaret_cp FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE qticaret_cp TO qt_control_plane;

REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE postgres TO qt_provisioner, qt_pgbouncer_auth, qt_watchdog;

CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

-- PgBouncer's lookup (auth_dbname = postgres). SECURITY DEFINER runs as
-- postgres; it answers only a shop's runtime role (qt_tenant_s<no>, login,
-- no superuser, no special attribute, member of nothing), so the platform's
-- roles, the superuser and a shop's owner role (qt_tenant_s<no>_owner, a
-- member of its runtime role) can never sign in through PgBouncer.
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA IF NOT EXISTS pgbouncer AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA pgbouncer FROM PUBLIC;
CREATE OR REPLACE FUNCTION pgbouncer.get_auth(p_usename text)
RETURNS TABLE (usename name, passwd text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
  SELECT a.rolname, a.rolpassword
  FROM pg_catalog.pg_authid AS a
  WHERE a.rolname = p_usename
    AND a.rolname ~ '^qt_tenant_s[0-9]+$'
    AND a.rolcanlogin
    AND NOT a.rolsuper AND NOT a.rolreplication AND NOT a.rolbypassrls
    AND NOT a.rolcreaterole AND NOT a.rolcreatedb
    AND (a.rolvaliduntil IS NULL OR a.rolvaliduntil > now())
    -- a shop role is a member of nothing: one wrongly granted another role
    -- does not sign in through PgBouncer
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m WHERE m.member = a.oid)
$$;
REVOKE ALL ON FUNCTION pgbouncer.get_auth(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA pgbouncer TO qt_pgbouncer_auth;
GRANT EXECUTE ON FUNCTION pgbouncer.get_auth(text) TO qt_pgbouncer_auth;

-- The watchdog (postgres/watchdog.sh calls it every few seconds). SECURITY
-- DEFINER runs as postgres, which may end any non-superuser session; the
-- caller sees the ended session's pid, role and reason only, never a
-- statement's text. Only a shop's runtime role (qt_tenant_s<no>): its owner
-- role's sessions are the migrations and commands, long on purpose. A
-- statement or idle limit below 10 s is taken as 10 s, a transaction limit
-- below 60 s as 60 s.
CREATE SCHEMA IF NOT EXISTS watchdog AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA watchdog FROM PUBLIC;
CREATE OR REPLACE FUNCTION watchdog.end_overruns(
  statement_seconds integer, idle_seconds integer, transaction_seconds integer)
RETURNS TABLE (ended_pid integer, shop_role name, reason text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  s record;
BEGIN
  FOR s IN
    SELECT a.pid, a.usename,
           CASE
             WHEN a.xact_start < now() - make_interval(secs => greatest(transaction_seconds, 60))
               THEN 'transaction'
             WHEN a.state LIKE 'idle in transaction%' THEN 'idle_in_transaction'
             ELSE 'statement'
           END AS why
    FROM pg_catalog.pg_stat_activity AS a
    WHERE a.backend_type = 'client backend'
      AND a.usename ~ '^qt_tenant_s[0-9]+$'
      AND a.state IS DISTINCT FROM 'idle'
      AND (
        -- A statement (also a protocol-level fastpath call) running too long
        (a.state NOT LIKE 'idle in transaction%'
          AND a.query_start < now() - make_interval(secs => greatest(statement_seconds, 10)))
        -- A transaction sitting idle too long
        OR (a.state LIKE 'idle in transaction%'
          AND a.state_change < now() - make_interval(secs => greatest(idle_seconds, 10)))
        -- A transaction kept open too long, however busy (one statement a minute)
        OR a.xact_start < now() - make_interval(secs => greatest(transaction_seconds, 60))
      )
  LOOP
    IF pg_catalog.pg_terminate_backend(s.pid) THEN
      ended_pid := s.pid;
      shop_role := s.usename;
      reason := s.why;
      RETURN NEXT;
    END IF;
  END LOOP;
END
$$;
REVOKE ALL ON FUNCTION watchdog.end_overruns(integer, integer, integer) FROM PUBLIC;
GRANT USAGE ON SCHEMA watchdog TO qt_watchdog;
GRANT EXECUTE ON FUNCTION watchdog.end_overruns(integer, integer, integer) TO qt_watchdog;
SQL
