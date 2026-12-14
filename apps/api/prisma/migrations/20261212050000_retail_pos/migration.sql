CREATE TABLE sales (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  cashier_id uuid NOT NULL,
  request_id uuid NOT NULL,
  number text NOT NULL,
  fiscal_year text NOT NULL,
  sale_type text NOT NULL,
  buyer_type text NOT NULL,
  subtotal_paisa bigint NOT NULL,
  discount_paisa bigint NOT NULL,
  tax_paisa bigint NOT NULL,
  round_off_paisa bigint NOT NULL,
  total_paisa bigint NOT NULL,
  fbr_invoice_no text,
  fbr_status text NOT NULL,
  is_offline boolean NOT NULL,
  fbr_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tenant_id,request_id)
);
CREATE INDEX sales_scope ON sales (tenant_id,branch_id);

CREATE TABLE sale_items (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  medicine_id uuid NOT NULL REFERENCES medicines(id),
  batch_id uuid NOT NULL REFERENCES stock_batches(id),
  label text NOT NULL,
  batch_no text NOT NULL,
  expiry date NOT NULL,
  unit text NOT NULL,
  factor integer NOT NULL,
  quantity integer NOT NULL,
  unit_price_paisa bigint NOT NULL,
  discount_paisa bigint NOT NULL,
  bill_discount_paisa bigint NOT NULL,
  tax_rate_bps integer NOT NULL,
  tax_paisa bigint NOT NULL,
  line_total_paisa bigint NOT NULL,
  cost_total_paisa bigint NOT NULL,
  mrp_paisa bigint NOT NULL,
  pack_size integer NOT NULL,
  hs_code text,
  price_list_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_items_scope ON sale_items (tenant_id,sale_id);

CREATE TABLE sale_taxes (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  sale_item_id uuid NOT NULL REFERENCES sale_items(id) ON DELETE CASCADE,
  code text NOT NULL,
  rate_bps integer NOT NULL,
  base_paisa bigint NOT NULL,
  amount_paisa bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_taxes_scope ON sale_taxes (tenant_id,sale_id);

CREATE TABLE sale_payments (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  sale_id uuid NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  method text NOT NULL,
  amount_paisa bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sale_payments_scope ON sale_payments (tenant_id,sale_id);

CREATE TABLE held_bills (
  id uuid NOT NULL PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES branches(id),
  cashier_id uuid NOT NULL,
  cart jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX held_bills_scope ON held_bills (tenant_id,branch_id);

DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sales', 'sale_items', 'sale_taxes', 'sale_payments', 'held_bills'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id::text=current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id::text=current_setting(''app.tenant_id'',true))',t);
 END LOOP;
END $$;
ALTER TABLE sale_items ADD CHECK (quantity>0 AND factor>0 AND pack_size>0 AND line_total_paisa>=0);
ALTER TABLE sale_payments ADD CHECK (amount_paisa>0);
ALTER TABLE sales ADD CHECK (total_paisa>=0 AND total_paisa=subtotal_paisa-discount_paisa+tax_paisa+round_off_paisa);
