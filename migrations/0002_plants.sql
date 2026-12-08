-- Master data > Plants and storage locations. A company (legal entity) has plants; a plant has
-- storage locations. Goods receipts select a storage location (with its plant).
CREATE TABLE plants (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies (id) ON DELETE CASCADE,
  internal_number INTEGER NOT NULL,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  address TEXT,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (company_id, internal_number),
  UNIQUE (company_id, code)
);
CREATE INDEX plants_org ON plants (organisation_id, company_id);

CREATE TABLE storage_locations (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  plant_id TEXT NOT NULL REFERENCES plants (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (plant_id, code)
);
CREATE INDEX storage_locations_org ON storage_locations (organisation_id, plant_id);

-- Start data: one plant with one storage location for Hedgile Limited (also in db/reset-demo.sql).
INSERT INTO plants (id, organisation_id, company_id, internal_number, code, description, address) VALUES
  ('plt_hedgile_hk', 'org_hedgile', 'co_hedgile_limited', 1, 'HK01', 'Hong Kong trading plant',
   'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place, Central, Hong Kong');
INSERT INTO storage_locations (id, organisation_id, plant_id, code, description) VALUES
  ('sloc_hedgile_hk_main', 'org_hedgile', 'plt_hedgile_hk', 'MAIN', 'Main storage location');
