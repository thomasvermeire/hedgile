-- A draft made through the Claude connector has no PDF until the person attaches it on the draft page.
ALTER TABLE extraction_drafts ALTER COLUMN r2_key DROP NOT NULL;
ALTER TABLE extraction_drafts ALTER COLUMN content_type DROP NOT NULL;
ALTER TABLE extraction_drafts ALTER COLUMN size DROP NOT NULL;
