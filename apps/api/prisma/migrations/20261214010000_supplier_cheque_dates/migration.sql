ALTER TABLE payments
  ADD COLUMN cheque_date date,
  ADD COLUMN cheque_encash_date date,
  ADD COLUMN cheque_cleared_at timestamptz(6),
  ADD CONSTRAINT payments_cheque_dates_check CHECK (
    (cheque_date IS NULL AND cheque_encash_date IS NULL AND cheque_cleared_at IS NULL)
    OR (party_type = 'SUPPLIER' AND method = 'Cheque'
        AND cheque_date IS NOT NULL AND cheque_encash_date IS NOT NULL
        AND cheque_encash_date >= cheque_date)
  );
