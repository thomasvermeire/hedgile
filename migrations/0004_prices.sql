-- Market Data: prices of the metal references (F5).
-- A price is a transaction: system_date is set by the database, posting_date is the date it counts for.
-- Prices are always stored in USD per kg; the reference's price_unit says how they are shown and
-- uploaded (USD/t for LME nickel, USD/lb for Metal Bulletin cobalt).

ALTER TABLE metal_references
  ADD COLUMN price_unit TEXT NOT NULL DEFAULT 'kg' CHECK (price_unit IN ('kg', 'lb', 'mt'));

UPDATE metal_references SET price_unit = 'mt' WHERE organisation_id = 'org_hedgile' AND id = 'ref_lme_ni_cash';
UPDATE metal_references SET price_unit = 'lb' WHERE organisation_id = 'org_hedgile' AND id = 'ref_mb_co_mbll';

CREATE TABLE prices (
  id TEXT PRIMARY KEY,
  -- Write order, exact even within one millisecond (system_date is not): the newest row is the latest update.
  seq BIGINT GENERATED ALWAYS AS IDENTITY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  metal_reference_id TEXT NOT NULL REFERENCES metal_references (id) ON DELETE CASCADE,
  price_date TEXT NOT NULL, -- the quote date (YYYY-MM-DD) the price is published for
  value NUMERIC(24, 12) NOT NULL CHECK (value > 0), -- USD per kg
  source_type TEXT NOT NULL CHECK (source_type IN ('manual', 'upload', 'connection')),
  file_name TEXT, -- name of the file an upload or the seed came from
  attachment_id TEXT REFERENCES attachments (id) ON DELETE SET NULL, -- the uploaded file, in R2
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  created_by TEXT REFERENCES users (id),
  UNIQUE (organisation_id, metal_reference_id, price_date)
);
CREATE INDEX prices_reference_date ON prices (organisation_id, metal_reference_id, price_date);

-- Holiday in the Excel Metal Quote Table that the base calendar lacks: MB Cobalt does not quote on
-- 26/12/2018 (Boxing Day), although a Wednesday.
INSERT INTO publication_holidays (id, organisation_id, calendar_id, date, name)
SELECT 'hol_mb_20181226', 'org_hedgile', 'cal_mb_co', '2018-12-26', 'Boxing Day'
WHERE EXISTS (SELECT 1 FROM publication_calendars WHERE id = 'cal_mb_co' AND organisation_id = 'org_hedgile')
ON CONFLICT DO NOTHING;

