-- Price outlier review: a price entered from now on that is further from the previous price than the
-- organisation's threshold is flagged and stays out of valuation (priceOn, QP averages, valuation runs)
-- until a user accepts it or corrects it. Prices that exist today (seed, workbook, earlier entries)
-- are 'none': they are never reviewed after the fact.
ALTER TABLE prices
  ADD COLUMN review_status TEXT NOT NULL DEFAULT 'none'
    CHECK (review_status IN ('none', 'flagged', 'accepted', 'corrected')),
  ADD COLUMN review_previous_date TEXT,
  ADD COLUMN review_previous_value NUMERIC(24, 12), -- USD per kg
  ADD COLUMN review_deviation_pct TEXT, -- signed, exact, 5 decimals
  ADD COLUMN review_threshold_pct TEXT,
  ADD COLUMN review_explanation TEXT,
  ADD COLUMN review_explanation_source TEXT CHECK (review_explanation_source IN ('rules', 'laimon')),
  ADD COLUMN reviewed_by TEXT REFERENCES users (id),
  ADD COLUMN reviewed_at TEXT;
