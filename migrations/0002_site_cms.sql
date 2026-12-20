-- Site content (CMS), website enquiries and the security audit log.
CREATE TABLE site_settings (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  key TEXT NOT NULL,
  value TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (workspace_id, key)
);

CREATE TABLE site_services (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',        -- '' | /img/p_x.jpg | asset:<uuid>
  image_alt TEXT NOT NULL DEFAULT '',
  size TEXT NOT NULL DEFAULT 'third',    -- feature | half | third
  style TEXT NOT NULL DEFAULT 'plain',   -- plain | pattern | soft | accent
  link TEXT NOT NULL DEFAULT '',         -- '' | #auto | #start | #how | #what
  link_label TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_site_services ON site_services(workspace_id, sort);

CREATE TABLE site_steps (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX idx_site_steps ON site_steps(workspace_id, sort);

CREATE TABLE enquiries (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  needs TEXT NOT NULL DEFAULT '',
  business TEXT NOT NULL DEFAULT '',
  about TEXT NOT NULL DEFAULT '',
  timing TEXT NOT NULL DEFAULT '',
  reach TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'New',    -- New | Handled
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_enquiries ON enquiries(workspace_id, created_at);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit ON audit_log(workspace_id, at);
