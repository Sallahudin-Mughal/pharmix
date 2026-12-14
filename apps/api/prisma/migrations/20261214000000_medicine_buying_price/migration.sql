ALTER TABLE medicines
  ADD COLUMN buying_price_paisa bigint CHECK (buying_price_paisa >= 0);
