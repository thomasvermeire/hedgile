-- F9: process objects. Item 1: purchase and sales contracts with items and pricing conditions,
-- and the pricing lines created from them (what the hedging engine reads).
-- Quantities and percentages are exact decimals (read with ::text); dates are ISO text.

CREATE TABLE contracts (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  direction TEXT NOT NULL CHECK (direction IN ('purchase', 'sales')),
  number TEXT NOT NULL, -- PC000001 (purchase), SC000001 (sales)
  partner_id TEXT NOT NULL REFERENCES business_partners (id), -- a vendor for purchase, a customer for sales
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  currency TEXT NOT NULL,
  provisional_pct NUMERIC(9, 5) NOT NULL DEFAULT 90 CHECK (provisional_pct >= 0 AND provisional_pct <= 100),
  fixed_costs NUMERIC(20, 5) CHECK (fixed_costs IS NULL OR fixed_costs >= 0), -- per contract, in `currency`
  freight_reimbursement NUMERIC(20, 5) CHECK (freight_reimbursement IS NULL OR freight_reimbursement >= 0),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, number),
  CHECK (end_date >= start_date)
);
CREATE INDEX contracts_org ON contracts (organisation_id, direction, number);

-- Charges per wet metric ton (WMT): S&H, TC, ... one line per code.
CREATE TABLE contract_charges (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  description TEXT,
  amount_per_wmt NUMERIC(20, 5) NOT NULL CHECK (amount_per_wmt >= 0),
  sort_order INTEGER NOT NULL,
  UNIQUE (contract_id, code)
);
CREATE INDEX contract_charges_contract ON contract_charges (organisation_id, contract_id, sort_order);

-- What one delivery may hold at most per container type (e.g. 80 for QNVU/RNOU, 90 for half height), in WMT.
CREATE TABLE contract_container_limits (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  container_type TEXT NOT NULL,
  max_wmt NUMERIC(20, 5) NOT NULL CHECK (max_wmt > 0),
  sort_order INTEGER NOT NULL,
  UNIQUE (contract_id, container_type)
);
CREATE INDEX contract_container_limits_contract ON contract_container_limits (organisation_id, contract_id, sort_order);

CREATE TABLE contract_items (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  line_no INTEGER NOT NULL,
  material_id TEXT NOT NULL REFERENCES materials (id),
  quantity NUMERIC(20, 5) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  tolerance_pct NUMERIC(9, 5) NOT NULL DEFAULT 0 CHECK (tolerance_pct >= 0 AND tolerance_pct <= 100), -- +/- of the quantity
  quality_spec TEXT, -- free text, e.g. "Ni min 98.5%"
  UNIQUE (contract_id, line_no)
);
CREATE INDEX contract_items_contract ON contract_items (organisation_id, contract_id, line_no);

-- The quality the item is bought or sold on, one line per element (starts as the material's typical analysis).
CREATE TABLE contract_item_quality (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES contract_items (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  percentage NUMERIC(9, 5) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  basis TEXT NOT NULL CHECK (basis IN ('NWW', 'NDW')),
  sort_order INTEGER NOT NULL,
  UNIQUE (item_id, element)
);
CREATE INDEX contract_item_quality_item ON contract_item_quality (organisation_id, item_id, sort_order);

-- Pricing conditions: per metal of an item, which reference prices it, how much is payable and the
-- quotational period (QP) rule. qp_rule: spot | first_n_business_days | month_average | fixed_month.
--   spot                    the price on the pricing date
--   first_n_business_days   the average of the first qp_n business days of the QP month
--   month_average           the average of the whole QP month
--   fixed_month             the QP month is qp_month (YYYY-MM)
-- For every rule but spot and fixed_month the QP month is the delivery month plus qp_offset months
-- (M = 0, M+1 = 1, ...). `quantity` and `unit` are what is priced under this condition.
CREATE TABLE contract_pricing_conditions (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES contract_items (id) ON DELETE CASCADE,
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id),
  metal TEXT NOT NULL, -- the reference's metal (e.g. Nickel), copied so a line reads on its own
  payable_pct NUMERIC(9, 5) NOT NULL CHECK (payable_pct >= 0 AND payable_pct <= 100),
  qp_rule TEXT NOT NULL CHECK (qp_rule IN ('spot', 'first_n_business_days', 'month_average', 'fixed_month')),
  qp_n INTEGER CHECK (qp_n IS NULL OR qp_n > 0),
  qp_offset INTEGER CHECK (qp_offset IS NULL OR qp_offset >= 0),
  qp_month TEXT,
  quantity NUMERIC(20, 5) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (item_id, metal_reference_id)
);
CREATE INDEX contract_pricing_conditions_item ON contract_pricing_conditions (organisation_id, item_id, sort_order);

-- Pricing lines: one per pricing condition, created and kept in step when the contract is saved.
-- This is what the hedging engine (F6) reads. A line keeps its id while its condition exists.
CREATE TABLE pricing_lines (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES contract_items (id) ON DELETE CASCADE,
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id),
  metal TEXT NOT NULL,
  payable_pct NUMERIC(9, 5) NOT NULL,
  qp_rule TEXT NOT NULL,
  qp_n INTEGER,
  qp_offset INTEGER,
  qp_month TEXT,
  quantity NUMERIC(20, 5) NOT NULL,
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'priced')),
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  UNIQUE (item_id, metal_reference_id)
);
CREATE INDEX pricing_lines_contract ON pricing_lines (organisation_id, contract_id);

