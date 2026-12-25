-- Telaris: all tables in one file, for pasting into the D1 Console in the Cloudflare dashboard.
-- Run it once on an empty database. Do not run it again, and do not mix it with `wrangler d1 migrations apply`.

-- ===== migrations/0001_init.sql =====
-- Every business row carries workspace_id so the system can serve many businesses later.
CREATE TABLE workspaces (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner',
  pw_salt TEXT NOT NULL,
  pw_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL
);

CREATE TABLE login_attempts (
  key TEXT NOT NULL,
  at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_login_attempts ON login_attempts(key, at);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  r2_key TEXT NOT NULL,
  name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  tags TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_assets_ws ON assets(workspace_id, created_at);

CREATE TABLE posts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  post_date TEXT NOT NULL,            -- YYYY-MM-DD
  pillar TEXT NOT NULL DEFAULT 'Service',
  format TEXT NOT NULL DEFAULT 'Poster',
  hook TEXT NOT NULL,
  visual TEXT NOT NULL DEFAULT '',
  caption TEXT NOT NULL DEFAULT '',
  cta TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'Idea', -- Idea | Designed | Scheduled | Posted
  platforms TEXT NOT NULL DEFAULT 'facebook,instagram,tiktok',
  asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_posts_ws_date ON posts(workspace_id, post_date);

CREATE TABLE leads (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  org TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  channel TEXT NOT NULL DEFAULT '',   -- email | whatsapp | phone | visit
  source TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL DEFAULT 'Lead', -- Lead | Researched | Drafted | Sent | Replied | Meeting | Proposal | Won | Lost
  observation TEXT NOT NULL DEFAULT '', -- the specific, true thing noticed about them
  notes TEXT NOT NULL DEFAULT '',
  do_not_contact INTEGER NOT NULL DEFAULT 0,
  last_contacted TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_leads_ws ON leads(workspace_id, stage);

-- ===== migrations/0002_site_cms.sql =====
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

-- ===== migrations/0003_team.sql =====
-- Team accounts: disable, forced password change, last login; audit trail lookups by person.
ALTER TABLE users ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN last_login TEXT;
CREATE INDEX idx_audit_user ON audit_log(workspace_id, user_id, id);

-- ===== migrations/0004_channels.sql =====
-- Channels: LinkedIn as a platform, a caption per channel, and whether a LinkedIn post goes out from the company page or a personal profile.
ALTER TABLE posts ADD COLUMN caption_linkedin TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN caption_tiktok TEXT NOT NULL DEFAULT '';
ALTER TABLE posts ADD COLUMN linkedin_as TEXT NOT NULL DEFAULT 'page'; -- page | personal | both

-- ===== migrations/0005_goals.sql =====
-- Goals the manager sets, and the small tasks each one is broken into.
CREATE TABLE goals (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  title TEXT NOT NULL,
  why TEXT NOT NULL DEFAULT '',
  target TEXT NOT NULL DEFAULT '',
  due TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_goals_ws ON goals(workspace_id, status);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  goal_id TEXT NOT NULL REFERENCES goals(id),
  title TEXT NOT NULL,
  due TEXT,
  status TEXT NOT NULL DEFAULT 'todo',
  sort INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_at TEXT
);
CREATE INDEX idx_tasks_goal ON tasks(workspace_id, goal_id, sort);

-- Projects the team works on together: members, requests (the work items), and comments.
CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  name TEXT NOT NULL,
  client TEXT NOT NULL DEFAULT '',
  brief TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active',
  due TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_projects_ws ON projects(workspace_id, status);

CREATE TABLE project_members (
  project_id TEXT NOT NULL REFERENCES projects(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (project_id, user_id)
);
CREATE INDEX idx_pmembers_user ON project_members(workspace_id, user_id);

CREATE TABLE project_requests (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  title TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  assignee_id TEXT,
  due TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  done_at TEXT
);
CREATE INDEX idx_preq_project ON project_requests(workspace_id, project_id, status);
CREATE INDEX idx_preq_assignee ON project_requests(workspace_id, assignee_id, status);

CREATE TABLE project_comments (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  request_id TEXT,
  user_id TEXT,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_pcomments_project ON project_comments(workspace_id, project_id, created_at);
