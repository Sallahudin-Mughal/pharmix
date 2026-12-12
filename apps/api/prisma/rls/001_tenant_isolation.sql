/**
 * Enables PostgreSQL row-level security on every tenant table (D10).
 *
 * Run only after Phase 2 wires the tenant context, otherwise `pharma_app`
 * queries return zero rows by design:
 *
 *   pnpm db:rls
 *
 * All statements are idempotent, so re-running is safe. Tenant key is read from
 * `app.tenant_id` (set per transaction by the Prisma extension) and compared as
 * text so a missing setting yields no rows instead of an error.
 */

-- tenants: the tenant's own row is keyed by id, not tenant_id.
ALTER TABLE "tenants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON "tenants";
CREATE POLICY tenant_isolation ON "tenants"
  USING (id::text = current_setting('app.tenant_id', true))
  WITH CHECK (id::text = current_setting('app.tenant_id', true));

-- Every other tenant table uses the standard tenant_id column.
-- `tenant_directory` is intentionally excluded: login needs the slug lookup
-- before a tenant context exists, and the table holds no personal data.
DO $$
DECLARE
  target text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'users',
    'refresh_tokens',
    'audit_logs',
    'password_reset_tokens',
    'branches',
    'user_branch_access',
    'feature_flags',
    'document_sequences',
    'user_invites'
  ]
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', target);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', target);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I
         USING (tenant_id::text = current_setting(''app.tenant_id'', true))
         WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'', true))',
      target
    );
  END LOOP;
END $$;

-- Least privilege for the runtime role, only if it has been created
-- (see README). Migrations run as pharma_owner, never as pharma_app.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_app') THEN
    GRANT USAGE ON SCHEMA public TO pharma_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO pharma_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pharma_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pharma_app;
    RAISE NOTICE 'Granted pharma_app privileges';
  ELSE
    RAISE NOTICE 'Role pharma_app not found — skipping grants';
  END IF;
END $$;
