import type { D1Database } from "./d1";

export interface Migration {
  /** Stable, ordered id. Never renumber an applied migration. */
  id: string;
  /** Additive, idempotent statements. D1 batches them as one transaction. */
  statements: string[];
}

const BUILTIN_SOURCES: Array<[string, string, string]> = [
  ["builtin:whatsapp", "WHATSAPP", "WhatsApp"],
  ["builtin:email", "EMAIL", "Email"],
  ["builtin:indiamart", "INDIAMART", "IndiaMART"],
  ["builtin:tradeindia", "TRADEINDIA", "TradeIndia"],
  ["builtin:alibaba", "ALIBABA", "Alibaba.com"],
  ["builtin:justdial", "JUSTDIAL", "JustDial"],
  ["builtin:meta_ads", "META_ADS", "Meta Ads"],
  ["builtin:web", "WEB", "Web forms"],
  ["builtin:manual", "MANUAL", "Manual entry"],
  ["builtin:other", "OTHER", "Other"],
];

const SOURCE_INSERTS = BUILTIN_SOURCES.map(
  ([id, channel, name]) =>
    `INSERT OR IGNORE INTO lead_sources (id, channel, provider, name, enabled, config) VALUES ('${id}', '${channel}', 'builtin', '${name}', 1, '{}')`
);

/**
 * Ordered additive migrations for databases that already exist in production.
 * New tables and indexes belong in `schema.ts` (all CREATE ... IF NOT EXISTS);
 * this list is only for ALTERs and data backfills. Columns added here are not
 * declared in `schema.ts` for pre-existing tables, so the ALTER runs on both
 * fresh and existing databases.
 */
export const MIGRATIONS: Migration[] = [
  {
    id: "0001_global_inbox",
    statements: [
      ...SOURCE_INSERTS,
      "ALTER TABLE conversations ADD COLUMN channel TEXT NOT NULL DEFAULT 'WHATSAPP'",
      "ALTER TABLE conversations ADD COLUMN contact_id TEXT",
      "ALTER TABLE conversations ADD COLUMN lead_id TEXT",
      "ALTER TABLE conversations ADD COLUMN thread_key TEXT",
      "ALTER TABLE messages ADD COLUMN channel TEXT NOT NULL DEFAULT 'WHATSAPP'",
      "CREATE UNIQUE INDEX IF NOT EXISTS idx_conversations_thread_key ON conversations(thread_key)",
      "CREATE INDEX IF NOT EXISTS idx_conversations_channel ON conversations(channel)",
      "CREATE INDEX IF NOT EXISTS idx_conversations_contact ON conversations(contact_id)",
      "CREATE INDEX IF NOT EXISTS idx_conversations_lead ON conversations(lead_id)",
      "UPDATE conversations SET thread_key = 'WHATSAPP:' || phone WHERE thread_key IS NULL",
      `INSERT OR IGNORE INTO contacts (id, name, phone, created_at, updated_at)
       SELECT 'wa-contact-' || id, COALESCE(NULLIF(name, ''), phone), phone, created_at, updated_at
       FROM conversations WHERE channel = 'WHATSAPP'`,
      `INSERT OR IGNORE INTO contact_identities (id, contact_id, channel, identifier, display_name, created_at)
       SELECT 'wa-identity-' || id, 'wa-contact-' || id, 'WHATSAPP', phone, profile_name, created_at
       FROM conversations WHERE channel = 'WHATSAPP'`,
      `INSERT OR IGNORE INTO leads (id, contact_id, source_id, conversation_id, title, status, priority, created_at, updated_at, last_activity_at)
       SELECT 'wa-lead-' || c.id,
              'wa-contact-' || c.id,
              'builtin:whatsapp',
              c.id,
              COALESCE(NULLIF(c.name, ''), c.phone),
              CASE WHEN c.last_message_direction = 'OUTBOUND' THEN 'CONTACTED' ELSE 'NEW' END,
              'NORMAL',
              c.created_at,
              c.updated_at,
              COALESCE(c.last_message_at, c.created_at)
       FROM conversations c
       WHERE c.channel = 'WHATSAPP'
         AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.conversation_id = c.id)`,
      `UPDATE conversations
          SET contact_id = 'wa-contact-' || id, lead_id = 'wa-lead-' || id
        WHERE channel = 'WHATSAPP' AND contact_id IS NULL`,
    ],
  },
  {
    id: "0002_campaign_attribution",
    statements: [
      "ALTER TABLE messages ADD COLUMN campaign_id TEXT",
      "ALTER TABLE messages ADD COLUMN campaign_recipient_id TEXT",
      "ALTER TABLE campaign_recipients ADD COLUMN conversation_id TEXT",
      "ALTER TABLE campaign_recipients ADD COLUMN contact_id TEXT",
      "ALTER TABLE campaign_recipients ADD COLUMN message_id TEXT",
      "ALTER TABLE campaign_recipients ADD COLUMN sent_at TEXT",
      "CREATE INDEX IF NOT EXISTS idx_messages_campaign ON messages(campaign_id)",
      "CREATE INDEX IF NOT EXISTS idx_recipients_conversation ON campaign_recipients(conversation_id)",
    ],
  },
];

export async function runMigrations(db: D1Database): Promise<void> {
  const applied = await db.prepare("SELECT id FROM schema_migrations").all<{ id: string }>();
  const done = new Set((applied.results ?? []).map((row) => row.id));
  for (const migration of MIGRATIONS) {
    if (done.has(migration.id)) continue;
    await db.batch([
      ...migration.statements.map((statement) => db.prepare(statement)),
      db.prepare("INSERT INTO schema_migrations (id) VALUES (?)").bind(migration.id),
    ]);
  }
}
