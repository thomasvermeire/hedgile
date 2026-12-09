-- Hand-changed prices are marked on the metal price page. An uploaded price that a user corrected
-- (the outlier review's "correct") keeps the value the file had, who changed it and when. A manual
-- price needs nothing new: who entered it is prices.created_by and when is prices.system_date.
-- Nullable: a price nobody changed has none of the three; they are set in the batch of the change.
ALTER TABLE prices
  ADD COLUMN original_value NUMERIC(24, 12), -- USD per kg, the uploaded value before the change
  ADD COLUMN adjusted_by TEXT REFERENCES users (id),
  ADD COLUMN adjusted_at TEXT;
