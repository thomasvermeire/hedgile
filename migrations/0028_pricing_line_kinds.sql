-- Pricing lines of both kinds. Every payable metal now has one provisional and one final pricing line; only
-- the final line has hedging lines. `kind` tells them apart (existing lines are final).
-- `qp_estimated` is TRUE while the QP follows an event whose date is not confirmed yet (it was resolved from
-- the best estimate of that date): the hedging lines of such a line are never Fixed (KNOWN) and a later
-- story rebuilds them when the actual date arrives.
ALTER TABLE pricing_lines
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'final' CHECK (kind IN ('final', 'provisional')),
  ADD COLUMN qp_estimated BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pricing_lines DROP CONSTRAINT pricing_lines_item_id_metal_reference_id_key;
ALTER TABLE pricing_lines
  ADD CONSTRAINT pricing_lines_item_ref_kind UNIQUE (item_id, metal_reference_id, kind);
