-- Contract terms (part 1 of the purchase contract model) and provisional / final pricing lines.
--
-- Every new column is nullable and has no default: a contract written before this migration reads
-- them as NULL ("not set"), never as 0. Columns that already existed keep their meaning:
--   contracts.start_date / end_date / delivery_date / provisional_pct / fixed_costs, contract_items.quantity /
--   unit / tolerance_pct and contracts.freight_reimbursement (an amount added to the invoice, NOT the cap).
-- Contract numbers: contracts.number (PC000001, ours, generated) stays the system key; `our_reference`
-- is the contract number as the buyer writes it (the buyer's reference); `external_number` is the
-- counterparty's own number (the seller's number on a purchase, e.g. P118317) and stays what documents are linked by.

ALTER TABLE contracts
  ADD COLUMN our_reference TEXT, -- our contract number as typed (the buyer's reference on a purchase)
  ADD COLUMN expected_delivery_month TEXT CHECK (expected_delivery_month IS NULL OR expected_delivery_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  ADD COLUMN expected_shipment_month TEXT CHECK (expected_shipment_month IS NULL OR expected_shipment_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  ADD COLUMN payment_days_provisional INTEGER CHECK (payment_days_provisional IS NULL OR payment_days_provisional >= 0),
  ADD COLUMN payment_days_final INTEGER CHECK (payment_days_final IS NULL OR payment_days_final >= 0),
  ADD COLUMN freight_reimbursement_cap NUMERIC(20, 5) CHECK (freight_reimbursement_cap IS NULL OR freight_reimbursement_cap >= 0), -- most freight we reimburse, in the contract currency
  ADD COLUMN holding_title_date TEXT; -- the date of the holding title certificate (an event a QP month can hang on)

-- What the quantity of an item is stated in: wet product (WMT), dry product (DMT) or contained metal
-- (then `quantity_basis_element` is the element symbol, e.g. Ni). Who may use the tolerance (+/- tolerance_pct).
ALTER TABLE contract_items
  ADD COLUMN quantity_basis TEXT CHECK (quantity_basis IS NULL OR quantity_basis IN ('wet_product', 'dry_product', 'contained_metal')),
  ADD COLUMN quantity_basis_element TEXT,
  ADD COLUMN tolerance_option_holder TEXT CHECK (tolerance_option_holder IS NULL OR tolerance_option_holder IN ('buyer', 'seller')),
  ADD CONSTRAINT contract_items_basis_element CHECK (
    (quantity_basis = 'contained_metal' AND quantity_basis_element IS NOT NULL)
    OR (quantity_basis IS DISTINCT FROM 'contained_metal' AND quantity_basis_element IS NULL)
  );

-- Pricing conditions get a kind. `final` settles the contract and drives the hedging lines; an
-- optional `provisional` one (at most one per metal, checked by the service) prices the provisional
-- invoice. Existing conditions are final. A metal reference may now carry one of each kind.
-- `qp_event` ties the QP month to an event instead of a fixed delivery month: the month stays NULL
-- until the event date is known, then it is the event's month plus qp_offset.
ALTER TABLE contract_pricing_conditions
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'final' CHECK (kind IN ('final', 'provisional')),
  ADD COLUMN qp_event TEXT CHECK (qp_event IS NULL OR qp_event IN ('holding_title_certificate', 'delivery'));
ALTER TABLE contract_pricing_conditions
  DROP CONSTRAINT contract_pricing_conditions_item_id_metal_reference_id_key;
ALTER TABLE contract_pricing_conditions
  ADD CONSTRAINT contract_pricing_conditions_item_ref_kind UNIQUE (item_id, metal_reference_id, kind);

-- Pricing lines (what the hedging engine reads) exist for final conditions only; they carry the event.
ALTER TABLE pricing_lines
  ADD COLUMN qp_event TEXT CHECK (qp_event IS NULL OR qp_event IN ('holding_title_certificate', 'delivery'));
