-- Contractual as a quality stage (CA), between Typical (TA) and Provisional (PA): the contract's own
-- quality table (min / max per element) is the best basis for a lot before it has a PA or FA.
-- The stage needs one value per element, so the table gets `contractual_pct`: the figure the contract
-- itself states (guaranteed or typical) next to the limits. NULL = the contract states none, then the
-- cautious bound stands in (max for impurities, min for payable metals). `percentage` stays the
-- typical value copied from the material.
ALTER TABLE contract_item_quality
  ADD COLUMN contractual_pct NUMERIC(9, 5) CHECK (contractual_pct IS NULL OR (contractual_pct >= 0 AND contractual_pct <= 100));

-- Every organisation gets the stage right after its TA (later stages move down by one).
UPDATE quality_stages s
   SET sort_order = s.sort_order + 1
  FROM quality_stages ta
 WHERE ta.organisation_id = s.organisation_id AND ta.code = 'TA' AND s.sort_order > ta.sort_order
   AND NOT EXISTS (SELECT 1 FROM quality_stages c WHERE c.organisation_id = s.organisation_id AND c.code = 'CA');

INSERT INTO quality_stages (id, organisation_id, code, name, description, status, sort_order)
SELECT CASE WHEN ta.organisation_id = 'org_hedgile' THEN 'qs_ca' ELSE 'qs_ca_' || ta.organisation_id END,
       ta.organisation_id, 'CA', 'Contractual', 'Contractual analysis, contract-based', 'active', ta.sort_order + 1
  FROM quality_stages ta
 WHERE ta.code = 'TA'
   AND NOT EXISTS (SELECT 1 FROM quality_stages c WHERE c.organisation_id = ta.organisation_id AND c.code = 'CA');
