UPDATE customers
SET phone = regexp_replace(phone, '[\s-]', '', 'g')
WHERE phone IS NOT NULL;

CREATE UNIQUE INDEX "customers_tenant_phone_key"
  ON "customers" ("tenant_id", "phone")
  WHERE btrim(phone) <> '';
