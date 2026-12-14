BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
-- CreateTable
CREATE TABLE "manufacturers" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "manufacturers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_categories" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,

    CONSTRAINT "tax_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "global_medicines" (
    "id" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "generic" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "strength" TEXT NOT NULL,
    "manufacturer" TEXT NOT NULL,
    "barcode" TEXT,

    CONSTRAINT "global_medicines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicines" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "global_id" UUID,
    "brand" TEXT NOT NULL,
    "generic" TEXT NOT NULL,
    "form" TEXT NOT NULL,
    "strength" TEXT NOT NULL,
    "barcode" TEXT,
    "schedule" TEXT,
    "controlled" BOOLEAN NOT NULL DEFAULT false,
    "prescription_required" BOOLEAN NOT NULL DEFAULT false,
    "is_tax_inclusive" BOOLEAN NOT NULL DEFAULT false,
    "hs_code" TEXT,
    "unit" TEXT NOT NULL,
    "price_paisa" BIGINT NOT NULL,
    "manufacturer_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "tax_category_id" UUID NOT NULL,

    CONSTRAINT "medicines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "medicine_units" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "medicine_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "factor" INTEGER NOT NULL,

    CONSTRAINT "medicine_units_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tax_rules" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "tax_category_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "buyer_type" TEXT NOT NULL,
    "rate_bps" INTEGER NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,

    CONSTRAINT "tax_rules_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "manufacturers_tenant_id_id_key" ON "manufacturers"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "manufacturers_tenant_id_name_key" ON "manufacturers"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "categories_tenant_id_id_key" ON "categories"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_tenant_id_name_key" ON "categories"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tax_categories_tenant_id_id_key" ON "tax_categories"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "tax_categories_tenant_id_name_key" ON "tax_categories"("tenant_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "global_medicines_barcode_key" ON "global_medicines"("barcode");

-- CreateIndex
CREATE INDEX "medicines_tenant_id_brand_id_idx" ON "medicines"("tenant_id", "brand", "id");

-- CreateIndex
CREATE UNIQUE INDEX "medicines_tenant_id_id_key" ON "medicines"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "medicines_tenant_id_global_id_key" ON "medicines"("tenant_id", "global_id");

-- CreateIndex
CREATE UNIQUE INDEX "medicines_tenant_id_barcode_key" ON "medicines"("tenant_id", "barcode");

-- CreateIndex
CREATE UNIQUE INDEX "medicines_tenant_id_brand_generic_form_strength_manufacture_key" ON "medicines"("tenant_id", "brand", "generic", "form", "strength", "manufacturer_id");

-- CreateIndex
CREATE UNIQUE INDEX "medicine_units_tenant_id_medicine_id_name_key" ON "medicine_units"("tenant_id", "medicine_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "tax_rules_tenant_id_tax_category_id_code_buyer_type_valid_f_key" ON "tax_rules"("tenant_id", "tax_category_id", "code", "buyer_type", "valid_from");

-- AddForeignKey
ALTER TABLE "manufacturers" ADD CONSTRAINT "manufacturers_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_categories" ADD CONSTRAINT "tax_categories_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_global_id_fkey" FOREIGN KEY ("global_id") REFERENCES "global_medicines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_tenant_id_manufacturer_id_fkey" FOREIGN KEY ("tenant_id", "manufacturer_id") REFERENCES "manufacturers"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_tenant_id_category_id_fkey" FOREIGN KEY ("tenant_id", "category_id") REFERENCES "categories"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_tenant_id_tax_category_id_fkey" FOREIGN KEY ("tenant_id", "tax_category_id") REFERENCES "tax_categories"("tenant_id", "id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "medicine_units" ADD CONSTRAINT "medicine_units_tenant_id_medicine_id_fkey" FOREIGN KEY ("tenant_id", "medicine_id") REFERENCES "medicines"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tax_rules" ADD CONSTRAINT "tax_rules_tenant_id_tax_category_id_fkey" FOREIGN KEY ("tenant_id", "tax_category_id") REFERENCES "tax_categories"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE medicines ADD CHECK (price_paisa >= 0);
ALTER TABLE medicine_units ADD CHECK (factor > 0);
ALTER TABLE tax_rules ADD CHECK (rate_bps BETWEEN 0 AND 10000 AND (valid_to IS NULL OR valid_to >= valid_from));
CREATE INDEX medicines_brand_trgm ON medicines USING gin (brand gin_trgm_ops);
CREATE INDEX medicines_generic_trgm ON medicines USING gin (generic gin_trgm_ops);
CREATE INDEX medicines_barcode_trgm ON medicines USING gin (barcode gin_trgm_ops);
CREATE INDEX global_medicines_brand_trgm ON global_medicines USING gin (brand gin_trgm_ops);
CREATE INDEX global_medicines_generic_trgm ON global_medicines USING gin (generic gin_trgm_ops);
CREATE INDEX global_medicines_barcode_trgm ON global_medicines USING gin (barcode gin_trgm_ops);

DO $$
DECLARE target text;
BEGIN
  FOREACH target IN ARRAY ARRAY['manufacturers','categories','tax_categories','medicines','medicine_units','tax_rules'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', target);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', target);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I
      USING (tenant_id::text = current_setting(''app.tenant_id'', true))
      WITH CHECK (tenant_id::text = current_setting(''app.tenant_id'', true))', target);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharma_app') THEN
    REVOKE INSERT, UPDATE, DELETE ON global_medicines FROM pharma_app;
  END IF;
END $$;

INSERT INTO permissions (code,module,description) VALUES
  ('catalog.view','catalog','Search medicines'),
  ('catalog.manage','catalog','Manage and import medicines'),
  ('tax.manage','catalog','Maintain tax categories and rules');
INSERT INTO role_permissions (role, permission_code)
SELECT r::"UserRole", p.code FROM unnest(ARRAY['OWNER','MANAGER','PHARMACIST','SUPER_ADMIN']) AS r
CROSS JOIN permissions p WHERE p.module='catalog' AND (r <> 'PHARMACIST' OR p.code <> 'tax.manage');
COMMIT;