-- Item 2: call-offs, deliveries and lots. A contract holds n call-offs (each for one item), a
-- call-off n deliveries, a delivery n lots. Weights are stored in kg (exact decimals).

CREATE TABLE call_offs (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES contract_items (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- <contract number>/<nn>
  quantity NUMERIC(20, 5) NOT NULL CHECK (quantity > 0),
  unit TEXT NOT NULL,
  call_off_date TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (contract_id, number)
);
CREATE INDEX call_offs_contract ON call_offs (organisation_id, contract_id, number);

CREATE TABLE deliveries (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  call_off_id TEXT NOT NULL REFERENCES call_offs (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- <call-off number>/<n>
  delivery_date TEXT NOT NULL,
  container_type TEXT,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (call_off_id, number)
);
CREATE INDEX deliveries_contract ON deliveries (organisation_id, contract_id, number);
CREATE INDEX deliveries_call_off ON deliveries (organisation_id, call_off_id);

-- A lot: NWW (wet weight), H2O %, NDW (dry weight = NWW x (1 - H2O % / 100)) and the metal content
-- per element (percentage of NDW and kg), where it is stored and when it arrived.
CREATE TABLE lots (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL REFERENCES deliveries (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- <delivery number>/<n>
  nww_kg NUMERIC(20, 5) NOT NULL CHECK (nww_kg > 0),
  h2o_pct NUMERIC(9, 5) NOT NULL CHECK (h2o_pct >= 0 AND h2o_pct < 100),
  ndw_kg NUMERIC(20, 5) NOT NULL CHECK (ndw_kg > 0),
  storage_location_id TEXT REFERENCES storage_locations (id),
  delivery_date TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (delivery_id, number)
);
CREATE INDEX lots_contract ON lots (organisation_id, contract_id, number);
CREATE INDEX lots_delivery ON lots (organisation_id, delivery_id);

CREATE TABLE lot_elements (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  percentage NUMERIC(9, 5) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  kg NUMERIC(20, 5) NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (lot_id, element)
);
CREATE INDEX lot_elements_lot ON lot_elements (organisation_id, lot_id, sort_order);

-- Item 3: quality. Inspection lots (per delivery, optionally one lot), analyses per lot and quality
-- stage with every element, and certificates linked to an inspection lot and a lot.
-- The active quality of a lot is its FA analysis if present, else PA, else TA.

CREATE TABLE inspection_lots (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL REFERENCES deliveries (id) ON DELETE CASCADE,
  lot_id TEXT REFERENCES lots (id) ON DELETE CASCADE, -- NULL: the whole delivery is inspected
  number TEXT NOT NULL, -- IL000001
  inspector TEXT NOT NULL,
  inspection_date TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (organisation_id, number)
);
CREATE INDEX inspection_lots_delivery ON inspection_lots (organisation_id, delivery_id);

-- One analysis per lot and stage; its elements (H2O on NWW, metals on NDW, as the typical analysis).
CREATE TABLE analyses (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots (id) ON DELETE CASCADE,
  stage_id TEXT NOT NULL REFERENCES quality_stages (id),
  inspection_lot_id TEXT REFERENCES inspection_lots (id) ON DELETE SET NULL,
  analysis_date TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (lot_id, stage_id)
);
CREATE INDEX analyses_lot ON analyses (organisation_id, lot_id);
CREATE INDEX analyses_contract ON analyses (organisation_id, contract_id);

CREATE TABLE analysis_elements (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  analysis_id TEXT NOT NULL REFERENCES analyses (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  percentage NUMERIC(9, 5) NOT NULL CHECK (percentage >= 0 AND percentage <= 100),
  basis TEXT NOT NULL CHECK (basis IN ('NWW', 'NDW')),
  sort_order INTEGER NOT NULL,
  UNIQUE (analysis_id, element)
);
CREATE INDEX analysis_elements_analysis ON analysis_elements (organisation_id, analysis_id, sort_order);

CREATE TABLE certificates (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  inspection_lot_id TEXT NOT NULL REFERENCES inspection_lots (id) ON DELETE CASCADE,
  lot_id TEXT NOT NULL REFERENCES lots (id) ON DELETE CASCADE,
  analysis_id TEXT REFERENCES analyses (id) ON DELETE SET NULL,
  number TEXT NOT NULL, -- CE000001
  kind TEXT NOT NULL CHECK (kind IN ('COA', 'COI')), -- certificate of analysis / of inspection
  issuer TEXT NOT NULL,
  issued_date TEXT NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (organisation_id, number)
);
CREATE INDEX certificates_lot ON certificates (organisation_id, lot_id);
CREATE INDEX certificates_inspection_lot ON certificates (organisation_id, inspection_lot_id);

-- Item 4: provisional and final invoices, stored against a contract (and optionally a delivery).
-- Readable from the contract while the Invoices menu entries stay locked.
--   metals line amount   = NDW x assay % x payable % x price per mt / 1000 (rounded once, 2 decimals)
--   charge amount        = NWW in WMT x charge per WMT
--   total                = metals - charges - fixed costs + freight reimbursement
--   amount due           = total x invoiced % (provisional) / total less provisional invoices (final)
CREATE TABLE invoices (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  contract_id TEXT NOT NULL REFERENCES contracts (id) ON DELETE CASCADE,
  delivery_id TEXT REFERENCES deliveries (id) ON DELETE CASCADE,
  number TEXT NOT NULL, -- PI000001 (purchase), SI000001 (sales)
  external_number TEXT, -- the number on the counterparty's invoice
  kind TEXT NOT NULL CHECK (kind IN ('provisional', 'final')),
  invoice_date TEXT NOT NULL,
  currency TEXT NOT NULL,
  nww_kg NUMERIC(20, 5) NOT NULL CHECK (nww_kg >= 0),
  ndw_kg NUMERIC(20, 5) NOT NULL CHECK (ndw_kg >= 0),
  fixed_costs NUMERIC(20, 5) NOT NULL DEFAULT 0,
  freight_reimbursement NUMERIC(20, 5) NOT NULL DEFAULT 0,
  metals_total NUMERIC(20, 2) NOT NULL,
  charges_total NUMERIC(20, 2) NOT NULL,
  total NUMERIC(20, 2) NOT NULL,
  invoiced_pct NUMERIC(9, 5) NOT NULL,
  provisional_paid NUMERIC(20, 2) NOT NULL DEFAULT 0, -- provisional invoices a final one settles
  amount_due NUMERIC(20, 2) NOT NULL,
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (organisation_id, number)
);
CREATE INDEX invoices_contract ON invoices (organisation_id, contract_id, number);
CREATE INDEX invoices_delivery ON invoices (organisation_id, delivery_id);

CREATE TABLE invoice_lines (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  assay_pct NUMERIC(9, 5) NOT NULL,
  contained_kg NUMERIC(20, 5) NOT NULL,
  payable_pct NUMERIC(9, 5) NOT NULL,
  payable_kg NUMERIC(20, 5) NOT NULL,
  metal_price NUMERIC(20, 5) NOT NULL, -- per mt, in the invoice currency
  amount NUMERIC(20, 2) NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, element)
);
CREATE INDEX invoice_lines_invoice ON invoice_lines (organisation_id, invoice_id, sort_order);

CREATE TABLE invoice_charges (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  amount_per_wmt NUMERIC(20, 5) NOT NULL,
  amount NUMERIC(20, 2) NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, code)
);
CREATE INDEX invoice_charges_invoice ON invoice_charges (organisation_id, invoice_id, sort_order);

-- Contract fields of the owner's workbook (sheets PO/SO): the spot exchange rate to the base currency
-- and the contract delivery date.
ALTER TABLE contracts
  ADD COLUMN spot_exchange_rate NUMERIC(20, 10) NOT NULL DEFAULT 1 CHECK (spot_exchange_rate > 0),
  ADD COLUMN delivery_date TEXT;
