BEGIN;
CREATE TABLE price_lists (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
 name text NOT NULL, is_default boolean NOT NULL DEFAULT false, UNIQUE(tenant_id,id), UNIQUE(tenant_id,name)
);
CREATE UNIQUE INDEX default_price_list ON price_lists(tenant_id) WHERE is_default;
ALTER TABLE customers ADD COLUMN price_list_id uuid, ADD COLUMN discount_bps int NOT NULL DEFAULT 0 CHECK(discount_bps BETWEEN 0 AND 10000),
 ADD FOREIGN KEY(tenant_id,price_list_id) REFERENCES price_lists(tenant_id,id);
CREATE TABLE price_list_items (
 tenant_id uuid NOT NULL, list_id uuid NOT NULL, medicine_id uuid NOT NULL, effective date NOT NULL,
 rate bigint NOT NULL CHECK(rate>0), discount_bps int NOT NULL CHECK(discount_bps BETWEEN 0 AND 10000),
 PRIMARY KEY(tenant_id,list_id,medicine_id,effective),
 FOREIGN KEY(tenant_id,list_id) REFERENCES price_lists(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,medicine_id) REFERENCES medicines(tenant_id,id)
);
CREATE TABLE schemes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL, list_id uuid NOT NULL,
 name text NOT NULL, starts date NOT NULL, ends date NOT NULL, priority int NOT NULL, enabled boolean NOT NULL DEFAULT true,
 CHECK(ends>=starts), UNIQUE(tenant_id,id), FOREIGN KEY(tenant_id,list_id) REFERENCES price_lists(tenant_id,id) ON DELETE CASCADE
);
CREATE TABLE scheme_items (
 tenant_id uuid NOT NULL, scheme_id uuid NOT NULL, medicine_id uuid NOT NULL, buy int NOT NULL CHECK(buy>0), bonus int NOT NULL CHECK(bonus>0),
 PRIMARY KEY(tenant_id,scheme_id,medicine_id),
 FOREIGN KEY(tenant_id,scheme_id) REFERENCES schemes(tenant_id,id) ON DELETE CASCADE,
 FOREIGN KEY(tenant_id,medicine_id) REFERENCES medicines(tenant_id,id)
);
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['price_lists','price_list_items','schemes','scheme_items'] LOOP
 EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
 EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
 EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id::text = current_setting(''app.tenant_id'',true)) WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'',true))',t);
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='pharma_app') THEN EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO pharma_app',t); END IF;
 END LOOP;
END $$;
INSERT INTO permissions(code,module,description) VALUES ('pricing.manage','sales','Manage wholesale pricing and schemes');
INSERT INTO role_permissions(role,permission_code) SELECT r::"UserRole",'pricing.manage' FROM unnest(ARRAY['OWNER','MANAGER','SUPER_ADMIN']) r;
COMMIT;
