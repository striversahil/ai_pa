export const SCHEMA = `CREATE TABLE IF NOT EXISTS users (
 id TEXT PRIMARY KEY,
 email TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'admin',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS settings (
 key TEXT PRIMARY KEY,
 value TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS templates (
 id TEXT PRIMARY KEY,
 meta_id TEXT,
 name TEXT NOT NULL,
 language TEXT NOT NULL DEFAULT 'en_US',
 category TEXT NOT NULL DEFAULT 'MARKETING',
 header_type TEXT NOT NULL DEFAULT 'NONE',
 header_text TEXT,
 header_media_url TEXT,
 body_text TEXT NOT NULL,
 footer_text TEXT,
 buttons TEXT NOT NULL DEFAULT '[]',
 samples TEXT NOT NULL DEFAULT '{}',
 status TEXT NOT NULL DEFAULT 'DRAFT',
 rejection_reason TEXT,
 quality TEXT,
 submitted_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS template_events (
 id TEXT PRIMARY KEY,
 template_id TEXT NOT NULL REFERENCES templates(id) ON DELETE CASCADE,
 status TEXT NOT NULL,
 note TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS media_assets (
 id TEXT PRIMARY KEY,
 filename TEXT NOT NULL,
 mime TEXT NOT NULL,
 size INTEGER NOT NULL,
 data BLOB NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS imports (
 id TEXT PRIMARY KEY,
 filename TEXT NOT NULL,
 headers TEXT NOT NULL DEFAULT '[]',
 mapping TEXT NOT NULL DEFAULT '{}',
 total_rows INTEGER NOT NULL DEFAULT 0,
 valid_rows INTEGER NOT NULL DEFAULT 0,
 invalid_rows INTEGER NOT NULL DEFAULT 0,
 suppressed_rows INTEGER NOT NULL DEFAULT 0,
 errors TEXT NOT NULL DEFAULT '[]',
 template_id TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS import_rows (
 id TEXT PRIMARY KEY,
 import_id TEXT NOT NULL REFERENCES imports(id) ON DELETE CASCADE,
 row_number INTEGER NOT NULL,
 raw TEXT NOT NULL DEFAULT '{}',
 phone TEXT,
 params TEXT NOT NULL DEFAULT '{}',
 media_url TEXT,
 opted_in INTEGER NOT NULL DEFAULT 1,
 status TEXT NOT NULL DEFAULT 'PENDING',
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS campaigns (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 template_id TEXT NOT NULL REFERENCES templates(id),
 import_id TEXT REFERENCES imports(id),
 status TEXT NOT NULL DEFAULT 'DRAFT',
 rate INTEGER NOT NULL DEFAULT 10,
 total_count INTEGER NOT NULL DEFAULT 0,
 sent_count INTEGER NOT NULL DEFAULT 0,
 delivered_count INTEGER NOT NULL DEFAULT 0,
 read_count INTEGER NOT NULL DEFAULT 0,
 failed_count INTEGER NOT NULL DEFAULT 0,
 skipped_count INTEGER NOT NULL DEFAULT 0,
 estimated_cost REAL NOT NULL DEFAULT 0,
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 started_at TEXT,
 completed_at TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS campaign_recipients (
 id TEXT PRIMARY KEY,
 campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
 row_number INTEGER NOT NULL,
 phone TEXT NOT NULL,
 params TEXT NOT NULL DEFAULT '{}',
 media_url TEXT,
 status TEXT NOT NULL DEFAULT 'PENDING',
 wamid TEXT,
 error_code TEXT,
 error_message TEXT,
 attempts INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE (campaign_id, phone)
);
CREATE TABLE IF NOT EXISTS conversations (
 id TEXT PRIMARY KEY,
 phone TEXT UNIQUE NOT NULL,
 name TEXT,
 profile_name TEXT,
 mode TEXT NOT NULL DEFAULT 'AUTO',
 last_message_at TEXT,
 last_message_preview TEXT,
 last_message_direction TEXT,
 unread_count INTEGER NOT NULL DEFAULT 0,
 last_inbound_at TEXT,
 service_window_expires_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS messages (
 id TEXT PRIMARY KEY,
 conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
 direction TEXT NOT NULL,
 type TEXT NOT NULL DEFAULT 'TEXT',
 body TEXT,
 template_id TEXT REFERENCES templates(id) ON DELETE SET NULL,
 wamid TEXT UNIQUE,
 status TEXT NOT NULL DEFAULT 'PENDING',
 error_code TEXT,
 error_message TEXT,
 media_id TEXT,
 media_mime TEXT,
 raw TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS suppressions (
 id TEXT PRIMARY KEY,
 phone TEXT UNIQUE NOT NULL,
 reason TEXT NOT NULL DEFAULT 'Opt-out',
 source TEXT NOT NULL DEFAULT 'manual',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS webhook_events (
 id TEXT PRIMARY KEY,
 field TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS schema_migrations (
 id TEXT PRIMARY KEY,
 applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS job_locks (
 name TEXT PRIMARY KEY,
 token TEXT NOT NULL,
 lease_expires_at TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_templates_status ON templates(status);
CREATE INDEX IF NOT EXISTS idx_template_events_template ON template_events(template_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_import_rows_import ON import_rows(import_id);
CREATE INDEX IF NOT EXISTS idx_recipients_campaign_status ON campaign_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_recipients_wamid ON campaign_recipients(wamid);
CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns(status);
CREATE INDEX IF NOT EXISTS idx_conversations_last_message ON conversations(last_message_at DESC);
CREATE INDEX IF NOT EXISTS idx_conversations_unread ON conversations(unread_count DESC);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_messages_wamid ON messages(wamid);
`;

/**
 * D1's `exec()` splits its input per line, so a multi-line schema cannot be
 * passed to it. Splitting here and using `batch()` keeps every statement
 * intact and runs the whole schema in one transaction.
 */
export const SCHEMA_STATEMENTS: string[] = SCHEMA.split(/;\s*\n/)
  .map((statement) => statement.trim() + ";")
  .filter((statement) => statement !== ";");
