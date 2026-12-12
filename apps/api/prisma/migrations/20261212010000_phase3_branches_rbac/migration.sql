-- Phase 3: branches, roles & permissions, feature flags, document sequences.
--
-- The permission catalogue is global configuration (no tenant data, no RLS).
-- Every other new table is tenant-scoped and gets `ENABLE` + `FORCE ROW LEVEL
-- SECURITY` with the same `app.tenant_id` policy used since Phase 2.
--
-- Existing tenants are backfilled with a MAIN branch and their business-type
-- feature flags. Backfill runs before RLS is enabled on the new tables, and
-- with tenant/user RLS briefly relaxed for the migration role (the owner),
-- because `FORCE` RLS otherwise hides every row from the backfill query.

CREATE TYPE "DocumentType" AS ENUM (
  'SALE',
  'WSALE',
  'PO',
  'GRN',
  'CREDIT_NOTE',
  'CHALLAN',
  'RECEIPT',
  'TRANSFER'
);

-- ---------------------------------------------------------------------------
-- Branches
-- ---------------------------------------------------------------------------

CREATE TABLE "branches" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "code" VARCHAR(16) NOT NULL,
  "address" VARCHAR(400),
  "phone" VARCHAR(32),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "branches_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "branches_tenant_id_code_key" ON "branches"("tenant_id", "code");
CREATE INDEX "branches_tenant_id_is_active_idx" ON "branches"("tenant_id", "is_active");

ALTER TABLE "branches"
  ADD CONSTRAINT "branches_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Global permission catalogue + role matrix
-- ---------------------------------------------------------------------------

CREATE TABLE "permissions" (
  "code" VARCHAR(80) NOT NULL,
  "module" VARCHAR(40) NOT NULL,
  "description" VARCHAR(240) NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("code")
);

CREATE TABLE "role_permissions" (
  "role" "UserRole" NOT NULL,
  "permission_code" VARCHAR(80) NOT NULL,
  CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role", "permission_code")
);

CREATE INDEX "role_permissions_permission_code_idx" ON "role_permissions"("permission_code");

ALTER TABLE "role_permissions"
  ADD CONSTRAINT "role_permissions_permission_code_fkey"
  FOREIGN KEY ("permission_code") REFERENCES "permissions"("code") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "permissions" ("code", "module", "description") VALUES
  ('branch.view', 'branches', 'See branches and the branch switcher'),
  ('branch.manage', 'branches', 'Create, edit and deactivate branches'),
  ('member.view', 'team', 'See staff accounts'),
  ('member.invite', 'team', 'Invite new staff members'),
  ('member.manage', 'team', 'Change roles and branch access'),
  ('settings.view', 'settings', 'See business settings'),
  ('settings.manage', 'settings', 'Change business settings'),
  ('document.sequence.view', 'documents', 'See document numbering sequences'),
  ('document.sequence.manage', 'documents', 'Allocate and configure document numbers'),
  ('sale.create', 'sales', 'Create a sale'),
  ('sale.discount.above_10', 'sales', 'Give a discount larger than 10%'),
  ('stock.view', 'inventory', 'See stock levels'),
  ('stock.adjust', 'inventory', 'Adjust stock'),
  ('report.view', 'reports', 'See reports and dashboard totals')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("role", "permission_code")
SELECT role::"UserRole", code
FROM (VALUES
  ('OWNER'), ('MANAGER'), ('SUPER_ADMIN')
) AS roles(role)
CROSS JOIN "permissions"
ON CONFLICT DO NOTHING;

INSERT INTO "role_permissions" ("role", "permission_code") VALUES
  ('PHARMACIST'::"UserRole", 'branch.view'),
  ('PHARMACIST'::"UserRole", 'member.view'),
  ('PHARMACIST'::"UserRole", 'settings.view'),
  ('PHARMACIST'::"UserRole", 'document.sequence.view'),
  ('PHARMACIST'::"UserRole", 'sale.create'),
  ('PHARMACIST'::"UserRole", 'sale.discount.above_10'),
  ('PHARMACIST'::"UserRole", 'stock.view'),
  ('PHARMACIST'::"UserRole", 'stock.adjust'),
  ('PHARMACIST'::"UserRole", 'report.view'),
  ('CASHIER'::"UserRole", 'branch.view'),
  ('CASHIER'::"UserRole", 'sale.create'),
  ('CASHIER'::"UserRole", 'stock.view'),
  ('SALESMAN'::"UserRole", 'branch.view'),
  ('SALESMAN'::"UserRole", 'sale.create'),
  ('SALESMAN'::"UserRole", 'stock.view'),
  ('DELIVERY'::"UserRole", 'branch.view'),
  ('DELIVERY'::"UserRole", 'stock.view')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------------------
-- Branch access
-- ---------------------------------------------------------------------------

CREATE TABLE "user_branch_access" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_branch_access_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_branch_access_user_id_branch_id_key"
  ON "user_branch_access"("user_id", "branch_id");
