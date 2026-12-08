-- F10: assisted linking of documents. The references a document prints (the counterparty's contract
-- number, their own reference, the inspector's number) are kept next to our own numbers, so Laimon
-- can propose the contract and delivery a document belongs to.

-- Item 1: contracts. external_number is the number the counterparty uses for the contract (P118317, also
-- the "client reference" on certificates); counterparty_reference is the counterparty's own reference
-- on their documents (Glencore 54917731).
ALTER TABLE contracts
  ADD COLUMN external_number TEXT,
  ADD COLUMN counterparty_reference TEXT;
CREATE INDEX contracts_external_number ON contracts (organisation_id, upper(external_number));

-- Inspection lots: the inspector's number for the inspection (MM/52651), printed on the certificates.
ALTER TABLE inspection_lots ADD COLUMN external_number TEXT;
CREATE INDEX inspection_lots_external_number ON inspection_lots (organisation_id, upper(external_number));

-- Item 2: certificates keep the number printed on them (MM/52651, GLN-COA-2019-0052) next to ours (CE000001).
ALTER TABLE certificates ADD COLUMN external_number TEXT;
CREATE INDEX certificates_external_number ON certificates (organisation_id, upper(external_number));

-- Item 3: a final invoice settles one specific provisional invoice; that provisional payment is deducted.
-- A provisional invoice is settled at most once.
ALTER TABLE invoices ADD COLUMN settles_invoice_id TEXT REFERENCES invoices (id) ON DELETE SET NULL;
CREATE UNIQUE INDEX invoices_settles_once ON invoices (settles_invoice_id) WHERE settles_invoice_id IS NOT NULL;
