-- Team accounts: disable, forced password change, last login; audit trail lookups by person.
ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login TEXT;
CREATE INDEX idx_audit_user ON audit_log(workspace_id, user_id, id);
