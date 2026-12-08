-- Reset the demo tenant (organisation Hedgile) to the hackathon start state:
-- master data and settings re-seeded, no transactions, no drafts.
-- Users, memberships and the audit trail are kept, so nobody loses access.
--   pnpm db:migrate -- --reset-demo   (applies pending migrations, then runs this file)
-- Each module adds its start data here.

DELETE FROM contracts WHERE organisation_id = 'org_hedgile'; -- items, pricing, call-offs, deliveries, lots, invoices cascade
DELETE FROM valuation_runs WHERE organisation_id = 'org_hedgile'; -- lines and closing rates cascade
DELETE FROM extraction_drafts WHERE organisation_id = 'org_hedgile';
DELETE FROM value_provenance WHERE organisation_id = 'org_hedgile';
DELETE FROM attachments WHERE organisation_id = 'org_hedgile';
DELETE FROM storage_locations WHERE organisation_id = 'org_hedgile';
DELETE FROM plants WHERE organisation_id = 'org_hedgile';
DELETE FROM companies WHERE organisation_id = 'org_hedgile';
DELETE FROM materials WHERE organisation_id = 'org_hedgile';
DELETE FROM business_partners WHERE organisation_id = 'org_hedgile';
DELETE FROM publication_holidays WHERE organisation_id = 'org_hedgile';
DELETE FROM publication_calendars WHERE organisation_id = 'org_hedgile';
DELETE FROM metal_references WHERE organisation_id = 'org_hedgile';
DELETE FROM book_metal_periods WHERE organisation_id = 'org_hedgile';
DELETE FROM book_metals WHERE organisation_id = 'org_hedgile';
DELETE FROM metals WHERE organisation_id = 'org_hedgile';
DELETE FROM quality_stages WHERE organisation_id = 'org_hedgile';
DELETE FROM organisation_parameters WHERE organisation_id = 'org_hedgile';
DELETE FROM organisation_units WHERE organisation_id = 'org_hedgile';

UPDATE organisations SET name = 'Hedgile', base_currency = 'USD', test_mode = false WHERE id = 'org_hedgile';

-- Master data
INSERT INTO companies (id, organisation_id, name, legal_name, commercial_name, country,
  address_line_1, address_line_2, city, state_province, contact_person, stock_valuation_method,
  base_currency, reporting_currency, address) VALUES
  ('co_hedgile_limited', 'org_hedgile', 'Hedgile Limited', 'Hedgile Limited', 'Hedgile Limited', 'HK',
   'Suite 2108, 21/F', 'Two Exchange Square, 8 Connaught Place', 'Central', 'Hong Kong', 'Ingrid Ingot',
   'WAVG', 'USD', NULL, 'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place, Central, Hong Kong');

INSERT INTO plants (id, organisation_id, company_id, internal_number, code, description, address) VALUES
  ('plt_hedgile_hk', 'org_hedgile', 'co_hedgile_limited', 1, 'HK01', 'Hong Kong trading plant',
   'Suite 2108, 21/F, Two Exchange Square, 8 Connaught Place, Central, Hong Kong');
INSERT INTO storage_locations (id, organisation_id, plant_id, code, description) VALUES
  ('sloc_hedgile_hk_main', 'org_hedgile', 'plt_hedgile_hk', 'MAIN', 'Main storage location');

INSERT INTO materials (id, organisation_id, code, name, metal) VALUES
  ('mat_ni_cathode', 'org_hedgile', 'NI-CATH', 'Nickel cathodes', 'Nickel'),
  ('mat_ni_briquette', 'org_hedgile', 'NI-BRIQ', 'Nickel briquettes', 'Nickel');

-- M-0001 with its typical analysis (stage TA), payable metals and replenishment fields
INSERT INTO materials (id, organisation_id, code, name, metal, internal_number, product_family,
  subgroup, stock_uom, min_stock, lead_time_days, min_reorder) VALUES
  ('mat_m0001', 'org_hedgile', 'M-0001', 'Intermediate Product of Nickel Metallurgy', 'Nickel',
   'M-0001', 'Ni', 'Int', 'kg', 750000, 90, 750000);
