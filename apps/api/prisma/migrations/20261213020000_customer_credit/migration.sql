BEGIN;
CREATE TABLE customer_types (code text PRIMARY KEY, label text NOT NULL);
INSERT INTO customer_types VALUES ('RETAIL','Retail'),('PHARMACY','Pharmacy'),('CLINIC','Clinic'),('HOSPITAL','Hospital'),('DISTRIBUTOR','Distributor');
ALTER TABLE customers
 ADD COLUMN customer_type text NOT NULL DEFAULT 'RETAIL' REFERENCES customer_types(code),
 ADD COLUMN license_no text,
 ADD COLUMN license_expiry date,
 ADD COLUMN credit_limit_paisa bigint CHECK (credit_limit_paisa >= 0),
 ADD COLUMN credit_days integer CHECK (credit_days BETWEEN 0 AND 3650),
 ADD COLUMN blocked boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT license_pair CHECK ((license_no IS NULL)=(license_expiry IS NULL));
CREATE UNIQUE INDEX customer_license ON customers(tenant_id,lower(license_no)) WHERE license_no IS NOT NULL;
CREATE INDEX customer_credit_ledger ON ledger_entries(tenant_id,party_id,branch_id) WHERE party_type='CUSTOMER';
INSERT INTO permissions(code,module,description) VALUES
 ('customer.manage','sales','Manage customers, licences and credit terms'),
 ('credit.override','sales','Approve a sale exceeding the customer credit limit');
INSERT INTO role_permissions(role,permission_code)
SELECT r::"UserRole",p.code FROM unnest(ARRAY['OWNER','MANAGER','SUPER_ADMIN']) AS r
CROSS JOIN permissions p WHERE p.code IN ('customer.manage','credit.override');
DO $$ BEGIN
 IF EXISTS(SELECT FROM pg_roles WHERE rolname='pharma_app') THEN
 REVOKE INSERT,UPDATE,DELETE ON customer_types FROM pharma_app;
 GRANT SELECT ON customer_types TO pharma_app;
 END IF;
END $$;
COMMIT;
