-- Contract type: a spot contract is one delivery (Hedgile makes its call-off itself), a term contract is called off
-- over time. Existing contracts stay NULL (not stated), never a default.
ALTER TABLE contracts
  ADD COLUMN contract_type TEXT CHECK (contract_type IS NULL OR contract_type IN ('spot', 'term'));

-- An automatic call-off is made and kept in step by Hedgile for a spot contract item. At most one per item.
ALTER TABLE call_offs ADD COLUMN automatic BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX call_offs_one_automatic_per_item ON call_offs (item_id) WHERE automatic;
