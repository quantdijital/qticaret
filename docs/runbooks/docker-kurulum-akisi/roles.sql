SELECT format('CREATE ROLE %I', r) FROM unnest(ARRAY['qt_provisioner', 'qt_control_plane', 'qt_pgbouncer_auth']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) \gexec
ALTER ROLE qt_provisioner LOGIN NOSUPERUSER CREATEDB CREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'provisioner_pw';
ALTER ROLE qt_provisioner SET createrole_self_grant = 'set, inherit';
ALTER ROLE qt_control_plane LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'control_plane_pw';
ALTER ROLE qt_pgbouncer_auth LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 10 PASSWORD :'pgbouncer_pw';
SELECT 'CREATE DATABASE qticaret_cp OWNER qt_control_plane TEMPLATE template0 ENCODING ''UTF8''' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'qticaret_cp') \gexec
REVOKE ALL ON DATABASE qticaret_cp FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE qticaret_cp TO qt_control_plane;
REVOKE CONNECT ON DATABASE postgres FROM PUBLIC;
REVOKE CONNECT ON DATABASE template1 FROM PUBLIC;
GRANT CONNECT ON DATABASE postgres TO qt_provisioner, qt_pgbouncer_auth;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA IF NOT EXISTS pgbouncer AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA pgbouncer FROM PUBLIC;
CREATE OR REPLACE FUNCTION pgbouncer.get_auth(p_usename text)
RETURNS TABLE (usename name, passwd text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
  SELECT a.rolname, a.rolpassword FROM pg_catalog.pg_authid AS a
  WHERE a.rolname = p_usename AND a.rolname LIKE 'qt\_tenant\_%' AND a.rolcanlogin
    AND NOT a.rolsuper AND NOT a.rolreplication AND NOT a.rolbypassrls AND NOT a.rolcreaterole AND NOT a.rolcreatedb
    AND (a.rolvaliduntil IS NULL OR a.rolvaliduntil > now())
    AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members AS m WHERE m.member = a.oid)
$$;
REVOKE ALL ON FUNCTION pgbouncer.get_auth(text) FROM PUBLIC;
GRANT USAGE ON SCHEMA pgbouncer TO qt_pgbouncer_auth;
GRANT EXECUTE ON FUNCTION pgbouncer.get_auth(text) TO qt_pgbouncer_auth;
