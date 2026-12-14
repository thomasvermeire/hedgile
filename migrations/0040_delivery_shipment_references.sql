-- Shipment references on the delivery (story 6b1e8e06): the shared key between a delivery and the invoices
-- that cover it. All optional, nullable with no default (unknown is NULL): an older delivery reads NULL and
-- the page shows "Not set". Stored as printed (text); the B/L date is ISO text (YYYY-MM-DD) like the
-- other dates of a delivery. Matching an invoice to a delivery compares bl_number, shipment_number and
-- vessel exactly after trimming, ignoring case (src/deliveries/references.ts).
ALTER TABLE deliveries
  ADD COLUMN bl_number TEXT,
  ADD COLUMN bl_date TEXT,
  ADD COLUMN vessel TEXT,
  ADD COLUMN shipment_number TEXT,
  ADD COLUMN place_of_loading TEXT;
