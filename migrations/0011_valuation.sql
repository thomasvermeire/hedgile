-- F7: revaluation run (a simulation on any date) and the Metal Report it feeds.
-- A run is a record with a status (queued -> running -> done | failed) that a background task (or a poll
-- from the browser) processes in steps; its progress is counted in hedging lines. Each run is kept as a
-- simulation: its date, scope, valuation method and who started it, and a snapshot of every hedging line
-- it classified (delivered / not delivered, fixed / not fixed) with the price it was valued at.
-- Quantities are kg of metal, prices USD per kg (exact decimals, read with ::text); dates are ISO text.

CREATE TABLE valuation_runs (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- VR000001
  run_date TEXT NOT NULL, -- the reference date: only what is posted on or before it counts
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'done', 'failed')),
  -- { companyId?, metals?: string[], contractId?, periodFrom?, periodTo?, includeKnown?: boolean }
  scope JSONB NOT NULL DEFAULT '{}'::jsonb,
  company_id TEXT, -- the company whose valuation method the run used (a snapshot, no foreign key)
  valuation_method TEXT NOT NULL,
  progress_total INTEGER NOT NULL DEFAULT 0 CHECK (progress_total >= 0),
  progress_done INTEGER NOT NULL DEFAULT 0 CHECK (progress_done >= 0),
  error TEXT,
  started_by TEXT REFERENCES users (id),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL, -- the day the run was started
  started_at TEXT, -- when a worker took the run
  heartbeat_at TEXT, -- the last progress write: a running run without one for a minute is picked up again
  finished_at TEXT,
  UNIQUE (organisation_id, number)
);
CREATE INDEX valuation_runs_org ON valuation_runs (organisation_id, seq DESC);

-- The closing rate of each metal of a run: the last known quote on the run date (USD per kg).
CREATE TABLE valuation_run_metals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES valuation_runs (id) ON DELETE CASCADE,
  metal TEXT NOT NULL,
  reference_id TEXT, -- the reference the closing rate was read from
  closing_rate NUMERIC(24, 12) NOT NULL,
  closing_date TEXT NOT NULL, -- the date of that quote (the run date itself when published that day)
  UNIQUE (run_id, metal)
);
CREATE INDEX valuation_run_metals_run ON valuation_run_metals (organisation_id, run_id);

-- One row per hedging line (reversal lines included, negative) as the run saw it. Ids and numbers of the
-- contract, lot and lines are copied: a simulation stays readable when its contract changes later.
CREATE TABLE valuation_run_lines (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES valuation_runs (id) ON DELETE CASCADE,
  hedging_line_id TEXT NOT NULL,
  pricing_line_id TEXT NOT NULL,
  contract_id TEXT NOT NULL,
  contract_number TEXT NOT NULL,
  item_id TEXT NOT NULL,
  lot_id TEXT,
  lot_number TEXT,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  line_kind TEXT NOT NULL CHECK (line_kind IN ('physical', 'paper')),
  metal TEXT NOT NULL,
  reference_id TEXT NOT NULL,
  quote_day TEXT NOT NULL,
  delivery_date TEXT NOT NULL, -- of the lot, else of the contract
  quantity_kg NUMERIC(24, 5) NOT NULL, -- negative on a reversal line
  delivered BOOLEAN NOT NULL, -- delivery date on or before the run date
  fixed BOOLEAN NOT NULL, -- its quote day is on or before the run date and its price is published (posted)
  price NUMERIC(24, 12) NOT NULL, -- what the line is valued at: its own price when fixed, else the closing rate
  closing_price NUMERIC(24, 12) NOT NULL, -- the closing rate of its reference on the run date
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  stored_status TEXT NOT NULL -- the status of the hedging line itself (KNOWN, LAST_KNOWN, UNPRICED)
);
CREATE INDEX valuation_run_lines_run ON valuation_run_lines (organisation_id, run_id, metal);
CREATE INDEX valuation_run_lines_contract ON valuation_run_lines (organisation_id, run_id, contract_id);
