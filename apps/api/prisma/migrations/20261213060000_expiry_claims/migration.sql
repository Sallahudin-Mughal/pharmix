BEGIN;
ALTER TABLE sale_returns ALTER COLUMN shift_id DROP NOT NULL;
CREATE TABLE expiry_claims (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 return_id uuid NOT NULL UNIQUE REFERENCES sale_returns(id) ON DELETE CASCADE,
 supplier_id uuid NOT NULL REFERENCES suppliers(id) DEFERRABLE INITIALLY DEFERRED,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','SETTLED')),
 requested_paisa bigint NOT NULL CHECK (requested_paisa>0),
 settled_paisa bigint CHECK (settled_paisa>=0),
 settlement_reference text,
 created_at timestamptz NOT NULL DEFAULT now(),
 approved_at timestamptz,
 settled_at timestamptz,
 CHECK ((status='SETTLED')=(settled_at IS NOT NULL AND settled_paisa IS NOT NULL AND settlement_reference IS NOT NULL))
);
CREATE INDEX expiry_claims_tenant ON expiry_claims(tenant_id,created_at);
ALTER TABLE expiry_claims ENABLE ROW LEVEL SECURITY;
ALTER TABLE expiry_claims FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON expiry_claims USING (tenant_id::text=current_setting('app.tenant_id',true))
 WITH CHECK (tenant_id::text=current_setting('app.tenant_id',true));
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='pharma_app') THEN
  GRANT SELECT,INSERT,UPDATE ON expiry_claims TO pharma_app;
 END IF;
END $$;
COMMIT;
