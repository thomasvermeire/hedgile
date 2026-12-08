-- Settings > Units of measure: the conversion units of each organisation.
-- `factor` is how many of the unit make 1 kg, as exact decimal text (never a float).
-- kg is the base unit (factor 1) and cannot be edited. The rounding rules live in
-- organisation_parameters (value_decimals, quantity_decimals, rounding_tie); no row there means
-- the default (2, 5, half_up). An organisation with no unit rows uses the default units.
CREATE TABLE organisation_units (
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  factor TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  PRIMARY KEY (organisation_id, code)
);

INSERT INTO organisation_units (organisation_id, code, name, factor, sort_order)
SELECT o.id, u.code, u.name, u.factor, u.sort_order
  FROM organisations o
  CROSS JOIN (VALUES
    ('kg', 'Kilogram', '1', 0),
    ('lb', 'Pound', '2.20462262', 1),
    ('mt', 'Metric tonne', '0.001', 2)
  ) AS u (code, name, factor, sort_order);
