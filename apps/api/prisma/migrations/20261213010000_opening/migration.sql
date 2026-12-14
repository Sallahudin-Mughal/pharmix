ALTER TABLE stock_batches ALTER COLUMN item_id DROP NOT NULL;
CREATE TABLE platform_suspensions (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON platform_suspensions FROM PUBLIC;
DO $$
BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='pharma_app') THEN
  REVOKE ALL ON platform_suspensions FROM pharma_app;
  GRANT SELECT ON platform_suspensions TO pharma_app;
 END IF;
END $$;
CREATE UNIQUE INDEX one_opening_per_party ON ledger_entries(tenant_id,branch_id,party_type,party_id) WHERE type='OPENING';
CREATE INDEX opening_allocations ON payment_allocations(tenant_id,document_id);
