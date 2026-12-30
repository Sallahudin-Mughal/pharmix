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
    'price_lists', 'price_list_items', 'schemes', 'scheme_items',
    'customers', 'shifts', 'sale_returns', 'expiry_claims', 'prescriptions',
    'sales', 'sale_items', 'sale_taxes', 'sale_payments', 'held_bills',
    'stock_adjustments', 'reorder_levels', 'stock_exceptions',
    'branches',
    'user_branch_access',
    'feature_flags',
    'document_sequences',
    'user_invites', 'manufacturers', 'categories', 'tax_categories',
    'medicines', 'medicine_units', 'tax_rules',
    'suppliers', 'purchase_orders', 'purchase_order_items', 'grns', 'grn_items', 'stock_batches', 'stock_movements', 'purchase_returns', 'ledger_entries', 'payments', 'payment_allocations'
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
    REVOKE INSERT, UPDATE, DELETE ON global_medicines FROM pharma_app;
    REVOKE INSERT, UPDATE, DELETE ON platform_suspensions, customer_types FROM pharma_app;
    REVOKE UPDATE, DELETE ON ledger_entries, stock_movements, payment_allocations, payments FROM pharma_app;
    -- Cheque clearing must leave the payment amount and other fields immutable.
    GRANT UPDATE (cheque_cleared_at) ON public.payments TO pharma_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO pharma_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO pharma_app;
    RAISE NOTICE 'Granted pharma_app privileges';
  ELSE
    RAISE NOTICE 'Role pharma_app not found — skipping grants';
  END IF;
END $$;
