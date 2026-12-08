-- F8: value snapshots. On every event of a contract (contracting, goods receipt, quality update,
-- provisional invoice, market update, final invoice) the value of the contract is stored, split into
-- metal and non-metal, with the inputs it was calculated from. The variance waterfall attributes the
-- change between two snapshots one driver at a time (src/snapshots/model.ts).
-- Values are exact decimals rounded to 2 places (read with ::text); `inputs` is JSONB (SnapshotInputs).

CREATE TABLE value_snapshots (
  id TEXT PRIMARY KEY,
  seq BIGINT GENERATED ALWAYS AS IDENTITY, -- the order the events were recorded in
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'contracting', 'goods_receipt', 'quality_update', 'provisional_invoice', 'market_update', 'final_invoice'
  )),
  object_type TEXT NOT NULL, -- what the event is: contract, lot, analysis, invoice, price or metal_reference
  object_id TEXT NOT NULL,
  label TEXT NOT NULL, -- e.g. "Provisional invoice PI000001"
  event_date TEXT NOT NULL, -- the posting date of the event
  currency TEXT NOT NULL,
  metal_value NUMERIC(24, 2) NOT NULL,
  non_metal_value NUMERIC(24, 2) NOT NULL,
  total_value NUMERIC(24, 2) NOT NULL,
  inputs JSONB NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id)
);
CREATE INDEX value_snapshots_contract ON value_snapshots (organisation_id, contract_id, seq);
