CREATE TABLE customers (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  phone text NOT NULL,
  ntn text NOT NULL,
  strn text NOT NULL,
  filer_status text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX customers_scope ON customers (tenant_id, name);
CREATE TABLE shifts (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  cashier_id uuid NOT NULL,
  opened_at timestamptz(6) NOT NULL DEFAULT now(),
  closed_at timestamptz(6),
  opening_paisa bigint NOT NULL,
  counted_paisa bigint,
  expected_paisa bigint,
  report jsonb
);
CREATE INDEX shifts_scope ON shifts (tenant_id, branch_id, cashier_id);
CREATE TABLE sale_returns (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  request_id uuid NOT NULL,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id),
  shift_id uuid NOT NULL REFERENCES shifts(id),
  branch_id uuid NOT NULL REFERENCES branches(id),
  cashier_id uuid NOT NULL,
  number text NOT NULL,
  fiscal_year text NOT NULL,
  quantity integer NOT NULL,
  amount_paisa bigint NOT NULL,
  cost_total_paisa bigint NOT NULL,
  tax_paisa bigint NOT NULL,
  refund_paisa bigint NOT NULL,
  method text NOT NULL,
  reason text NOT NULL,
  created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX sale_returns_scope ON sale_returns (tenant_id, sale_id);
CREATE TABLE prescriptions (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  created_at timestamptz(6) NOT NULL DEFAULT now()
);
CREATE INDEX prescriptions_scope ON prescriptions (tenant_id, sale_id);
ALTER TABLE sales ADD COLUMN customer_id uuid REFERENCES customers(id),
  ADD COLUMN shift_id uuid REFERENCES shifts(id),
  ADD COLUMN paid_paisa bigint,
  ADD COLUMN returned_paisa bigint NOT NULL DEFAULT 0,
  ADD COLUMN status text NOT NULL DEFAULT 'PAID';
ALTER TABLE payments ADD COLUMN shift_id uuid REFERENCES shifts(id),
  ADD COLUMN request_id uuid;
CREATE UNIQUE INDEX one_active_shift ON shifts(tenant_id,branch_id,cashier_id) WHERE closed_at IS NULL;
CREATE UNIQUE INDEX return_request ON sale_returns(tenant_id, request_id);
CREATE UNIQUE INDEX recovery_request ON payments(tenant_id, request_id) WHERE request_id IS NOT NULL;
CREATE INDEX sales_customer ON sales(tenant_id, branch_id, customer_id);
CREATE INDEX sales_shift ON sales(tenant_id, shift_id);
ALTER TABLE sale_returns ADD CHECK(quantity>0 AND amount_paisa>=0 AND refund_paisa BETWEEN 0 AND amount_paisa);
ALTER TABLE sales ADD CHECK(returned_paisa BETWEEN 0 AND total_paisa AND (paid_paisa IS NULL OR paid_paisa BETWEEN 0 AND total_paisa-returned_paisa));
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['customers','shifts','sale_returns','prescriptions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id::text=current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id::text=current_setting(''app.tenant_id'',true))',t);
 END LOOP;
END $$;
