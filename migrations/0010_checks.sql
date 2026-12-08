-- F10: checks. The contract's quality table gets limits, so a lot's analysis can be checked against
-- the contract. `percentage` stays the contract's typical value; min_pct / max_pct are the limits
-- (either may be NULL: no lower / no upper limit; both NULL: the element has no limit).
ALTER TABLE contract_item_quality
  ADD COLUMN min_pct NUMERIC(9, 5) CHECK (min_pct IS NULL OR (min_pct >= 0 AND min_pct <= 100)),
  ADD COLUMN max_pct NUMERIC(9, 5) CHECK (max_pct IS NULL OR (max_pct >= 0 AND max_pct <= 100)),
  ADD CONSTRAINT contract_item_quality_limits CHECK (min_pct IS NULL OR max_pct IS NULL OR min_pct <= max_pct);
