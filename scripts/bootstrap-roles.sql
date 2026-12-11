-- Creates the two database roles from D10.
-- Run as a PostgreSQL superuser (the installer's `postgres` account):
--
--   psql -U postgres -h localhost -v owner_password=change_me -v app_password=change_me -f scripts/bootstrap-roles.sql
--   psql -U postgres -h localhost -c "CREATE DATABASE pharmix OWNER pharma_owner"
--
-- `scripts/bootstrap-db.ps1` runs all of this for you.

\set ON_ERROR_STOP on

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
ALTER ROLE pharma_app NOBYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE;

SELECT format('CREATE DATABASE pharmix OWNER pharma_owner')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = 'pharmix')
\gexec

\connect pharmix

GRANT CONNECT ON DATABASE pharmix TO pharma_app;
GRANT USAGE ON SCHEMA public TO pharma_app;

\echo 'Roles and database are ready.'
