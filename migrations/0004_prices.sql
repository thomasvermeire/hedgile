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

-- Prices from the Excel Metal Quote Table, 01/11/2018 to 31/12/2018 only (January 2019 onwards
-- is typed or uploaded live). Stored in USD/kg: LME nickel is quoted in USD/t, MB cobalt in USD/lb.
-- NOTE: placeholder values within the ranges of that period; replace them with the Excel figures.
INSERT INTO prices (id, organisation_id, metal_reference_id, price_date, value, source_type, file_name, posting_date)
SELECT v.id, 'org_hedgile', v.ref, v.d, v.kg, 'upload', 'Metal Quote Table (seed)', v.d
FROM (VALUES
  ('prc_seed_ni_20181101', 'ref_lme_ni_cash', '2018-11-01', 12.194500000000::numeric),
  ('prc_seed_ni_20181102', 'ref_lme_ni_cash', '2018-11-02', 12.203500000000::numeric),
  ('prc_seed_ni_20181105', 'ref_lme_ni_cash', '2018-11-05', 12.088000000000::numeric),
  ('prc_seed_ni_20181106', 'ref_lme_ni_cash', '2018-11-06', 12.036000000000::numeric),
  ('prc_seed_ni_20181107', 'ref_lme_ni_cash', '2018-11-07', 12.012500000000::numeric),
  ('prc_seed_ni_20181108', 'ref_lme_ni_cash', '2018-11-08', 11.912000000000::numeric),
  ('prc_seed_ni_20181109', 'ref_lme_ni_cash', '2018-11-09', 11.971000000000::numeric),
  ('prc_seed_ni_20181112', 'ref_lme_ni_cash', '2018-11-12', 12.023000000000::numeric),
  ('prc_seed_ni_20181113', 'ref_lme_ni_cash', '2018-11-13', 12.095500000000::numeric),
  ('prc_seed_ni_20181114', 'ref_lme_ni_cash', '2018-11-14', 12.125000000000::numeric),
  ('prc_seed_ni_20181115', 'ref_lme_ni_cash', '2018-11-15', 12.128000000000::numeric),
  ('prc_seed_ni_20181116', 'ref_lme_ni_cash', '2018-11-16', 12.159500000000::numeric),
  ('prc_seed_ni_20181119', 'ref_lme_ni_cash', '2018-11-19', 12.188000000000::numeric),
  ('prc_seed_ni_20181120', 'ref_lme_ni_cash', '2018-11-20', 12.142500000000::numeric),
  ('prc_seed_ni_20181121', 'ref_lme_ni_cash', '2018-11-21', 12.116500000000::numeric),
  ('prc_seed_ni_20181122', 'ref_lme_ni_cash', '2018-11-22', 12.147500000000::numeric),
  ('prc_seed_ni_20181123', 'ref_lme_ni_cash', '2018-11-23', 12.066000000000::numeric),
  ('prc_seed_ni_20181126', 'ref_lme_ni_cash', '2018-11-26', 11.939000000000::numeric),
  ('prc_seed_ni_20181127', 'ref_lme_ni_cash', '2018-11-27', 11.974000000000::numeric),
  ('prc_seed_ni_20181128', 'ref_lme_ni_cash', '2018-11-28', 11.917500000000::numeric),
  ('prc_seed_ni_20181129', 'ref_lme_ni_cash', '2018-11-29', 11.849500000000::numeric),
  ('prc_seed_ni_20181130', 'ref_lme_ni_cash', '2018-11-30', 11.907000000000::numeric),
  ('prc_seed_ni_20181203', 'ref_lme_ni_cash', '2018-12-03', 11.773500000000::numeric),
  ('prc_seed_ni_20181204', 'ref_lme_ni_cash', '2018-12-04', 11.719000000000::numeric),
  ('prc_seed_ni_20181205', 'ref_lme_ni_cash', '2018-12-05', 11.744500000000::numeric),
  ('prc_seed_ni_20181206', 'ref_lme_ni_cash', '2018-12-06', 11.683500000000::numeric),
  ('prc_seed_ni_20181207', 'ref_lme_ni_cash', '2018-12-07', 11.614000000000::numeric),
  ('prc_seed_ni_20181210', 'ref_lme_ni_cash', '2018-12-10', 11.670500000000::numeric),
  ('prc_seed_ni_20181211', 'ref_lme_ni_cash', '2018-12-11', 11.609000000000::numeric),
  ('prc_seed_ni_20181212', 'ref_lme_ni_cash', '2018-12-12', 11.545500000000::numeric),
  ('prc_seed_ni_20181213', 'ref_lme_ni_cash', '2018-12-13', 11.444500000000::numeric),
  ('prc_seed_ni_20181214', 'ref_lme_ni_cash', '2018-12-14', 11.493500000000::numeric),
  ('prc_seed_ni_20181217', 'ref_lme_ni_cash', '2018-12-17', 11.550500000000::numeric),
  ('prc_seed_ni_20181218', 'ref_lme_ni_cash', '2018-12-18', 11.445000000000::numeric),
  ('prc_seed_ni_20181219', 'ref_lme_ni_cash', '2018-12-19', 11.417000000000::numeric),
  ('prc_seed_ni_20181220', 'ref_lme_ni_cash', '2018-12-20', 11.373500000000::numeric),
  ('prc_seed_ni_20181221', 'ref_lme_ni_cash', '2018-12-21', 11.354500000000::numeric),
  ('prc_seed_ni_20181224', 'ref_lme_ni_cash', '2018-12-24', 11.314500000000::numeric),
  ('prc_seed_ni_20181227', 'ref_lme_ni_cash', '2018-12-27', 11.246500000000::numeric),
  ('prc_seed_ni_20181228', 'ref_lme_ni_cash', '2018-12-28', 11.285000000000::numeric),
  ('prc_seed_ni_20181231', 'ref_lme_ni_cash', '2018-12-31', 11.314000000000::numeric),
  ('prc_seed_co_20181102', 'ref_mb_co_mbll', '2018-11-02', 62.611282408000::numeric),
  ('prc_seed_co_20181107', 'ref_mb_co_mbll', '2018-11-07', 62.390820146000::numeric),
  ('prc_seed_co_20181109', 'ref_mb_co_mbll', '2018-11-09', 62.060126753000::numeric),
  ('prc_seed_co_20181114', 'ref_mb_co_mbll', '2018-11-14', 62.280589015000::numeric),
  ('prc_seed_co_20181116', 'ref_mb_co_mbll', '2018-11-16', 62.060126753000::numeric),
  ('prc_seed_co_20181121', 'ref_mb_co_mbll', '2018-11-21', 62.170357884000::numeric),
  ('prc_seed_co_20181123', 'ref_mb_co_mbll', '2018-11-23', 62.170357884000::numeric),
  ('prc_seed_co_20181128', 'ref_mb_co_mbll', '2018-11-28', 61.729433360000::numeric),
  ('prc_seed_co_20181130', 'ref_mb_co_mbll', '2018-11-30', 61.949895622000::numeric),
  ('prc_seed_co_20181205', 'ref_mb_co_mbll', '2018-12-05', 61.949895622000::numeric),
  ('prc_seed_co_20181207', 'ref_mb_co_mbll', '2018-12-07', 61.508971098000::numeric),
  ('prc_seed_co_20181212', 'ref_mb_co_mbll', '2018-12-12', 61.508971098000::numeric),
  ('prc_seed_co_20181214', 'ref_mb_co_mbll', '2018-12-14', 61.068046574000::numeric),
  ('prc_seed_co_20181219', 'ref_mb_co_mbll', '2018-12-19', 60.627122050000::numeric),
  ('prc_seed_co_20181221', 'ref_mb_co_mbll', '2018-12-21', 60.516890919000::numeric),
  ('prc_seed_co_20181226', 'ref_mb_co_mbll', '2018-12-26', 60.627122050000::numeric),
  ('prc_seed_co_20181228', 'ref_mb_co_mbll', '2018-12-28', 60.737353181000::numeric)
) AS v (id, ref, d, kg)
JOIN metal_references r ON r.id = v.ref AND r.organisation_id = 'org_hedgile'
ON CONFLICT DO NOTHING;

