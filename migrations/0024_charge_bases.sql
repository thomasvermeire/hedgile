-- Contract charges get a unit basis, the element for a per-lb basis and a currency.
--
-- Sign convention (unchanged since 0005): `amount_per_wmt` is the unit cost as a positive number that
-- is DEDUCTED from the invoice (80 means -80 per unit on the invoice; a negative number would be a
-- credit). The column keeps its old name; it now holds the cost per unit of `unit_basis`.
-- Basis: 'wmt' per wet metric ton of NWW, 'dmt' per dry metric ton of NDW, 'payable_lb' per lb of the
-- payable metal `element` (NDW x assay x payable %, in lb). Existing charges become per WMT in their
-- contract's currency, so every existing figure stays the same.

ALTER TABLE contract_charges
  ADD COLUMN unit_basis TEXT NOT NULL DEFAULT 'wmt' CHECK (unit_basis IN ('wmt', 'dmt', 'payable_lb')),
  ADD COLUMN element TEXT,
  ADD COLUMN currency TEXT,
  ADD CONSTRAINT contract_charges_basis_element CHECK (
    (unit_basis = 'payable_lb' AND element IS NOT NULL)
    OR (unit_basis <> 'payable_lb' AND element IS NULL)
  );
UPDATE contract_charges cc SET currency = c.currency FROM contracts c WHERE c.id = cc.contract_id;
ALTER TABLE contract_charges ALTER COLUMN currency SET NOT NULL;

-- The invoice keeps the basis it was calculated with.
ALTER TABLE invoice_charges
  ADD COLUMN unit_basis TEXT NOT NULL DEFAULT 'wmt' CHECK (unit_basis IN ('wmt', 'dmt', 'payable_lb')),
  ADD COLUMN element TEXT;