-- Prices from the Excel Metal Quote Table (sheet Metal_Quote_Table, USD/kg metal), 01/11/2018 to
-- 31/12/2018 only (January 2019 onwards is typed or uploaded live): LME daily cash settlement for
-- nickel and Metal Bulletin Low Grade Low (MBLL) for cobalt, on the rows marked "Quote Day".
-- Stored in USD/kg exactly as in the workbook; shown as USD/t (nickel) and USD/lb (cobalt).
INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, file_name, posting_date)
SELECT v.id, 'org_hedgile', v.ref, v.d, v.kg, 'upload', 'Metal Quote Table (seed)', v.d
FROM (VALUES
  ('prc_seed_ni_20181101', 'ref_lme_ni_cash', '2018-11-01', 11.555000000000::numeric),
  ('prc_seed_ni_20181102', 'ref_lme_ni_cash', '2018-11-02', 11.980000000000::numeric),
  ('prc_seed_ni_20181105', 'ref_lme_ni_cash', '2018-11-05', 11.680000000000::numeric),
  ('prc_seed_ni_20181106', 'ref_lme_ni_cash', '2018-11-06', 11.820000000000::numeric),
  ('prc_seed_ni_20181107', 'ref_lme_ni_cash', '2018-11-07', 11.670000000000::numeric),
  ('prc_seed_ni_20181108', 'ref_lme_ni_cash', '2018-11-08', 11.615000000000::numeric),
  ('prc_seed_ni_20181109', 'ref_lme_ni_cash', '2018-11-09', 11.470000000000::numeric),
  ('prc_seed_ni_20181112', 'ref_lme_ni_cash', '2018-11-12', 11.290000000000::numeric),
  ('prc_seed_ni_20181113', 'ref_lme_ni_cash', '2018-11-13', 11.370000000000::numeric),
  ('prc_seed_ni_20181114', 'ref_lme_ni_cash', '2018-11-14', 11.225000000000::numeric),
  ('prc_seed_ni_20181115', 'ref_lme_ni_cash', '2018-11-15', 11.340000000000::numeric),
  ('prc_seed_ni_20181116', 'ref_lme_ni_cash', '2018-11-16', 11.280000000000::numeric),
  ('prc_seed_ni_20181119', 'ref_lme_ni_cash', '2018-11-19', 11.200000000000::numeric),
  ('prc_seed_ni_20181120', 'ref_lme_ni_cash', '2018-11-20', 11.190000000000::numeric),
  ('prc_seed_ni_20181121', 'ref_lme_ni_cash', '2018-11-21', 11.085000000000::numeric),
  ('prc_seed_ni_20181122', 'ref_lme_ni_cash', '2018-11-22', 10.970000000000::numeric),
  ('prc_seed_ni_20181123', 'ref_lme_ni_cash', '2018-11-23', 10.710000000000::numeric),
  ('prc_seed_ni_20181126', 'ref_lme_ni_cash', '2018-11-26', 10.770000000000::numeric),
  ('prc_seed_ni_20181127', 'ref_lme_ni_cash', '2018-11-27', 10.710000000000::numeric),
  ('prc_seed_ni_20181128', 'ref_lme_ni_cash', '2018-11-28', 10.735000000000::numeric),
  ('prc_seed_ni_20181129', 'ref_lme_ni_cash', '2018-11-29', 10.890000000000::numeric),
  ('prc_seed_ni_20181130', 'ref_lme_ni_cash', '2018-11-30', 11.020000000000::numeric),
  ('prc_seed_ni_20181203', 'ref_lme_ni_cash', '2018-12-03', 8.150000000000::numeric),
  ('prc_seed_ni_20181204', 'ref_lme_ni_cash', '2018-12-04', 8.100000000000::numeric),
  ('prc_seed_ni_20181205', 'ref_lme_ni_cash', '2018-12-05', 8.050000000000::numeric),
  ('prc_seed_ni_20181206', 'ref_lme_ni_cash', '2018-12-06', 8.000000000000::numeric),
  ('prc_seed_ni_20181207', 'ref_lme_ni_cash', '2018-12-07', 8.000000000000::numeric),
  ('prc_seed_ni_20181210', 'ref_lme_ni_cash', '2018-12-10', 8.000000000000::numeric),
  ('prc_seed_ni_20181211', 'ref_lme_ni_cash', '2018-12-11', 7.900000000000::numeric),
  ('prc_seed_ni_20181212', 'ref_lme_ni_cash', '2018-12-12', 8.000000000000::numeric),
  ('prc_seed_ni_20181213', 'ref_lme_ni_cash', '2018-12-13', 7.950000000000::numeric),
  ('prc_seed_ni_20181214', 'ref_lme_ni_cash', '2018-12-14', 8.000000000000::numeric),
  ('prc_seed_ni_20181217', 'ref_lme_ni_cash', '2018-12-17', 10.935000000000::numeric),
  ('prc_seed_ni_20181218', 'ref_lme_ni_cash', '2018-12-18', 10.885000000000::numeric),
  ('prc_seed_ni_20181219', 'ref_lme_ni_cash', '2018-12-19', 10.775000000000::numeric),
  ('prc_seed_ni_20181220', 'ref_lme_ni_cash', '2018-12-20', 10.885000000000::numeric),
  ('prc_seed_ni_20181221', 'ref_lme_ni_cash', '2018-12-21', 10.785000000000::numeric),
  ('prc_seed_ni_20181224', 'ref_lme_ni_cash', '2018-12-24', 10.800000000000::numeric),
  ('prc_seed_ni_20181227', 'ref_lme_ni_cash', '2018-12-27', 10.650000000000::numeric),
  ('prc_seed_ni_20181228', 'ref_lme_ni_cash', '2018-12-28', 10.670000000000::numeric),
  ('prc_seed_ni_20181231', 'ref_lme_ni_cash', '2018-12-31', 10.595000000000::numeric),
  ('prc_seed_co_20181102', 'ref_mb_co_mbll', '2018-11-02', 44.500000000000::numeric),
  ('prc_seed_co_20181107', 'ref_mb_co_mbll', '2018-11-07', 42.000000000000::numeric),
  ('prc_seed_co_20181109', 'ref_mb_co_mbll', '2018-11-09', 41.000000000000::numeric),
  ('prc_seed_co_20181114', 'ref_mb_co_mbll', '2018-11-14', 40.000000000000::numeric),
  ('prc_seed_co_20181116', 'ref_mb_co_mbll', '2018-11-16', 39.500000000000::numeric),
  ('prc_seed_co_20181121', 'ref_mb_co_mbll', '2018-11-21', 38.000000000000::numeric),
  ('prc_seed_co_20181123', 'ref_mb_co_mbll', '2018-11-23', 36.000000000000::numeric),
  ('prc_seed_co_20181128', 'ref_mb_co_mbll', '2018-11-28', 34.000000000000::numeric),
  ('prc_seed_co_20181130', 'ref_mb_co_mbll', '2018-11-30', 32.000000000000::numeric),
  ('prc_seed_co_20181205', 'ref_mb_co_mbll', '2018-12-05', 30.500000000000::numeric),
  ('prc_seed_co_20181207', 'ref_mb_co_mbll', '2018-12-07', 30.500000000000::numeric),
  ('prc_seed_co_20181212', 'ref_mb_co_mbll', '2018-12-12', 30.500000000000::numeric),
  ('prc_seed_co_20181214', 'ref_mb_co_mbll', '2018-12-14', 30.500000000000::numeric),
  ('prc_seed_co_20181219', 'ref_mb_co_mbll', '2018-12-19', 31.000000000000::numeric),
  ('prc_seed_co_20181221', 'ref_mb_co_mbll', '2018-12-21', 31.500000000000::numeric),
  ('prc_seed_co_20181228', 'ref_mb_co_mbll', '2018-12-28', 32.000000000000::numeric)
) AS v (id, ref, d, kg)
JOIN metal_references r ON r.id = v.ref AND r.organisation_id = 'org_hedgile'
ON CONFLICT DO NOTHING;