INSERT INTO material_payable_metals (id, organisation_id, material_id, symbol, sort_order) VALUES
  ('mpm_m0001_ni', 'org_hedgile', 'mat_m0001', 'Ni', 0),
  ('mpm_m0001_co', 'org_hedgile', 'mat_m0001', 'Co', 1);
INSERT INTO material_typical_analysis (id, organisation_id, material_id, element, percentage, basis, sort_order) VALUES
  ('mta_m0001_h2o', 'org_hedgile', 'mat_m0001', 'H2O', 46, 'NWW', 0),
  ('mta_m0001_ni', 'org_hedgile', 'mat_m0001', 'Ni', 40, 'NDW', 1),
  ('mta_m0001_co', 'org_hedgile', 'mat_m0001', 'Co', 4, 'NDW', 2);

-- Vendor and customer from the contract specimens
INSERT INTO business_partners (id, organisation_id, role, number, name, address_line_1, address_line_2,
  city, postal_code, country, contact_person) VALUES
  ('bp_glencore', 'org_hedgile', 'vendor', 'V000001', 'Glencore International AG',
   'Baarermattstrasse 3', NULL, 'Baar', '6340', 'CH', NULL),
  ('bp_traxys_fe', 'org_hedgile', 'customer', 'C000001', 'Traxys Far East Limited',
   '15th Floor, Centre Point', '181-185 Gloucester Road', 'Wan Chai', NULL, 'HK', 'Nicholas Nickelby');

-- Settings > Books and Markets: Ni and Co, kg, USD, active from 01/12/2018, open-ended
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

-- Settings > Calendars: LME Ni Monday-Friday with holidays; MB Co Wednesday and Friday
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

-- Market Data: price units (LME nickel in USD/t, MB cobalt in USD/lb) and the Excel prices up to 31/12/2018
UPDATE metal_references SET price_unit = 'mt' WHERE organisation_id = 'org_hedgile' AND id = 'ref_lme_ni_cash';
UPDATE metal_references SET price_unit = 'lb' WHERE organisation_id = 'org_hedgile' AND id = 'ref_mb_co_mbll';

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

-- Settings > Quality stages: TA, PA, FA active; the others locked
INSERT INTO quality_stages (id, organisation_id, code, name, description, status, sort_order) VALUES
  ('qs_ta', 'org_hedgile', 'TA', 'Typical', 'Typical analysis, material-based', 'active', 1),
  ('qs_pa', 'org_hedgile', 'PA', 'Provisional', 'Provisional analysis', 'active', 2),
  ('qs_la', 'org_hedgile', 'LA', 'Lab', 'Own laboratory analysis', 'locked', 3),
  ('qs_ex', 'org_hedgile', 'EX', 'Exchange', 'Exchange of results between buyer and seller', 'locked', 4),
  ('qs_va', 'org_hedgile', 'VA', 'Vendor', 'Vendor analysis', 'locked', 5),
  ('qs_ua', 'org_hedgile', 'UA', 'Umpire', 'Umpire analysis', 'locked', 6),
  ('qs_fa', 'org_hedgile', 'FA', 'Final', 'Final analysis', 'active', 7),
  ('qs_is', 'org_hedgile', 'IS', 'ISO', 'ISO standard analysis', 'locked', 8);

-- Settings > Parameters
-- Units of measure: kg is the base; the rounding rules (values 2, quantities 5, half up) are the
-- defaults, so organisation_parameters holds no rows for them.
INSERT INTO organisation_units (organisation_id, code, name, factor, sort_order) VALUES
  ('org_hedgile', 'kg', 'Kilogram', '1', 0),
  ('org_hedgile', 'lb', 'Pound', '2.20462262', 1),
  ('org_hedgile', 'mt', 'Metric tonne', '0.001', 2);

INSERT INTO organisation_parameters (organisation_id, key, value) VALUES
  ('org_hedgile', 'three_way_match_tolerance_pct', '5');

INSERT INTO audit_log (id, organisation_id, user_id, action, object_type, object_id, details)
VALUES (replace(gen_random_uuid()::text, '-', ''), 'org_hedgile', NULL, 'demo.reset', 'organisation', 'org_hedgile', NULL);
