-- Hedgile schema for Neon Postgres: the final shape of the former D1 migrations 0001-0006.
-- Every organisation-owned table carries organisation_id; the *.server.ts modules always filter on it.
-- Conventions: ids are TEXT; timestamps are ISO-8601 TEXT (now_iso()); dates are TEXT 'YYYY-MM-DD';
-- exact decimals stay TEXT (src/units does the arithmetic); flags are BOOLEAN; JSON columns are JSONB.
-- The runner (scripts/migrate.ts) creates schema_migrations itself.

-- Current UTC time in the format the app has always stored: 2026-12-07T09:30:00.123Z
CREATE FUNCTION now_iso() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') $$;

-- Organisations (tenants). test_mode allows future posting dates (see src/posting/).
CREATE TABLE organisations (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  base_currency TEXT NOT NULL DEFAULT 'USD',
  created_at TEXT NOT NULL DEFAULT now_iso(),
  test_mode BOOLEAN NOT NULL DEFAULT false
);

-- Users signed in through LaimonID, identified by (issuer, subject).
-- session_version: bumping it signs out every older session of the user.
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  last_sign_in_at TEXT,
  session_version INTEGER NOT NULL DEFAULT 0,
  UNIQUE (issuer, subject)
);
CREATE INDEX users_email ON users (email);

-- A membership with user_id NULL is an invitation, claimed on first sign-in by email.
CREATE TABLE memberships (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users (id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, email)
);
CREATE INDEX memberships_user ON memberships (user_id);

-- Master data > Companies (legal entities). `address` stays the one-line address (Laimon drafts fill it);
-- the card prefers the separate fields. base_currency is shown locked on the card and changed only in
-- Settings > Currencies; reporting_currency NULL means "follows the base currency".
CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  country TEXT,
  vat_number TEXT,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  legal_name TEXT,
  commercial_name TEXT,
  address_line_1 TEXT,
  address_line_2 TEXT,
  city TEXT,
  postal_code TEXT,
  state_province TEXT,
  registration_number TEXT,
  website TEXT,
  contact_person TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  stock_valuation_method TEXT CHECK (stock_valuation_method IN ('WAVG', 'Batch', 'FIFO', 'LIFO')),
  base_currency TEXT NOT NULL DEFAULT 'USD',
  reporting_currency TEXT
);
CREATE INDEX companies_org ON companies (organisation_id, name);

-- Master data > Materials.
CREATE TABLE materials (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  metal TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, code)
);

-- The metal catalogue of an organisation (Settings > Markets > Metals).
-- A metal is a "book metal" when it has a row in book_metals; otherwise it is market-only.
CREATE TABLE metals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  symbol TEXT NOT NULL, -- periodic-table symbol, e.g. 'Ni'
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, symbol)
);

-- Settings > Books: metals the organisation keeps books for, with base UoM and currency.
CREATE TABLE book_metals (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  metal_id TEXT NOT NULL REFERENCES metals (id) ON DELETE CASCADE,
  base_uom TEXT NOT NULL, -- e.g. 'kg', 'lb', 'mt'
  base_currency TEXT NOT NULL, -- ISO 4217, e.g. 'USD'
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, metal_id)
);

-- Active/inactive periods of a book metal. valid_to NULL = open-ended.
CREATE TABLE book_metal_periods (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  book_metal_id TEXT NOT NULL REFERENCES book_metals (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive')),
  valid_from TEXT NOT NULL, -- YYYY-MM-DD
  valid_to TEXT, -- YYYY-MM-DD, inclusive; NULL = indefinitely
  created_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX book_metal_periods_metal ON book_metal_periods (organisation_id, book_metal_id, valid_from);

-- Market Data > Metals shows one menu entry per active reference (a published price series).
-- `source` is the publisher (e.g. 'LME', 'MB'); `source_type` is how prices arrive.
CREATE TABLE metal_references (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  metal TEXT NOT NULL,
  name TEXT NOT NULL,
  source TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  metal_id TEXT REFERENCES metals (id),
  source_type TEXT NOT NULL DEFAULT 'manual' CHECK (source_type IN ('manual', 'upload', 'connection')),
  UNIQUE (organisation_id, name)
);

-- Settings > Calendars: on which weekdays a reference publishes prices, and its holidays.
CREATE TABLE publication_calendars (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id) ON DELETE CASCADE,
  weekdays TEXT NOT NULL, -- ISO weekday numbers, comma-separated: '1,2,3,4,5' = Monday-Friday
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, metal_reference_id)
);
CREATE TABLE publication_holidays (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  calendar_id TEXT NOT NULL REFERENCES publication_calendars (id) ON DELETE CASCADE,
  date TEXT NOT NULL, -- YYYY-MM-DD
  name TEXT,
  UNIQUE (calendar_id, date)
);

