CREATE TABLE suppliers (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL,
  ntn TEXT NOT NULL,
  strn TEXT NOT NULL,
  terms_days INTEGER NOT NULL,
  archived BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX suppliers_lookup ON suppliers (tenant_id);

CREATE TABLE purchase_orders (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  number TEXT NOT NULL,
  fiscal_year TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX purchase_orders_lookup ON purchase_orders (tenant_id,branch_id);

CREATE TABLE purchase_order_items (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  medicine_id UUID NOT NULL REFERENCES medicines(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  label TEXT NOT NULL,
  packs INTEGER NOT NULL,
  pack_size INTEGER NOT NULL,
  pack_cost_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX purchase_order_items_lookup ON purchase_order_items (tenant_id,order_id);

CREATE TABLE grns (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  order_id UUID REFERENCES purchase_orders(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  number TEXT NOT NULL,
  fiscal_year TEXT NOT NULL,
  total_paisa BIGINT NOT NULL,
  paid_paisa BIGINT NOT NULL,
  returned_paisa BIGINT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX grns_lookup ON grns (tenant_id,branch_id,order_id);

CREATE TABLE grn_items (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  grn_id UUID NOT NULL REFERENCES grns(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  medicine_id UUID NOT NULL REFERENCES medicines(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  batch_no TEXT NOT NULL,
  expiry DATE NOT NULL,
  packs INTEGER NOT NULL,
  bonus INTEGER NOT NULL,
  pack_size INTEGER NOT NULL,
  pack_cost_paisa BIGINT NOT NULL,
  mrp_paisa BIGINT NOT NULL,
  tp_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX grn_items_lookup ON grn_items (tenant_id,grn_id);

CREATE TABLE stock_batches (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  item_id UUID NOT NULL REFERENCES grn_items(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  medicine_id UUID NOT NULL REFERENCES medicines(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  batch_no TEXT NOT NULL,
  expiry DATE NOT NULL,
  quantity INTEGER NOT NULL,
  pack_cost_paisa BIGINT NOT NULL,
  pack_size INTEGER NOT NULL,
  mrp_paisa BIGINT NOT NULL,
  tp_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX stock_batches_lookup ON stock_batches (tenant_id,branch_id);

CREATE TABLE stock_movements (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  batch_id UUID NOT NULL REFERENCES stock_batches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  from_branch_id UUID,
  to_branch_id UUID,
  type TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  document_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX stock_movements_lookup ON stock_movements (tenant_id);

CREATE TABLE purchase_returns (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  grn_id UUID NOT NULL REFERENCES grns(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  batch_id UUID NOT NULL REFERENCES stock_batches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  quantity INTEGER NOT NULL,
  amount_paisa BIGINT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX purchase_returns_lookup ON purchase_returns (tenant_id,branch_id,grn_id);

CREATE TABLE ledger_entries (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  party_type TEXT NOT NULL,
  party_id UUID NOT NULL,
  document_id UUID NOT NULL,
  type TEXT NOT NULL,
  credit_paisa BIGINT NOT NULL,
  debit_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX ledger_entries_lookup ON ledger_entries (tenant_id,branch_id,party_id);

CREATE TABLE payments (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  party_type TEXT NOT NULL,
  party_id UUID NOT NULL,
  collected_by UUID NOT NULL,
  method TEXT NOT NULL,
  amount_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX payments_lookup ON payments (tenant_id,branch_id,party_id);

CREATE TABLE payment_allocations (
  id UUID NOT NULL PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE ON UPDATE CASCADE,
  payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE NO ACTION ON UPDATE CASCADE,
  document_id UUID NOT NULL,
  amount_paisa BIGINT NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX payment_allocations_lookup ON payment_allocations (tenant_id,payment_id);

DO $$ DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['suppliers', 'purchase_orders', 'purchase_order_items', 'grns', 'grn_items', 'stock_batches', 'stock_movements', 'purchase_returns', 'ledger_entries', 'payments', 'payment_allocations'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',target);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id::text = current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'',true))',target);
  END LOOP;
END $$;
INSERT INTO permissions(code,module,description) VALUES ('purchase.manage','purchase','Manage suppliers and purchasing');
INSERT INTO role_permissions(role,permission_code) VALUES ('OWNER','purchase.manage'),('MANAGER','purchase.manage'),('SUPER_ADMIN','purchase.manage');
ALTER TABLE stock_batches ADD CHECK (quantity >= 0);
ALTER TABLE grns ADD CHECK (paid_paisa >= 0 AND returned_paisa >= 0 AND paid_paisa + returned_paisa <= total_paisa);
