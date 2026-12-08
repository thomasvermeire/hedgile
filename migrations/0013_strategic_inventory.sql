-- F10: strategic inventory build-up. A build-up moves purchased lots (final in quantity and price) of one
-- metal of one company out of the trading (hedged) position into the strategic inventory. It needs the
-- auditor's approval, which is stated before it is booked and acknowledged by the user who books it.
-- Kg are kg of metal, prices USD per kg (exact decimals, read with ::text); dates are ISO text.

CREATE TABLE strategic_builds (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- SB000001
  company_id TEXT NOT NULL REFERENCES companies (id),
  metal TEXT NOT NULL, -- the metal's name (e.g. Nickel), as on the pricing lines and in the Metal Report
  total_kg NUMERIC(24, 5) NOT NULL CHECK (total_kg > 0),
  total_value NUMERIC(24, 2) NOT NULL, -- USD
  memo TEXT NOT NULL DEFAULT '', -- the justification for the auditor, edited and stored with the build-up
  memo_source TEXT NOT NULL DEFAULT 'none' CHECK (memo_source IN ('none', 'laimon', 'rules', 'user')),
  auditor_notice_acknowledged BOOLEAN NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, number)
);
CREATE INDEX strategic_builds_org ON strategic_builds (organisation_id, seq DESC);

CREATE TABLE strategic_build_lots (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  build_id TEXT NOT NULL REFERENCES strategic_builds (id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots (id),
  lot_number TEXT NOT NULL, -- copied: the build-up stays readable
  contract_number TEXT NOT NULL,
  metal TEXT NOT NULL,
  metal_kg NUMERIC(24, 5) NOT NULL CHECK (metal_kg > 0),
  unit_price NUMERIC(24, 12) NOT NULL, -- USD per kg: the weighted average of the lot's KNOWN hedging lines
  value NUMERIC(30, 12) NOT NULL, -- USD, exact: metal_kg x unit_price
  -- A lot goes strategic once per metal.
  UNIQUE (organisation_id, lot_id, metal)
);
CREATE INDEX strategic_build_lots_build ON strategic_build_lots (organisation_id, build_id);
