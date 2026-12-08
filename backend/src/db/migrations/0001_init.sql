CREATE TABLE programs (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  name             TEXT NOT NULL UNIQUE,
  github_repo      TEXT NOT NULL,
  jira_project_key TEXT NOT NULL,
  branch_pattern   TEXT NOT NULL DEFAULT 'release/*',
  issue_types      TEXT NOT NULL DEFAULT '["QA","QC"]',
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  github_login  TEXT NOT NULL UNIQUE,
  github_id     INTEGER UNIQUE,
  name          TEXT,
  avatar_url    TEXT,
  role          TEXT NOT NULL CHECK (role IN ('admin','tech_lead','scrum_master','developer')),
  status        TEXT NOT NULL DEFAULT 'invited' CHECK (status IN ('active','invited','disabled')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE user_programs (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id INTEGER NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, program_id)
);
CREATE INDEX idx_user_programs_program ON user_programs(program_id);

CREATE TABLE version_groups (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id INTEGER NOT NULL REFERENCES programs(id),
  name       TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE versions (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  program_id       INTEGER NOT NULL REFERENCES programs(id),
  version          TEXT NOT NULL,
  branch           TEXT NOT NULL,
  jira_fix_version TEXT NOT NULL,
  jql              TEXT NOT NULL,
  detection_mode   TEXT NOT NULL CHECK (detection_mode IN ('webhook_polling','polling_only')),
  pr_mode          TEXT NOT NULL CHECK (pr_mode IN ('on_demand','auto_confidence')),
  status           TEXT NOT NULL DEFAULT 'monitoring' CHECK (status IN ('monitoring','analyzing','closed')),
  group_id         INTEGER REFERENCES version_groups(id) ON DELETE SET NULL,
  created_by       INTEGER REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  last_synced_at   TEXT,
  UNIQUE (program_id, version)
);
CREATE INDEX idx_versions_program ON versions(program_id);
CREATE INDEX idx_versions_group ON versions(group_id);

CREATE TABLE tickets (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  jira_key        TEXT NOT NULL UNIQUE,
  program_id      INTEGER NOT NULL REFERENCES programs(id),
  version_id      INTEGER NOT NULL REFERENCES versions(id),
  issue_type      TEXT NOT NULL CHECK (issue_type IN ('QA','QC')),
  summary         TEXT,
  description     TEXT,
  jira_status     TEXT,
  jira_priority   TEXT,
  content_hash    TEXT,
  jira_created_at TEXT,
  jira_updated_at TEXT,
  last_synced_at  TEXT NOT NULL DEFAULT (datetime('now')),
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_tickets_version ON tickets(version_id);
CREATE INDEX idx_tickets_program ON tickets(program_id);

CREATE TABLE analyses (
  id                     INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id              INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  category               TEXT NOT NULL CHECK (category IN ('code','config','other','info','needs_review')),
  confidence             INTEGER NOT NULL CHECK (confidence BETWEEN 0 AND 100),
  analysis_text          TEXT,
  proposed_documentation TEXT,
  proposed_fix           TEXT,
  is_manual_override     INTEGER NOT NULL DEFAULT 0,
  model_used             TEXT,
  tokens_used            INTEGER,
  created_by             INTEGER REFERENCES users(id),
  created_at             TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_analyses_ticket_created ON analyses(ticket_id, created_at DESC);

CREATE TABLE pull_requests (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id          INTEGER NOT NULL REFERENCES tickets(id),
  pr_number          INTEGER,
  repo               TEXT NOT NULL,
  source_branch      TEXT NOT NULL,
  target_branch      TEXT NOT NULL,
  status             TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','approved','merged','discarded')),
  ci_status          TEXT CHECK (ci_status IN ('passed','failed','running')),
  auto_review_result TEXT,
  discard_reason     TEXT,
  created_by         INTEGER REFERENCES users(id),
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_pr_ticket ON pull_requests(ticket_id);
CREATE INDEX idx_pr_status ON pull_requests(status);

CREATE TABLE jira_actions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id     INTEGER NOT NULL REFERENCES tickets(id),
  action_type   TEXT NOT NULL CHECK (action_type IN ('comment','status_change')),
  content       TEXT,
  approved_by   INTEGER REFERENCES users(id),
  result        TEXT CHECK (result IN ('success','failed')),
  error_message TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_jira_actions_ticket ON jira_actions(ticket_id);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_by INTEGER REFERENCES users(id),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id    INTEGER REFERENCES users(id),
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   INTEGER,
  before_data TEXT,
  after_data  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_audit_entity ON audit_log(entity_type, entity_id);
