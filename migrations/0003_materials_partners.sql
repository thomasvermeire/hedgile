-- F4: material master data (typical analysis, payable metals, replenishment) and, further down,
-- business partners (vendors and customers).

-- Materials: internal number, classification, replenishment. Quantities are exact decimals in
-- `stock_uom` (read with ::text so they come back exact). Dangerous goods is locked: always false.
ALTER TABLE materials
  ADD COLUMN internal_number TEXT,
  ADD COLUMN product_family TEXT,
  ADD COLUMN subgroup TEXT,
  ADD COLUMN stock_uom TEXT NOT NULL DEFAULT 'kg',
  ADD COLUMN min_stock NUMERIC(20, 5),
  ADD COLUMN lead_time_days INTEGER,
  ADD COLUMN min_reorder NUMERIC(20, 5),
  ADD COLUMN dangerous_goods BOOLEAN NOT NULL DEFAULT false;
CREATE UNIQUE INDEX materials_internal_number
  ON materials (organisation_id, internal_number) WHERE internal_number IS NOT NULL;

-- Any number of payable metals per material (element symbols, in the order entered).
CREATE TABLE material_payable_metals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  material_id TEXT NOT NULL REFERENCES materials (id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (material_id, symbol)
);
CREATE INDEX material_payable_metals_material ON material_payable_metals (organisation_id, material_id, sort_order);

-- The material's typical analysis (quality stage TA): one line per element, as a percentage of the
-- wet (NWW) or dry (NDW) weight.
CREATE TABLE material_typical_analysis (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  material_id TEXT NOT NULL REFERENCES materials (id) ON DELETE CASCADE,
  element TEXT NOT NULL, -- 'Ni', 'Co', 'H2O'
  percentage NUMERIC(9, 5) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  basis TEXT NOT NULL CHECK (basis IN ('NWW', 'NDW')),
  sort_order INTEGER NOT NULL,
  UNIQUE (material_id, element)
);
CREATE INDEX material_typical_analysis_material ON material_typical_analysis (organisation_id, material_id, sort_order);

-- Business partners: vendors and customers. `id` is stable and what contracts reference;
-- `number` (V000001, C000001) is the readable number, unique per organisation and role.
CREATE TABLE business_partners (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('vendor', 'customer')),
  number TEXT NOT NULL,
  name TEXT NOT NULL,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  postal_code TEXT,
  country TEXT, -- ISO 3166-1 alpha-2
  contact_person TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  vat_number TEXT,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, role, number)
);
CREATE INDEX business_partners_org ON business_partners (organisation_id, role, number);
