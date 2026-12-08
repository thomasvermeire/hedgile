-- An invitation can carry the person's name (optional); shown while they have not signed in yet.
ALTER TABLE memberships ADD COLUMN invited_first_name TEXT;
ALTER TABLE memberships ADD COLUMN invited_last_name TEXT;
