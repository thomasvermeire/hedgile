-- Other pricing conditions of a contract (owner's decision of 12/12): lump sums for the whole contract
-- (insurance, an inspection fee ...), with no basis. Each row says what it does with `direction`
-- (deduct | add, the charges' sign convention) and its `amount` is always a positive number. Saving the
-- contract replaces the rows, like charges. Only the contract currency is accepted today (no exchange
-- rate); the column is there for when FX exists. A contract saved before this has no rows.
CREATE TABLE contract_other_conditions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL CHECK (line_no >= 1),
  description TEXT NOT NULL CHECK (length(trim(description)) > 0),
  direction TEXT NOT NULL DEFAULT 'deduct' CHECK (direction IN ('deduct', 'add')),
  amount NUMERIC(20, 5) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  UNIQUE (contract_id, line_no)
);
CREATE INDEX contract_other_conditions_contract
  ON contract_other_conditions (organisation_id, contract_id, line_no);

-- The invoice keeps the net of the contract's other pricing conditions it was calculated with: the
-- amount DEDUCTED (negative when the additions are larger), like charges_total. Existing invoices: 0.
ALTER TABLE invoices ADD COLUMN other_conditions_total NUMERIC(20, 2) NOT NULL DEFAULT 0;
