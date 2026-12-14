-- Penalty engine (story 6b1e8e41): what a valuation run deducted for impurity penalties, kept with the run
-- like its lines (a snapshot, no foreign keys to contracts or lots), so the run's contract values never move
-- afterwards. One row per lot, or per delivery that had no lots and was valued on its declared assays.
-- `stage` is the stage the run applied: final once a final (FA) analysis was posted by the run date, else
-- provisional (PA or the declared assays); NULL with neither. `amount` is what was deducted: the applied
-- stage's rows that could be calculated (0 with no analysis); `complete` is false when a row was not
-- calculable (missing assay or weight). The two stage totals are NULL when not calculable.
CREATE TABLE valuation_run_penalties (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  run_id TEXT NOT NULL REFERENCES valuation_runs (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL,
  contract_number TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (source_kind IN ('lot', 'delivery')),
  source_id TEXT NOT NULL,
  source_number TEXT NOT NULL,
  stage TEXT CHECK (stage IS NULL OR stage IN ('provisional', 'final')),
  amount NUMERIC(24, 2) NOT NULL,
  complete BOOLEAN NOT NULL,
  provisional_amount NUMERIC(24, 2),
  final_amount NUMERIC(24, 2),
  currency TEXT NOT NULL
);
CREATE INDEX valuation_run_penalties_run ON valuation_run_penalties (organisation_id, run_id, contract_id);
