-- F11: Settings > Access. How a person got access and when they were last seen.
-- Only the paths that exist today are recorded: an invitation by an admin, and the configured
-- admin (BOOTSTRAP_ADMIN_EMAIL). There is no organisation-wide or email-domain grant.

ALTER TABLE memberships
  ADD COLUMN access_source TEXT NOT NULL DEFAULT 'invitation'
  CHECK (access_source IN ('invitation', 'bootstrap'));

UPDATE memberships SET access_source = 'bootstrap'
WHERE id IN (SELECT object_id FROM audit_log WHERE action = 'membership.bootstrap_admin');

-- Set by requireTenant, at most once every few minutes per user.
ALTER TABLE users ADD COLUMN last_seen_at TEXT;

-- Disabled people are refused on their next request (requireTenant) and cannot sign in again; their
-- records stay. The flag is on the user, so it holds in every organisation they belong to.
ALTER TABLE users ADD COLUMN disabled_at TEXT;

-- Settings > Recent changes reads audit_log, which only ever grows: the database refuses to change
-- or remove a row, or to empty the table, whoever asks (the app has no such route either).
CREATE FUNCTION audit_log_refuse_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only: rows cannot be updated or deleted';
END;
$$;

CREATE TRIGGER audit_log_no_update_delete
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_refuse_change();

CREATE TRIGGER audit_log_no_truncate
  BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_refuse_change();
