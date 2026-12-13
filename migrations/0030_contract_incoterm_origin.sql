-- Delivery terms and origin. Every column is nullable with no default: a contract written before this
-- migration reads them as NULL ("not set").
--   incoterm: one of the 11 Incoterms 2020 rules (checked by the service and here); incoterm_place: the named
--   place as printed in the contract; incoterm_version: '2020' (default when a rule is given) or '2010'.
--   Country of origin of an item: the ISO 3166 alpha-2 code plus the text as printed.
ALTER TABLE contracts
  ADD COLUMN incoterm TEXT CHECK (incoterm IS NULL OR incoterm IN ('EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP')),
  ADD COLUMN incoterm_place TEXT,
  ADD COLUMN incoterm_version TEXT CHECK (incoterm_version IS NULL OR incoterm_version IN ('2010', '2020'));

ALTER TABLE contract_items
  ADD COLUMN origin_country TEXT CHECK (origin_country IS NULL OR origin_country ~ '^[A-Z]{2}$'),
  ADD COLUMN origin_text TEXT;
