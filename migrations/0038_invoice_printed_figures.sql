-- Confirm invoice draft: store all read fields (story 6b1d7e71). A provisional invoice confirmed from a
-- draft keeps what the document PRINTS, as printed: its header, weight lines, contained metals, metal price
-- lines and charge lines, next to the computed fields of F9 (which it fills from the printed totals). The
-- figures stay exact decimals with their printed scale (unconstrained NUMERIC keeps 1826.87200 and 48.00),
-- the units and bases as printed ($/MT, $/lb, $/WMT). Additive only: every new column is nullable with no
-- default, so an invoice created before (or from the invoice form) reads NULL and has no printed lines.

ALTER TABLE invoices
  -- 'printed': the figures were taken from the document, not worked out from lots (NULL = computed by F9).
  ADD COLUMN figures_source TEXT CHECK (figures_source IS NULL OR figures_source = 'printed'),
  ADD COLUMN due_date TEXT,
  -- 'printed': as read; 'payment_days': invoice date + the contract's payment days (provisional).
  ADD COLUMN due_date_source TEXT
    CHECK (due_date_source IS NULL OR due_date_source IN ('printed', 'payment_days')),
  ADD COLUMN pricing_month TEXT,
  ADD COLUMN seller TEXT,
  ADD COLUMN bill_to TEXT,
  ADD COLUMN attention TEXT,
  ADD COLUMN material_text TEXT,
  ADD COLUMN origin_text TEXT,
  ADD COLUMN incoterm_text TEXT,
  -- The contract number as printed and the label printed next to it (SALES CONTRACT NO).
  ADD COLUMN contract_reference TEXT,
  ADD COLUMN contract_reference_label TEXT,
  ADD COLUMN payment_reference TEXT,
  ADD COLUMN printed_total_wmt NUMERIC CHECK (printed_total_wmt IS NULL OR printed_total_wmt >= 0),
  ADD COLUMN printed_moisture_pct NUMERIC
    CHECK (printed_moisture_pct IS NULL OR (printed_moisture_pct >= 0 AND printed_moisture_pct <= 100)),
  ADD COLUMN printed_dmt NUMERIC CHECK (printed_dmt IS NULL OR printed_dmt >= 0);

-- One row per weight line printed (container type | unit | wet weight).
CREATE TABLE invoice_weight_lines (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  container_type TEXT NOT NULL,
  unit TEXT NOT NULL,
  wet_weight NUMERIC NOT NULL CHECK (wet_weight >= 0),
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, sort_order)
);
CREATE INDEX invoice_weight_lines_invoice ON invoice_weight_lines (organisation_id, invoice_id, sort_order);

-- One row per contained metal printed (element | grade % | contained quantity | unit).
CREATE TABLE invoice_contained_metals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  element TEXT NOT NULL,
  grade_pct NUMERIC NOT NULL CHECK (grade_pct >= 0 AND grade_pct <= 100),
  quantity NUMERIC NOT NULL CHECK (quantity >= 0),
  unit TEXT NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, element)
);
CREATE INDEX invoice_contained_metals_invoice
  ON invoice_contained_metals (organisation_id, invoice_id, sort_order);

-- One row per metal price line printed (metal | price unit | unit price | payable % | payable amount).
CREATE TABLE invoice_price_lines (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  metal TEXT NOT NULL,
  price_unit TEXT NOT NULL,
  unit_price NUMERIC NOT NULL CHECK (unit_price >= 0),
  payable_pct NUMERIC NOT NULL CHECK (payable_pct >= 0 AND payable_pct <= 100),
  payable_amount NUMERIC NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, metal)
);
CREATE INDEX invoice_price_lines_invoice ON invoice_price_lines (organisation_id, invoice_id, sort_order);

-- One row per charge line printed (name | unit basis | rate | amount | final). The amount is signed as
-- printed (a deduction in brackets is negative); a line settled on the final invoice has no amount.
CREATE TABLE invoice_printed_charges (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  invoice_id TEXT NOT NULL REFERENCES invoices (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  unit_basis TEXT,
  rate NUMERIC,
  amount NUMERIC,
  on_final BOOLEAN NOT NULL,
  sort_order INTEGER NOT NULL,
  UNIQUE (invoice_id, code),
  CHECK (NOT on_final OR amount IS NULL)
);
CREATE INDEX invoice_printed_charges_invoice
  ON invoice_printed_charges (organisation_id, invoice_id, sort_order);
