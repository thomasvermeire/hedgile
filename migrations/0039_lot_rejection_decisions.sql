-- Impurity penalties: the buyer's decision on a lot whose assay is above a rejection limit (story 6b1e8e1a).
-- One current decision per lot; recording another replaces it (the history is in audit_log as
-- `penalty.rejection_decided` with the previous decision). `reject` marks the lot rejected: it drops out of
-- the penalty totals, the value snapshots and valuation runs posted on or after `posting_date`; `accept` keeps
-- the penalty running at the same rate above the rejection limit and adds `extra_costs` (accept only, in the
-- contract currency) to the lot's penalty. `posting_date` is the decision date, `decided_by` who decided.
-- Additive: a new table only. A delivery without lots has no decision (its lots will).
CREATE TABLE lot_rejection_decisions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots (id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('reject', 'accept')),
  extra_costs NUMERIC(24, 2) CHECK (extra_costs IS NULL OR extra_costs >= 0),
  currency TEXT NOT NULL,
  note TEXT,
  decided_by TEXT NOT NULL REFERENCES users (id),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  CHECK (decision = 'accept' OR extra_costs IS NULL),
  UNIQUE (lot_id)
);
CREATE INDEX lot_rejection_decisions_contract ON lot_rejection_decisions (organisation_id, contract_id);
