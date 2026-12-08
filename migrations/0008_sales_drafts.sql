-- Sales contract drafts (F10 / H7): what Laimon captured in chat for a sales contract, the contract
-- wording the user edits, and the branded PDF generated from it (kept in R2 as an attachment).
-- A draft is not the contract: the contracts module later attaches the PDF to a sales contract
-- (sales_contract_id) and creates the contract itself.
-- A draft is a transaction document: system_date is set by the database, posting_date is the date
-- the contract counts for (a date before the system date is backdated).

CREATE TABLE sales_drafts (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users (id),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'generated', 'discarded')),
  contract_number TEXT, -- e.g. S118360, set before the PDF is generated
  customer_id TEXT REFERENCES business_partners (id),
  essentials JSONB NOT NULL DEFAULT '{}', -- what Laimon captured: material, quantity, payable %, QP rules, charges, dates
  clauses JSONB NOT NULL DEFAULT '[]', -- [{ id, title, text, edited }]: the wording, editable until generated
  messages JSONB NOT NULL DEFAULT '[]', -- the chat: [{ role, content }]
  system_date TEXT NOT NULL DEFAULT now_iso(),
  posting_date TEXT NOT NULL,
  attachment_id TEXT REFERENCES attachments (id) ON DELETE SET NULL, -- the generated PDF
  sales_contract_id TEXT, -- set when the contracts module has attached the PDF to a sales contract
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX sales_drafts_org ON sales_drafts (organisation_id, status);
-- One live draft per contract number and organisation.
CREATE UNIQUE INDEX sales_drafts_number ON sales_drafts (organisation_id, contract_number)
  WHERE contract_number IS NOT NULL AND status <> 'discarded';
