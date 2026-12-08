-- Metal hedging lines (F6): the engine behind the exposure.
-- The pricing lines are the ones the contracts module keeps (`pricing_lines`, one per pricing condition
-- of a contract item, on its FINAL quotational period (QP)). The engine completes them with the QP dates
-- and the contained metal, and splits each into hedging lines, one per quote day of its reference's
-- calendar (and per lot when the item has lots). The provisional QP is priced for the provisional invoice
-- only and is never stored here.
-- Prices are USD per kg of metal (like `prices`). A pricing line's own price is not stored: it is the
-- average of its active hedging lines, calculated on read (src/hedging/lines.ts).
-- Lines are never edited once their price is KNOWN: a change adds a reversal line (negative, same
-- figures) and a new line. Reversal lines point at the line they reverse (reverses_line_id).

ALTER TABLE pricing_lines
  ADD COLUMN line_kind TEXT NOT NULL DEFAULT 'physical' CHECK (line_kind IN ('physical', 'paper')),
  ADD COLUMN qp_start TEXT, -- the resolved QP, set by the engine (NULL until it has run)
  ADD COLUMN qp_end TEXT,
  ADD COLUMN quantity_kg NUMERIC(24, 5), -- contained metal in kg: NWW x (1 - H2O%) x metal%
  ADD COLUMN backtrading BOOLEAN NOT NULL DEFAULT FALSE; -- QP start before the posting date

CREATE TABLE metal_hedging_lines (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  pricing_line_id TEXT NOT NULL REFERENCES pricing_lines (id) ON DELETE CASCADE,
  lot_id TEXT REFERENCES lots (id) ON DELETE CASCADE, -- set when the quantity belongs to a lot
  quote_day TEXT NOT NULL,
  quantity_kg NUMERIC(24, 5) NOT NULL, -- kg of metal; negative on a reversal line
  price NUMERIC(24, 12), -- USD per kg; NULL while UNPRICED (no price published yet)
  price_status TEXT NOT NULL CHECK (price_status IN ('KNOWN', 'LAST_KNOWN', 'UNPRICED')),
  price_date TEXT, -- the date the price was published for (the quote day itself when KNOWN)
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reverses_line_id TEXT REFERENCES metal_hedging_lines (id),
  backtrading BOOLEAN NOT NULL DEFAULT FALSE,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id)
);
CREATE INDEX metal_hedging_lines_pricing ON metal_hedging_lines (organisation_id, pricing_line_id, quote_day);
-- A line can be reversed once.
CREATE UNIQUE INDEX metal_hedging_lines_one_reversal ON metal_hedging_lines (reverses_line_id)
  WHERE reverses_line_id IS NOT NULL;

-- KNOWN hedging lines are frozen: they cannot be updated, whatever code tries it. (No code deletes
-- them either; deletes are not blocked here so that removing a contract or organisation can cascade.)
CREATE FUNCTION metal_hedging_lines_frozen() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  IF OLD.price_status = 'KNOWN' THEN
    RAISE EXCEPTION 'A KNOWN hedging line cannot be changed: add a reversal line and a new line instead'
      USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER metal_hedging_lines_frozen_update BEFORE UPDATE ON metal_hedging_lines
  FOR EACH ROW EXECUTE FUNCTION metal_hedging_lines_frozen();