CREATE INDEX "user_branch_access_tenant_id_branch_id_idx"
  ON "user_branch_access"("tenant_id", "branch_id");

ALTER TABLE "user_branch_access"
  ADD CONSTRAINT "user_branch_access_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_branch_access"
  ADD CONSTRAINT "user_branch_access_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_branch_access"
  ADD CONSTRAINT "user_branch_access_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Feature flags
-- ---------------------------------------------------------------------------

CREATE TABLE "feature_flags" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "key" VARCHAR(60) NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "source" VARCHAR(20) NOT NULL DEFAULT 'BUSINESS_TYPE',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "feature_flags_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "feature_flags_tenant_id_key_key" ON "feature_flags"("tenant_id", "key");
CREATE INDEX "feature_flags_tenant_id_idx" ON "feature_flags"("tenant_id");

ALTER TABLE "feature_flags"
  ADD CONSTRAINT "feature_flags_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Document sequences (D5)
-- ---------------------------------------------------------------------------

CREATE TABLE "document_sequences" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "doc_type" "DocumentType" NOT NULL,
  "fiscal_year" VARCHAR(9) NOT NULL,
  "prefix" VARCHAR(40) NOT NULL,
  "next_no" INTEGER NOT NULL DEFAULT 1,
  "padding" INTEGER NOT NULL DEFAULT 6,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "document_sequences_tenant_id_branch_id_doc_type_fiscal_year_key"
  ON "document_sequences"("tenant_id", "branch_id", "doc_type", "fiscal_year");

ALTER TABLE "document_sequences"
  ADD CONSTRAINT "document_sequences_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_sequences"
  ADD CONSTRAINT "document_sequences_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Staff invites
-- ---------------------------------------------------------------------------

CREATE TABLE "user_invites" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "tenant_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "token_hash" VARCHAR(128) NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "accepted_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_invites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_invites_token_hash_key" ON "user_invites"("token_hash");
CREATE INDEX "user_invites_tenant_id_user_id_idx" ON "user_invites"("tenant_id", "user_id");
CREATE INDEX "user_invites_expires_at_idx" ON "user_invites"("expires_at");

ALTER TABLE "user_invites"
  ADD CONSTRAINT "user_invites_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_invites"
  ADD CONSTRAINT "user_invites_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Backfill existing tenants before RLS is enabled on the new tables
-- ---------------------------------------------------------------------------

-- Owner bypasses non-forced RLS; `FORCE` is restored below and by db:rls.
ALTER TABLE "tenants" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "users" NO FORCE ROW LEVEL SECURITY;

INSERT INTO "branches" ("id", "tenant_id", "name", "code", "created_at", "updated_at")
SELECT gen_random_uuid(), t."id", t."name", 'MAIN', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "tenants" t
WHERE NOT EXISTS (SELECT 1 FROM "branches" b WHERE b."tenant_id" = t."id")
ON CONFLICT ("tenant_id", "code") DO NOTHING;

INSERT INTO "user_branch_access" ("id", "tenant_id", "user_id", "branch_id", "created_at")
SELECT gen_random_uuid(), u."tenant_id", u."id", b."id", CURRENT_TIMESTAMP
FROM "users" u
JOIN "branches" b ON b."tenant_id" = u."tenant_id" AND b."code" = 'MAIN'
ON CONFLICT ("user_id", "branch_id") DO NOTHING;

INSERT INTO "feature_flags" ("id", "tenant_id", "key", "enabled", "source", "created_at", "updated_at")
SELECT
  gen_random_uuid(),
  t."id",
  f."key",
  CASE
    WHEN t."business_type" = 'BOTH' THEN true
    WHEN f."key" = 'wholesale.invoicing' THEN t."business_type" = 'WHOLESALE'
    WHEN f."key" = 'reports.basic' THEN true
    ELSE t."business_type" = 'RETAIL'
  END,
  'BUSINESS_TYPE',
  CURRENT_TIMESTAMP,
  CURRENT_TIMESTAMP
FROM "tenants" t
CROSS JOIN (VALUES ('retail.pos'), ('wholesale.invoicing'), ('prescriptions'), ('reports.basic')) AS f("key")
ON CONFLICT ("tenant_id", "key") DO NOTHING;

ALTER TABLE "tenants" FORCE ROW LEVEL SECURITY;
ALTER TABLE "users" FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Row-level security for every new tenant table
-- ---------------------------------------------------------------------------

ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "branches" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "branches"
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "user_branch_access" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_branch_access" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "user_branch_access"
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "feature_flags" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "feature_flags" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "feature_flags"
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "document_sequences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "document_sequences" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "document_sequences"
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));

ALTER TABLE "user_invites" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "user_invites" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON "user_invites"
  USING (tenant_id::text = current_setting('app.tenant_id', true))
  WITH CHECK (tenant_id::text = current_setting('app.tenant_id', true));