-- Settings > Quality stages.
CREATE TABLE quality_stages (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  code TEXT NOT NULL, -- two letters, e.g. 'TA'
  name TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'inactive', 'locked')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (organisation_id, code)
);

-- Settings > Parameters: named organisation settings (e.g. the three-way-match tolerance).
-- Changes are logged in audit_log with the old and new value.
CREATE TABLE organisation_parameters (
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  updated_by TEXT REFERENCES users (id),
  PRIMARY KEY (organisation_id, key)
);

-- Files in R2 attached to an object.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_by TEXT REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX attachments_object ON attachments (organisation_id, object_type, object_id);

-- What Laimon read from a document, waiting for the user to check and confirm.
-- fields is JSON: per field { value, confidence, evidence }.
CREATE TABLE extraction_drafts (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id),
  kind TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'confirmed', 'discarded')),
  r2_key TEXT NOT NULL,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  fields JSONB NOT NULL,
  object_id TEXT,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  confirmed_at TEXT
);

-- The audit trail. details is JSON (nullable).
CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  -- Write order, exact even within one millisecond (created_at is not).
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  user_id TEXT REFERENCES users (id),
  action TEXT NOT NULL,
  object_type TEXT NOT NULL,
  object_id TEXT,
  details JSONB,
  created_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX audit_log_org ON audit_log (organisation_id, created_at);