INSERT INTO value_provenance (id, organisation_id, object_type, object_id, field, value, trigger, mode, formula, inputs)
SELECT 'prv_' || v.id, 'org_hedgile', 'price', v.id, 'value', v.shown || ' ' || v.unit, 'market', 'automatic',
  'uploaded price', jsonb_build_array(jsonb_build_object('name', 'uploaded price', 'value', v.shown, 'source', 'Metal Quote Table (seed)'))
FROM (VALUES
  ('prc_seed_ni_20181101', '11555.00', 'USD/t'),
  ('prc_seed_ni_20181102', '11980.00', 'USD/t'),
  ('prc_seed_ni_20181105', '11680.00', 'USD/t'),
  ('prc_seed_ni_20181106', '11820.00', 'USD/t'),
  ('prc_seed_ni_20181107', '11670.00', 'USD/t'),
  ('prc_seed_ni_20181108', '11615.00', 'USD/t'),
  ('prc_seed_ni_20181109', '11470.00', 'USD/t'),
  ('prc_seed_ni_20181112', '11290.00', 'USD/t'),
  ('prc_seed_ni_20181113', '11370.00', 'USD/t'),
  ('prc_seed_ni_20181114', '11225.00', 'USD/t'),
  ('prc_seed_ni_20181115', '11340.00', 'USD/t'),
  ('prc_seed_ni_20181116', '11280.00', 'USD/t'),
  ('prc_seed_ni_20181119', '11200.00', 'USD/t'),
  ('prc_seed_ni_20181120', '11190.00', 'USD/t'),
  ('prc_seed_ni_20181121', '11085.00', 'USD/t'),
  ('prc_seed_ni_20181122', '10970.00', 'USD/t'),
  ('prc_seed_ni_20181123', '10710.00', 'USD/t'),
  ('prc_seed_ni_20181126', '10770.00', 'USD/t'),
  ('prc_seed_ni_20181127', '10710.00', 'USD/t'),
  ('prc_seed_ni_20181128', '10735.00', 'USD/t'),
  ('prc_seed_ni_20181129', '10890.00', 'USD/t'),
  ('prc_seed_ni_20181130', '11020.00', 'USD/t'),
  ('prc_seed_ni_20181203', '8150.00', 'USD/t'),
  ('prc_seed_ni_20181204', '8100.00', 'USD/t'),
  ('prc_seed_ni_20181205', '8050.00', 'USD/t'),
  ('prc_seed_ni_20181206', '8000.00', 'USD/t'),
  ('prc_seed_ni_20181207', '8000.00', 'USD/t'),
  ('prc_seed_ni_20181210', '8000.00', 'USD/t'),
  ('prc_seed_ni_20181211', '7900.00', 'USD/t'),
  ('prc_seed_ni_20181212', '8000.00', 'USD/t'),
  ('prc_seed_ni_20181213', '7950.00', 'USD/t'),
  ('prc_seed_ni_20181214', '8000.00', 'USD/t'),
  ('prc_seed_ni_20181217', '10935.00', 'USD/t'),
  ('prc_seed_ni_20181218', '10885.00', 'USD/t'),
  ('prc_seed_ni_20181219', '10775.00', 'USD/t'),
  ('prc_seed_ni_20181220', '10885.00', 'USD/t'),
  ('prc_seed_ni_20181221', '10785.00', 'USD/t'),
  ('prc_seed_ni_20181224', '10800.00', 'USD/t'),
  ('prc_seed_ni_20181227', '10650.00', 'USD/t'),
  ('prc_seed_ni_20181228', '10670.00', 'USD/t'),
  ('prc_seed_ni_20181231', '10595.00', 'USD/t'),
  ('prc_seed_co_20181102', '98.1057', 'USD/lb'),
  ('prc_seed_co_20181107', '92.5942', 'USD/lb'),
  ('prc_seed_co_20181109', '90.3895', 'USD/lb'),
  ('prc_seed_co_20181114', '88.1849', 'USD/lb'),
  ('prc_seed_co_20181116', '87.0826', 'USD/lb'),
  ('prc_seed_co_20181121', '83.7757', 'USD/lb'),
  ('prc_seed_co_20181123', '79.3664', 'USD/lb'),
  ('prc_seed_co_20181128', '74.9572', 'USD/lb'),
  ('prc_seed_co_20181130', '70.5479', 'USD/lb'),
  ('prc_seed_co_20181205', '67.2410', 'USD/lb'),
  ('prc_seed_co_20181207', '67.2410', 'USD/lb'),
  ('prc_seed_co_20181212', '67.2410', 'USD/lb'),
  ('prc_seed_co_20181214', '67.2410', 'USD/lb'),
  ('prc_seed_co_20181219', '68.3433', 'USD/lb'),
  ('prc_seed_co_20181221', '69.4456', 'USD/lb'),
  ('prc_seed_co_20181228', '70.5479', 'USD/lb')
) AS v (id, shown, unit)
JOIN prices p ON p.id = v.id AND p.organisation_id = 'org_hedgile'
ON CONFLICT DO NOTHING;
