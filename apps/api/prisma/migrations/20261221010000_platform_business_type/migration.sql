DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pharmix_platform') THEN
    GRANT UPDATE (business_type, updated_at) ON tenants TO pharmix_platform;
    CREATE POLICY platform_business_type_update ON tenants
      FOR UPDATE TO pharmix_platform USING (true) WITH CHECK (true);
  END IF;
END $$;
