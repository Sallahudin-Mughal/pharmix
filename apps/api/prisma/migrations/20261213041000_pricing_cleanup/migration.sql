-- During tenant removal the medicine can disappear before its price list has cascaded.
-- Check both references at commit, preserving the restriction on standalone deletes.
BEGIN;
ALTER TABLE price_list_items ALTER CONSTRAINT price_list_items_tenant_id_medicine_id_fkey DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE scheme_items ALTER CONSTRAINT scheme_items_tenant_id_medicine_id_fkey DEFERRABLE INITIALLY DEFERRED;
COMMIT;
