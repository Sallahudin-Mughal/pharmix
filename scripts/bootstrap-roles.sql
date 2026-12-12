-- Creates the two database roles from D10 on an EXISTING PostgreSQL server.
--
-- Prefer `scripts/local-db.ps1`, which runs an isolated cluster on port 5433 and
-- cannot affect other projects. Use this file only when you deliberately want
-- Pharmix inside a shared cluster.
--
-- Safety: this script only creates missing roles/database. If a role or database
-- with these names already exists but was not created by Pharmix (marker comment),
-- it aborts instead of changing another project's password or data.
--
--   psql -U postgres -h localhost -v owner_password=change_me -v app_password=change_me -f scripts/bootstrap-roles.sql
--
-- `scripts/bootstrap-db.ps1` runs this file for you.

\set ON_ERROR_STOP on

DO $guard$
DECLARE
  marker constant text := 'pharmix: managed by scripts/bootstrap-db.ps1';
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_roles
    WHERE rolname IN ('pharma_owner', 'pharma_app')
      AND coalesce(shobj_description(oid, 'pg_authid'), '') <> marker
  ) THEN
    RAISE EXCEPTION
      'Refusing to continue: pharma_owner/pharma_app already exist and were not created by Pharmix.';
  END IF;
END
$guard$;

SELECT format('CREATE ROLE pharma_owner LOGIN PASSWORD %L', :'owner_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_owner')
\gexec

SELECT format('ALTER ROLE pharma_owner WITH LOGIN PASSWORD %L', :'owner_password')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_owner')
\gexec

SELECT format('CREATE ROLE pharma_app LOGIN PASSWORD %L', :'app_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_app')
\gexec

SELECT format('ALTER ROLE pharma_app WITH LOGIN PASSWORD %L', :'app_password')
WHERE EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_app')
\gexec

-- The runtime role must never be able to bypass row-level security.
ALTER ROLE pharma_owner NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE pharma_app NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;

COMMENT ON ROLE pharma_owner IS 'pharmix: managed by scripts/bootstrap-db.ps1';
COMMENT ON ROLE pharma_app IS 'pharmix: managed by scripts/bootstrap-db.ps1';

DO $guard$
DECLARE
  marker constant text := 'pharmix: managed by scripts/bootstrap-db.ps1';
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_database
    WHERE datname = 'pharmix'
      AND coalesce(shobj_description(oid, 'pg_database'), '') <> marker
  ) THEN
    RAISE EXCEPTION
      'Refusing to continue: database pharmix exists and was not created by Pharmix.';
  END IF;
END
$guard$;

SELECT 'CREATE DATABASE pharmix OWNER pharma_owner'
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'pharmix')
\gexec

\connect pharmix

COMMENT ON DATABASE pharmix IS 'pharmix: managed by scripts/bootstrap-db.ps1';

REVOKE ALL ON DATABASE pharmix FROM PUBLIC;
GRANT CONNECT, TEMPORARY ON DATABASE pharmix TO pharma_owner;
GRANT CONNECT ON DATABASE pharmix TO pharma_app;
GRANT USAGE ON SCHEMA public TO pharma_app;

ALTER DEFAULT PRIVILEGES FOR ROLE pharma_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pharma_app;
ALTER DEFAULT PRIVILEGES FOR ROLE pharma_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO pharma_app;

\echo 'Roles and database are ready.'
