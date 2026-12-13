-- Call-offs state the basis their quantity is measured on, like the contract item (migration 0022):
-- wet product (WMT), dry product (DMT) or contained metal with its element. NULL = not stated.
ALTER TABLE call_offs
  ADD COLUMN quantity_basis TEXT CHECK (quantity_basis IS NULL OR quantity_basis IN ('wet_product', 'dry_product', 'contained_metal')),
  ADD COLUMN quantity_basis_element TEXT,
  ADD CONSTRAINT call_offs_quantity_basis_element CHECK (
    (quantity_basis = 'contained_metal' AND quantity_basis_element IS NOT NULL)
    OR (quantity_basis IS DISTINCT FROM 'contained_metal' AND quantity_basis_element IS NULL)
  );

-- Existing call-offs take the basis of their contract item (NULL when the item has none).
UPDATE call_offs o
   SET quantity_basis = i.quantity_basis, quantity_basis_element = i.quantity_basis_element
  FROM contract_items i
 WHERE i.id = o.item_id AND i.quantity_basis IS NOT NULL;
