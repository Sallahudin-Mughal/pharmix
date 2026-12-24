-- Apply as the database owner after Pharmix migrations and tenant isolation.
-- Set the password and enable LOGIN separately using a private connection.
CREATE ROLE pharmix_platform NOLOGIN NOINHERIT;
GRANT USAGE ON SCHEMA public TO pharmix_platform;

GRANT SELECT(id,name,slug,created_at,business_type) ON tenants TO pharmix_platform;
GRANT UPDATE (business_type, updated_at) ON tenants TO pharmix_platform;
GRANT SELECT(id,tenant_id,name,code,is_active) ON branches TO pharmix_platform;
GRANT SELECT(id,tenant_id) ON users TO pharmix_platform;
GRANT SELECT(id,tenant_id,branch_id) ON sales, stock_batches TO pharmix_platform;
GRANT SELECT(id,tenant_id,entity_type,action,created_at,"after"), INSERT ON audit_logs TO pharmix_platform;
GRANT SELECT,INSERT,DELETE ON platform_suspensions TO pharmix_platform;

CREATE POLICY platform_directory ON tenants FOR SELECT TO pharmix_platform USING (true);
CREATE POLICY platform_business_type_update ON tenants FOR UPDATE TO pharmix_platform USING (true) WITH CHECK (true);
CREATE POLICY platform_branch_summary ON branches FOR SELECT TO pharmix_platform USING (true);
CREATE POLICY platform_user_count ON users FOR SELECT TO pharmix_platform USING (true);
CREATE POLICY platform_sale_count ON sales FOR SELECT TO pharmix_platform USING (true);
CREATE POLICY platform_stock_count ON stock_batches FOR SELECT TO pharmix_platform USING (true);
CREATE POLICY platform_audit_read ON audit_logs FOR SELECT TO pharmix_platform
  USING (entity_type = 'Platform');
CREATE POLICY platform_audit_write ON audit_logs FOR INSERT TO pharmix_platform
  WITH CHECK (entity_type = 'Platform' AND actor_user_id IS NULL AND entity_id = tenant_id::text);
