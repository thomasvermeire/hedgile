-- Impurity (deleterious element) penalty schedule of a contract (story "Impurity penalty schedule"):
-- one row per element, or per element sum such as Pb+Zn, with the free limit, the step and the rate per
-- step above it, an optional rejection limit and an optional cap. This only REGISTERS the clause; the
-- penalty engine comes later. A row belongs to the whole contract (`item_line_no` NULL) or to one item
-- of it (the item's `line_no`) when penalties differ by line. Saving the contract replaces the rows,
-- like charges and other pricing conditions. Only the contract currency is accepted (no exchange rate).
-- A contract saved before this has no rows, which is not an error.
CREATE TABLE contract_penalties (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  item_line_no INTEGER CHECK (item_line_no IS NULL OR item_line_no >= 1),
  -- element symbols joined by '+': 'As', 'Pb+Zn'
  elements TEXT NOT NULL CHECK (length(trim(elements)) > 0),
  unit TEXT NOT NULL CHECK (unit IN ('pct', 'ppm', 'g_per_dmt')),
  free_limit NUMERIC(20, 5) NOT NULL CHECK (free_limit >= 0),
  step NUMERIC(20, 5) NOT NULL CHECK (step > 0),
  rate_per_step NUMERIC(20, 5) NOT NULL CHECK (rate_per_step >= 0),
  currency TEXT NOT NULL,
  rate_basis TEXT NOT NULL DEFAULT 'dmt' CHECK (rate_basis IN ('dmt', 'wmt')),
  rejection_limit NUMERIC(20, 5) CHECK (rejection_limit IS NULL OR rejection_limit > free_limit),
  pro_rata BOOLEAN NOT NULL DEFAULT FALSE,
  cap NUMERIC(20, 5) CHECK (cap IS NULL OR cap >= 0),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  UNIQUE (contract_id, line_no)
);
CREATE INDEX contract_penalties_contract
  ON contract_penalties (organisation_id, contract_id, line_no);
