CREATE INDEX grns_report_date ON grns(tenant_id,branch_id,created_at);
CREATE INDEX purchase_returns_report_date ON purchase_returns(tenant_id,branch_id,created_at);
CREATE INDEX sales_report_date ON sales(tenant_id,branch_id,created_at);
CREATE INDEX sale_items_report_date ON sale_items(tenant_id,batch_id,created_at);
CREATE INDEX sale_returns_report_date ON sale_returns(tenant_id,branch_id,created_at);
