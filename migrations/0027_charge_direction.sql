-- Contract charges: the user chooses per charge whether it is deducted from the price or added to it.
-- The unit cost (amount_per_wmt) stays a positive number; the direction gives the sign. Every existing
-- charge was a deduction, so the default is 'deduct'. Invoice charges keep the direction they were
-- calculated with.
ALTER TABLE contract_charges
  ADD COLUMN direction TEXT NOT NULL DEFAULT 'deduct' CHECK (direction IN ('deduct', 'add'));

ALTER TABLE invoice_charges
  ADD COLUMN direction TEXT NOT NULL DEFAULT 'deduct' CHECK (direction IN ('deduct', 'add'));
