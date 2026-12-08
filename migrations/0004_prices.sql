-- Market Data: prices of the metal references (F5).
-- A price is a transaction: system_date is set by the database, posting_date is the date it counts for.
-- Prices are always stored in USD per kg; the reference's price_unit says how they are shown and
-- uploaded (USD/t for LME nickel, USD/lb for Metal Bulletin cobalt).

ALTER TABLE metal_references
  ADD COLUMN price_unit TEXT NOT NULL DEFAULT 'kg' CHECK (price_unit IN ('kg', 'lb', 'mt'));

UPDATE metal_references SET price_unit = 'mt' WHERE organisation_id = 'org_hedgile' AND id = 'ref_lme_ni_cash';
UPDATE metal_references SET price_unit = 'lb' WHERE organisation_id = 'org_hedgile' AND id = 'ref_mb_co_mbll';

CREATE TABLE prices (
  id TEXT PRIMARY KEY,
  -- Write order, exact even within one millisecond (system_date is not): the newest row is the latest update.
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id) ON DELETE CASCADE,
  price_date TEXT NOT NULL, -- the quote date (YYYY-MM-DD) the price is published for
  value NUMERIC(24, 12) NOT NULL CHECK (value > 0), -- USD per kg
  source_type TEXT NOT NULL CHECK (source_type IN ('manual', 'upload', 'connection')),
  file_name TEXT, -- name of the file an upload or the seed came from
  attachment_id TEXT REFERENCES attachments (id) ON DELETE SET NULL, -- the uploaded file, in R2
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (organisation_id, metal_reference_id, price_date)
);
CREATE INDEX prices_reference_date ON prices (organisation_id, metal_reference_id, price_date);