-- Provenance behind every stored or calculated value: what triggered it, whether it was
-- automatic or manual, the formula and inputs for calculated values, who and when.
-- Rows are only ever added; the latest row per (object, field) is the current provenance.
CREATE TABLE value_provenance (
  id TEXT PRIMARY KEY,
  -- Write order, exact even within one millisecond (created_at is not).
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  field TEXT NOT NULL,
  value TEXT NOT NULL,
  trigger TEXT NOT NULL CHECK (trigger IN ('market', 'quantity', 'quality', 'pricing_conditions', 'manual')),
  mode TEXT NOT NULL CHECK (mode IN ('automatic', 'manual')),
  formula TEXT,
  inputs JSONB, -- ordered [{ name, value, source? }]
  user_id TEXT REFERENCES users (id),
  created_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX value_provenance_lookup
  ON value_provenance (organisation_id, object_type, object_id, field, created_at);

-- Start data for organisation Hedgile, so production has it after this migration.
-- db/reset-demo.sql restores the same data in the demo.
INSERT INTO organisations (id, slug, name, base_currency) VALUES ('org_hedgile', 'hedgile', 'Hedgile', 'USD');

INSERT INTO companies (id, organisation_id, name, legal_name, commercial_name, country,
  address_line_1, address_line_2, city, state_province, contact_person, stock_valuation_method,
  base_currency, address) VALUES
  ('co_hedgile_limited', 'org_hedgile', 'Hedgile Limited', 'Hedgile Limited', 'Hedgile Limited', 'HK',
   'Suite 2108, 21/F', 'Two Exchange Square, 8 Connaught Place', 'Central', 'Hong Kong', 'Ingrid Ingot',
   'WAVG', 'USD', 'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place, Central, Hong Kong');

INSERT INTO metals (id, organisation_id, symbol, name) VALUES
  ('mtl_ni', 'org_hedgile', 'Ni', 'Nickel'),
  ('mtl_co', 'org_hedgile', 'Co', 'Cobalt');
INSERT INTO book_metals (id, organisation_id, metal_id, base_uom, base_currency) VALUES
  ('bkm_ni', 'org_hedgile', 'mtl_ni', 'kg', 'USD'),
  ('bkm_co', 'org_hedgile', 'mtl_co', 'kg', 'USD');
INSERT INTO book_metal_periods (id, organisation_id, book_metal_id, status, valid_from, valid_to) VALUES
  ('bkp_ni_1', 'org_hedgile', 'bkm_ni', 'active', '2018-12-01', NULL),
  ('bkp_co_1', 'org_hedgile', 'bkm_co', 'active', '2018-12-01', NULL);

INSERT INTO metal_references (id, organisation_id, metal, metal_id, name, source, source_type, active) VALUES
  ('ref_lme_ni_cash', 'org_hedgile', 'Nickel', 'mtl_ni', 'LME Nickel Cash Settlement', 'LME', 'upload', true),
  ('ref_mb_co_mbll', 'org_hedgile', 'Cobalt', 'mtl_co', 'Metal Bulletin Low Grade Low (MBLL)', 'MB', 'upload', true);

INSERT INTO publication_calendars (id, organisation_id, metal_reference_id, weekdays) VALUES
  ('cal_lme_ni', 'org_hedgile', 'ref_lme_ni_cash', '1,2,3,4,5'),
  ('cal_mb_co', 'org_hedgile', 'ref_mb_co_mbll', '3,5');
INSERT INTO publication_holidays (id, organisation_id, calendar_id, date, name) VALUES
  ('hol_lme_20181225', 'org_hedgile', 'cal_lme_ni', '2018-12-25', 'Christmas Day'),
  ('hol_lme_20181226', 'org_hedgile', 'cal_lme_ni', '2018-12-26', 'Boxing Day'),
  ('hol_lme_20190101', 'org_hedgile', 'cal_lme_ni', '2019-01-01', 'New Year''s Day'),
  ('hol_lme_20190419', 'org_hedgile', 'cal_lme_ni', '2019-04-19', 'Good Friday'),
  ('hol_lme_20190422', 'org_hedgile', 'cal_lme_ni', '2019-04-22', 'Easter Monday'),
  ('hol_lme_20190506', 'org_hedgile', 'cal_lme_ni', '2019-05-06', 'Early May bank holiday'),
  ('hol_lme_20190527', 'org_hedgile', 'cal_lme_ni', '2019-05-27', 'Spring bank holiday'),
  ('hol_lme_20190826', 'org_hedgile', 'cal_lme_ni', '2019-08-26', 'Summer bank holiday'),
  -- MB does not publish on Good Friday (April 2019 then has 7 MB days, as in the Excel model)
  ('hol_mb_20190419', 'org_hedgile', 'cal_mb_co', '2019-04-19', 'Good Friday');

INSERT INTO quality_stages (id, organisation_id, code, name, description, status, sort_order) VALUES
  ('qs_ta', 'org_hedgile', 'TA', 'Typical', 'Typical analysis, material-based', 'active', 1),
  ('qs_pa', 'org_hedgile', 'PA', 'Provisional', 'Provisional analysis', 'active', 2),
  ('qs_la', 'org_hedgile', 'LA', 'Lab', 'Own laboratory analysis', 'locked', 3),
  ('qs_ex', 'org_hedgile', 'EX', 'Exchange', 'Exchange of results between buyer and seller', 'locked', 4),
  ('qs_va', 'org_hedgile', 'VA', 'Vendor', 'Vendor analysis', 'locked', 5),
  ('qs_ua', 'org_hedgile', 'UA', 'Umpire', 'Umpire analysis', 'locked', 6),
  ('qs_fa', 'org_hedgile', 'FA', 'Final', 'Final analysis', 'active', 7),
  ('qs_is', 'org_hedgile', 'IS', 'ISO', 'ISO standard analysis', 'locked', 8);

INSERT INTO organisation_parameters (organisation_id, key, value) VALUES
  ('org_hedgile', 'three_way_match_tolerance_pct', '5');
