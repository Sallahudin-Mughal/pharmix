CREATE TABLE stock_adjustments (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 branch_id uuid NOT NULL REFERENCES branches(id), batch_id uuid NOT NULL REFERENCES stock_batches(id),
 expected integer NOT NULL, counted integer NOT NULL CHECK (counted >= 0),
 kind text NOT NULL CHECK (kind IN ('COUNT','DAMAGE','LOSS')), reason text NOT NULL,
 status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','STALE')),
 requested_by uuid NOT NULL, reviewed_by uuid, reviewed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_adjustments_scope ON stock_adjustments(tenant_id,branch_id);
CREATE UNIQUE INDEX one_pending_count ON stock_adjustments(batch_id) WHERE status='PENDING';
CREATE TABLE reorder_levels (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 branch_id uuid NOT NULL REFERENCES branches(id), medicine_id uuid NOT NULL REFERENCES medicines(id),
 level integer NOT NULL CHECK(level >= 0), UNIQUE(tenant_id,branch_id,medicine_id)
);
CREATE TABLE stock_exceptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 branch_id uuid NOT NULL REFERENCES branches(id), batch_id uuid NOT NULL REFERENCES stock_batches(id),
 kind text NOT NULL, detail text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 reviewed_at timestamptz, reviewed_by uuid
);
CREATE INDEX stock_exceptions_scope ON stock_exceptions(tenant_id,branch_id);
CREATE INDEX stock_movements_batch ON stock_movements(tenant_id,batch_id,created_at);
ALTER TABLE stock_movements ADD CONSTRAINT movement_direction CHECK (
 quantity > 0 AND num_nonnulls(from_branch_id,to_branch_id)=1 AND
 CASE WHEN type IN ('PURCHASE','OPENING','TRANSFER_IN') THEN to_branch_id IS NOT NULL
 WHEN type IN ('SALE','SALE_BONUS','TRANSFER_OUT') THEN from_branch_id IS NOT NULL
 ELSE type IN ('RETURN','ADJUST','OFFLINE_RECON') END
);
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['stock_adjustments','reorder_levels','stock_exceptions'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id::text=current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id::text=current_setting(''app.tenant_id'',true))',t);
 END LOOP;
END $$;
INSERT INTO permissions(code,module,description) VALUES ('stock.approve','inventory','Review stock adjustments and exceptions');
INSERT INTO role_permissions(role,permission_code) VALUES ('OWNER','stock.approve'),('MANAGER','stock.approve'),('SUPER_ADMIN','stock.approve');

-- Only offline reconciliation may leave stock negative at commit.
ALTER TABLE stock_batches DROP CONSTRAINT stock_batches_quantity_check;
CREATE FUNCTION validate_stock_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE b stock_batches%ROWTYPE;
BEGIN
 SELECT * INTO STRICT b FROM stock_batches WHERE id=NEW.batch_id AND tenant_id=NEW.tenant_id;
 IF b.branch_id<>coalesce(NEW.from_branch_id,NEW.to_branch_id) THEN RAISE EXCEPTION 'Wrong stock location'; END IF;
 IF NEW.type IN ('SALE','SALE_BONUS') AND b.expiry <= (now() AT TIME ZONE 'Asia/Karachi')::date THEN
   RAISE EXCEPTION 'Expired batch';
 END IF;
 IF NEW.type='OFFLINE_RECON' AND b.expiry <= (now() AT TIME ZONE 'Asia/Karachi')::date THEN
   INSERT INTO stock_exceptions(tenant_id,branch_id,batch_id,kind,detail)
   VALUES(b.tenant_id,b.branch_id,b.id,'STALE','Offline movement on an expired batch');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER validate_stock_event BEFORE INSERT ON stock_movements FOR EACH ROW EXECUTE FUNCTION validate_stock_event();

CREATE FUNCTION reconcile_stock_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bid uuid; actual integer; total bigint; location uuid; tenant uuid;
BEGIN
 IF TG_TABLE_NAME='stock_batches' THEN bid:=NEW.id; ELSE bid:=NEW.batch_id; END IF;
 SELECT quantity,branch_id,tenant_id INTO actual,location,tenant FROM stock_batches WHERE id=bid;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT coalesce(sum(CASE WHEN to_branch_id=location THEN quantity ELSE -quantity END),0)
 INTO total FROM stock_movements WHERE batch_id=bid AND tenant_id=tenant;
 IF actual<>total THEN RAISE EXCEPTION 'Stock does not match movements'; END IF;
 IF actual<0 AND TG_TABLE_NAME='stock_batches' THEN
   IF NOT EXISTS(SELECT 1 FROM stock_movements WHERE batch_id=bid AND type='OFFLINE_RECON'
      AND xmin::text=pg_current_xact_id()::text) THEN RAISE EXCEPTION 'Insufficient stock'; END IF;
   INSERT INTO stock_exceptions(tenant_id,branch_id,batch_id,kind,detail)
   VALUES(tenant,location,bid,'NEGATIVE','Offline balance: '||actual);
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER reconcile_batch AFTER INSERT OR UPDATE OF quantity ON stock_batches
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconcile_stock_write();
CREATE CONSTRAINT TRIGGER reconcile_movement AFTER INSERT ON stock_movements
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reconcile_stock_write();
