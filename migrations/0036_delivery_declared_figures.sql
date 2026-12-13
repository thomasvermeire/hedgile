-- Declared figures of a delivery (story 6b1e8df8): what a shipment is known by before discharge, weighing
-- and sampling give its lots. Every column is nullable with no default: unknown is NULL, never 0.
-- The wet weight as declared (in its unit), where it comes from, and the figures Hedgile works out from it
-- in kg (NWW = the declared weight in kg; NDW = NWW x (1 - H2O % / 100), NULL while H2O % is not known).
ALTER TABLE deliveries
  ADD COLUMN declared_quantity NUMERIC(20, 5) CHECK (declared_quantity IS NULL OR declared_quantity > 0),
  ADD COLUMN declared_unit TEXT CHECK (declared_unit IS NULL OR declared_unit IN ('kg', 'lb', 'mt')),
  ADD COLUMN declared_source TEXT CHECK (declared_source IS NULL OR declared_source IN
    ('seller_declaration', 'bill_of_lading', 'draft_survey', 'provisional_invoice')),
  ADD COLUMN declared_nww_kg NUMERIC(20, 5),
  ADD COLUMN declared_ndw_kg NUMERIC(20, 5),
  ADD CONSTRAINT deliveries_declared_unit_with_quantity
    CHECK ((declared_quantity IS NULL) = (declared_unit IS NULL));

-- The declared moisture and provisional assays of a delivery: one analysis per delivery under a quality
-- stage (PA by default). F9 analyses belong to a lot (analyses.lot_id NOT NULL), so the delivery has its own.
CREATE TABLE delivery_analyses (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL UNIQUE REFERENCES deliveries (id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL REFERENCES quality_stages (id),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id)
);
CREATE INDEX delivery_analyses_contract ON delivery_analyses (organisation_id, contract_id);

-- H2O on NWW, metals on NDW (as lots). kg = the contained metal (NDW x % / 100), NULL for H2O and while the
-- delivery has no NDW.
CREATE TABLE delivery_analysis_elements (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  analysis_id TEXT NOT NULL REFERENCES delivery_analyses (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  percentage NUMERIC(9, 5) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  basis TEXT NOT NULL CHECK (basis IN ('NWW', 'NDW')),
  kg NUMERIC(20, 5),
  sort_order INTEGER NOT NULL,
  UNIQUE (analysis_id, element)
);
CREATE INDEX delivery_analysis_elements_analysis
  ON delivery_analysis_elements (organisation_id, analysis_id, sort_order);
