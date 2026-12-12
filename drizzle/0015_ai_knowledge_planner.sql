CREATE TABLE IF NOT EXISTS knowledge_entries (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '通用',
  tags TEXT NOT NULL DEFAULT '',
  capacity TEXT NOT NULL DEFAULT '',
  duration_hint TEXT NOT NULL DEFAULT '',
  season_hint TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  source_name TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_knowledge_entries_scope_active
  ON knowledge_entries(scope, is_active, updated_at);

CREATE TABLE IF NOT EXISTS ai_generated_plans (
  id TEXT PRIMARY KEY NOT NULL,
  title TEXT NOT NULL,
  demand_json TEXT NOT NULL,
  plan_json TEXT NOT NULL,
  generation_mode TEXT NOT NULL DEFAULT 'smart_engine',
  used_knowledge_ids TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ai_generated_plans_created
  ON ai_generated_plans(created_at);
