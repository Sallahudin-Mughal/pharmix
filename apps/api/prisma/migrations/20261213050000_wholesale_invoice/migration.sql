ALTER TABLE sale_items
  ADD COLUMN IF NOT EXISTS bonus_quantity integer NOT NULL DEFAULT 0;
ALTER TABLE sale_items
  ADD CONSTRAINT sale_item_bonus_quantity CHECK (bonus_quantity BETWEEN 0 AND quantity);
