-- A return after settlement creates supplier credit without rewriting the payment.
ALTER TABLE grns DROP CONSTRAINT grns_check,
  ADD CONSTRAINT grns_settlement CHECK (paid_paisa BETWEEN 0 AND total_paisa AND returned_paisa BETWEEN 0 AND total_paisa);
