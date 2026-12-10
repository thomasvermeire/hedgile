-- Reading rules: short plain-language instructions the team teaches about how documents are read
-- ("our contract number is the buyer's reference"). A rule belongs to the organisation and one document
-- kind, optionally narrowed to one vendor (business partner). It records who taught it, when and from
-- which draft (the source document), and can be turned off. `example` is an illustration only: values
-- always come from the document being read.
CREATE TABLE reading_rules (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  partner_id TEXT REFERENCES business_partners (id),
  instruction TEXT NOT NULL,
  example TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by TEXT REFERENCES users (id),
  source_draft_id TEXT REFERENCES extraction_drafts (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT now_iso(),
  updated_by TEXT REFERENCES users (id),
  updated_at TEXT NOT NULL DEFAULT now_iso()
);
CREATE INDEX reading_rules_kind ON reading_rules (organisation_id, kind, active);

-- Each reading version records the rules that were active when the document was read: a list of
-- { id, instruction, partnerId } (the text as it was then, a later edit does not change it).
ALTER TABLE draft_readings ADD COLUMN rules JSONB NOT NULL DEFAULT '[]';
