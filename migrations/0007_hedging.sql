-- Metal pricing lines and metal hedging lines (F6): the engine behind the exposure.
-- A contract item creates one pricing line per payable metal on its FINAL quotational period (QP);
-- each pricing line is split into hedging lines, one per quote day of its reference's calendar.
-- The provisional QP is priced for the provisional invoice only and never stored here.
-- Prices are USD per kg of metal (like `prices`). A pricing line's own price is not stored: it is the
-- average of its active hedging lines, calculated on read (src/hedging/pricing.ts).
-- contract_id / item_id / lot_id are plain text ids: the contracts module owns those tables.
-- Lines are never edited once their price is KNOWN: a change adds a reversal line (negative, same
-- figures) and a new line. Reversal lines point at the line they reverse (reverses_line_id).

CREATE TABLE metal_pricing_lines (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  lot_id TEXT, -- set when the item has lots: lines are kept per lot
  direction TEXT NOT NULL CHECK (direction IN ('purchase', 'sale')),
  line_kind TEXT NOT NULL DEFAULT 'physical' CHECK (line_kind IN ('physical', 'paper')),
  metal TEXT NOT NULL, -- 'Nickel'
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id),
  market TEXT NOT NULL, -- the publisher of the reference (LME, MB)
  reference_name TEXT NOT NULL,
  qp_type TEXT NOT NULL CHECK (qp_type IN ('avg', 'spot')),
  qp_rule TEXT NOT NULL CHECK (qp_rule IN ('first_ten_business_days', 'm_plus_1', 'fixed_month', 'spot')),
  qp_month TEXT NOT NULL, -- 'YYYY-MM'
  qp_start TEXT NOT NULL,
  qp_end TEXT NOT NULL,
  quantity_kg NUMERIC(24, 5) NOT NULL, -- kg of metal; negative on a reversal line
  payable_pct TEXT, -- informational: the payable % is applied in the non-metal value
  currency TEXT NOT NULL DEFAULT 'USD',
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reverses_line_id TEXT REFERENCES metal_pricing_lines (id),
  backtrading BOOLEAN NOT NULL DEFAULT FALSE, -- QP start before the posting date
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id)
);
CREATE INDEX metal_pricing_lines_item ON metal_pricing_lines (organisation_id, contract_id, item_id);
CREATE INDEX metal_pricing_lines_reference ON metal_pricing_lines (organisation_id, metal_reference_id);

CREATE TABLE metal_hedging_lines (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  pricing_line_id TEXT NOT NULL REFERENCES metal_pricing_lines (id) ON DELETE CASCADE,
  quote_day TEXT NOT NULL,
  quantity_kg NUMERIC(24, 5) NOT NULL, -- negative on a reversal line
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
-- One reversal per line: a line can be reversed once.
CREATE UNIQUE INDEX metal_hedging_lines_one_reversal ON metal_hedging_lines (reverses_line_id)
  WHERE reverses_line_id IS NOT NULL;
CREATE UNIQUE INDEX metal_pricing_lines_one_reversal ON metal_pricing_lines (reverses_line_id)
  WHERE reverses_line_id IS NOT NULL;

-- KNOWN hedging lines are frozen: they cannot be updated, whatever code tries it. (No code deletes
-- them either; deletes are not blocked here so that removing an organisation can still cascade.)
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
