-- Reading versions of a draft: each time a document is read into a draft (by Laimon or Claude) the
-- reading is stored as the next version of that draft, with who read it and when. `fields` is what was
-- read, `previous_fields` what the draft held before (NULL for version 1), and `applied` the names of the
-- changed fields whose new value went into the draft (untouched fields at once, hand-edited ones only when
-- the person accepted them). The draft's own `fields` stay the current values.
CREATE TABLE draft_readings (
  id TEXT PRIMARY KEY,
  organisation_id TEXT NOT NULL REFERENCES organisations (id) ON DELETE CASCADE,
  draft_id TEXT NOT NULL REFERENCES extraction_drafts (id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  source TEXT NOT NULL CHECK (source IN ('claude', 'laimon', 'person')),
  user_id TEXT REFERENCES users (id),
  model TEXT,
  kind TEXT NOT NULL,
  fields JSONB NOT NULL,
  previous_fields JSONB,
  applied JSONB NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL DEFAULT now_iso(),
  UNIQUE (draft_id, version)
);
CREATE INDEX draft_readings_draft ON draft_readings (organisation_id, draft_id, version);

-- Backfill: the current fields of every draft already read become its version 1; the source and model
-- come from the draft's first 'laimon.extracted' audit row (Laimon when it says nothing).
INSERT INTO draft_readings (id, organisation_id, draft_id, version, source, user_id, model, kind, fields, created_at)
SELECT 'drr_' || d.id, d.organisation_id, d.id, 1,
       COALESCE((SELECT a.details ->> 'source' FROM audit_log a
                  WHERE a.organisation_id = d.organisation_id AND a.object_id = d.id AND a.action = 'laimon.extracted'
                  ORDER BY a.seq LIMIT 1), 'laimon'),
       d.user_id,
       (SELECT a.details ->> 'model' FROM audit_log a
         WHERE a.organisation_id = d.organisation_id AND a.object_id = d.id AND a.action = 'laimon.extracted'
         ORDER BY a.seq LIMIT 1),
       d.kind, d.fields, d.created_at
  FROM extraction_drafts d
 WHERE d.kind <> 'document';