INSERT INTO value_provenance (id, organisation_id, object_type, object_id, field, value, trigger, mode, formula, inputs)
SELECT 'prv_' || v.id, 'org_hedgile', 'price', v.id, 'value', v.shown || ' ' || v.unit, 'market', 'automatic',
  'uploaded price', jsonb_build_array(jsonb_build_object('name', 'uploaded price', 'value', v.shown, 'source', 'Metal Quote Table (seed)'))
FROM (VALUES
  ('prc_seed_ni_20181101', '12194.50', 'USD/t'),
  ('prc_seed_ni_20181102', '12203.50', 'USD/t'),
  ('prc_seed_ni_20181105', '12088.00', 'USD/t'),
  ('prc_seed_ni_20181106', '12036.00', 'USD/t'),
  ('prc_seed_ni_20181107', '12012.50', 'USD/t'),
  ('prc_seed_ni_20181108', '11912.00', 'USD/t'),
  ('prc_seed_ni_20181109', '11971.00', 'USD/t'),
  ('prc_seed_ni_20181112', '12023.00', 'USD/t'),
  ('prc_seed_ni_20181113', '12095.50', 'USD/t'),
  ('prc_seed_ni_20181114', '12125.00', 'USD/t'),
  ('prc_seed_ni_20181115', '12128.00', 'USD/t'),
  ('prc_seed_ni_20181116', '12159.50', 'USD/t'),
  ('prc_seed_ni_20181119', '12188.00', 'USD/t'),
  ('prc_seed_ni_20181120', '12142.50', 'USD/t'),
  ('prc_seed_ni_20181121', '12116.50', 'USD/t'),
  ('prc_seed_ni_20181122', '12147.50', 'USD/t'),
  ('prc_seed_ni_20181123', '12066.00', 'USD/t'),
  ('prc_seed_ni_20181126', '11939.00', 'USD/t'),
  ('prc_seed_ni_20181127', '11974.00', 'USD/t'),
  ('prc_seed_ni_20181128', '11917.50', 'USD/t'),
  ('prc_seed_ni_20181129', '11849.50', 'USD/t'),
  ('prc_seed_ni_20181130', '11907.00', 'USD/t'),
  ('prc_seed_ni_20181203', '11773.50', 'USD/t'),
  ('prc_seed_ni_20181204', '11719.00', 'USD/t'),
  ('prc_seed_ni_20181205', '11744.50', 'USD/t'),
  ('prc_seed_ni_20181206', '11683.50', 'USD/t'),
  ('prc_seed_ni_20181207', '11614.00', 'USD/t'),
  ('prc_seed_ni_20181210', '11670.50', 'USD/t'),
  ('prc_seed_ni_20181211', '11609.00', 'USD/t'),
  ('prc_seed_ni_20181212', '11545.50', 'USD/t'),
  ('prc_seed_ni_20181213', '11444.50', 'USD/t'),
  ('prc_seed_ni_20181214', '11493.50', 'USD/t'),
  ('prc_seed_ni_20181217', '11550.50', 'USD/t'),
  ('prc_seed_ni_20181218', '11445.00', 'USD/t'),
  ('prc_seed_ni_20181219', '11417.00', 'USD/t'),
  ('prc_seed_ni_20181220', '11373.50', 'USD/t'),
  ('prc_seed_ni_20181221', '11354.50', 'USD/t'),
  ('prc_seed_ni_20181224', '11314.50', 'USD/t'),
  ('prc_seed_ni_20181227', '11246.50', 'USD/t'),
  ('prc_seed_ni_20181228', '11285.00', 'USD/t'),
  ('prc_seed_ni_20181231', '11314.00', 'USD/t'),
  ('prc_seed_co_20181102', '28.4000', 'USD/lb'),
  ('prc_seed_co_20181107', '28.3000', 'USD/lb'),
  ('prc_seed_co_20181109', '28.1500', 'USD/lb'),
  ('prc_seed_co_20181114', '28.2500', 'USD/lb'),
  ('prc_seed_co_20181116', '28.1500', 'USD/lb'),
  ('prc_seed_co_20181121', '28.2000', 'USD/lb'),
  ('prc_seed_co_20181123', '28.2000', 'USD/lb'),
  ('prc_seed_co_20181128', '28.0000', 'USD/lb'),
  ('prc_seed_co_20181130', '28.1000', 'USD/lb'),
  ('prc_seed_co_20181205', '28.1000', 'USD/lb'),
  ('prc_seed_co_20181207', '27.9000', 'USD/lb'),
  ('prc_seed_co_20181212', '27.9000', 'USD/lb'),
  ('prc_seed_co_20181214', '27.7000', 'USD/lb'),
  ('prc_seed_co_20181219', '27.5000', 'USD/lb'),
  ('prc_seed_co_20181221', '27.4500', 'USD/lb'),
  ('prc_seed_co_20181226', '27.5000', 'USD/lb'),
  ('prc_seed_co_20181228', '27.5500', 'USD/lb')
) AS v (id, shown, unit)
JOIN prices p ON p.id = v.id AND p.organisation_id = 'org_hedgile'
ON CONFLICT DO NOTHING;
