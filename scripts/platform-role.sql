-- Run once with psql as a cluster administrator in the Pharmix database after migrations.
\set ON_ERROR_STOP on
BEGIN;
CREATE ROLE pharmix_platform LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT BYPASSRLS;
GRANT CONNECT ON DATABASE :"DBNAME" TO pharmix_platform;
GRANT USAGE ON SCHEMA public TO pharmix_platform;
GRANT SELECT(id,name,slug,created_at,business_type) ON tenants TO pharmix_platform;
GRANT UPDATE (business_type, updated_at) ON tenants TO pharmix_platform;
GRANT SELECT(id,tenant_id,name,code,is_active) ON branches TO pharmix_platform;
GRANT SELECT(id,tenant_id) ON users TO pharmix_platform;
GRANT SELECT(id,tenant_id,branch_id) ON sales, stock_batches TO pharmix_platform;
GRANT SELECT(id,tenant_id,entity_type,action,created_at,"after"), INSERT ON audit_logs TO pharmix_platform;
GRANT SELECT,INSERT,DELETE ON platform_suspensions TO pharmix_platform;
COMMIT;
\password pharmix_platform
