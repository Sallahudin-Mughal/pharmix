BEGIN;
INSERT INTO permissions(code,module,description)
VALUES ('customer.view','sales','See customers, licences and credit balances')
ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(role,permission_code)
SELECT r::"UserRole",'customer.view'
FROM unnest(ARRAY['OWNER','MANAGER','PHARMACIST','CASHIER','SALESMAN','SUPER_ADMIN']) AS r
ON CONFLICT DO NOTHING;
COMMIT;
