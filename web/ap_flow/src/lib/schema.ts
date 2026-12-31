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
CREATE TABLE IF NOT EXISTS contacts (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL DEFAULT '',
 company TEXT,
 email TEXT,
 phone TEXT,
 notes TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS contact_identities (
 id TEXT PRIMARY KEY,
 contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 channel TEXT NOT NULL,
 identifier TEXT NOT NULL,
 display_name TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE (channel, identifier)
);
CREATE TABLE IF NOT EXISTS lead_sources (
 id TEXT PRIMARY KEY,
 channel TEXT NOT NULL,
 provider TEXT NOT NULL DEFAULT 'builtin',
 name TEXT NOT NULL,
 enabled INTEGER NOT NULL DEFAULT 1,
 config TEXT NOT NULL DEFAULT '{}',
 last_synced_at TEXT,
 last_error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS leads (
 id TEXT PRIMARY KEY,
 contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
 source_id TEXT REFERENCES lead_sources(id) ON DELETE SET NULL,
 conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
 external_id TEXT,
 title TEXT,
 description TEXT,
 status TEXT NOT NULL DEFAULT 'NEW',
 priority TEXT NOT NULL DEFAULT 'NORMAL',
 assignee TEXT,
 value REAL,
 currency TEXT NOT NULL DEFAULT 'INR',
 tags TEXT NOT NULL DEFAULT '[]',
 payload TEXT NOT NULL DEFAULT '{}',
 last_activity_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE (source_id, external_id)
);
CREATE TABLE IF NOT EXISTS lead_events (
 id TEXT PRIMARY KEY,
 lead_id TEXT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
 contact_id TEXT,
 conversation_id TEXT,
 type TEXT NOT NULL,
 channel TEXT,
 actor TEXT,
 summary TEXT,
 detail TEXT,
 payload TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS lead_attributions (
 lead_id TEXT PRIMARY KEY,
 kind TEXT NOT NULL DEFAULT 'none',
 channel_label TEXT NOT NULL DEFAULT '',
 campaign_id TEXT,
 campaign_name TEXT NOT NULL DEFAULT '',
 ad_id TEXT,
 ad_name TEXT NOT NULL DEFAULT '',
 template_id TEXT,
 template_name TEXT NOT NULL DEFAULT '',
 subject TEXT NOT NULL DEFAULT '',
 sent_at TEXT,
 matched_by TEXT NOT NULL DEFAULT '',
 message_id TEXT,
 wamid TEXT,
 conversation_id TEXT,
 payload TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS webhook_events (
 id TEXT PRIMARY KEY,
 field TEXT NOT NULL,
 payload TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS meta_ads_campaigns (
 id TEXT PRIMARY KEY,
 meta_id TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL,
 objective TEXT,
 status TEXT,
 effective_status TEXT,
 daily_budget INTEGER,
 lifetime_budget INTEGER,
 special_ad_categories TEXT NOT NULL DEFAULT '[]',
 created_time TEXT,
 synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 raw TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS meta_ads_adsets (
 id TEXT PRIMARY KEY,
 meta_id TEXT UNIQUE NOT NULL,
 campaign_meta_id TEXT NOT NULL,
 name TEXT NOT NULL,
 status TEXT,
 effective_status TEXT,
 daily_budget INTEGER,
 optimization_goal TEXT,
 billing_event TEXT,
 destination_type TEXT,
 targeting TEXT NOT NULL DEFAULT '{}',
 promoted_object TEXT NOT NULL DEFAULT '{}',
 start_time TEXT,
 end_time TEXT,
 synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 raw TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS meta_ads_ads (
 id TEXT PRIMARY KEY,
 meta_id TEXT UNIQUE NOT NULL,
 adset_meta_id TEXT NOT NULL,
 campaign_meta_id TEXT,
 name TEXT NOT NULL,
 status TEXT,
 effective_status TEXT,
 creative_id TEXT,
 synced_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 raw TEXT NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS meta_ad_responses (
 id TEXT PRIMARY KEY,
 type TEXT NOT NULL,
 source TEXT NOT NULL DEFAULT 'meta',
 external_id TEXT,
 campaign_meta_id TEXT,
 adset_meta_id TEXT,
 ad_meta_id TEXT,
 form_id TEXT,
 ctwa_clid TEXT,
 campaign_name TEXT,
 ad_name TEXT,
 headline TEXT,
 landing_link_id TEXT,
 lead_id TEXT,
 contact_id TEXT,
 conversation_id TEXT,
 payload TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tracking_links (
 id TEXT PRIMARY KEY,
 slug TEXT UNIQUE NOT NULL,
 name TEXT NOT NULL,
 destination_url TEXT NOT NULL,
 utm_source TEXT NOT NULL DEFAULT 'meta',
 utm_medium TEXT NOT NULL DEFAULT 'paid',
 utm_campaign TEXT,
 utm_content TEXT,
 utm_term TEXT,
 meta_campaign_id TEXT,
 meta_adset_id TEXT,
 meta_ad_id TEXT,
 enabled INTEGER NOT NULL DEFAULT 1,
 clicks INTEGER NOT NULL DEFAULT 0,
 leads INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS tracking_events (
 id TEXT PRIMARY KEY,
 link_id TEXT REFERENCES tracking_links(id) ON DELETE SET NULL,
 slug TEXT,
 session_id TEXT,
 event_type TEXT NOT NULL,
 destination_url TEXT,
 landing_url TEXT,
 referrer TEXT,
 utm_source TEXT,
 utm_medium TEXT,
 utm_campaign TEXT,
 utm_content TEXT,
 utm_term TEXT,
 fbclid TEXT,
 ctwa_clid TEXT,
 lead_id TEXT,
 contact_id TEXT,
 metadata TEXT NOT NULL DEFAULT '{}',
 user_agent TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS email_campaigns (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 subject TEXT NOT NULL,
 preheader TEXT,
 from_name TEXT,
 from_email TEXT,
 reply_to TEXT,
 html_body TEXT NOT NULL,
 text_body TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'DRAFT',
 total_count INTEGER NOT NULL DEFAULT 0,
 sent_count INTEGER NOT NULL DEFAULT 0,
 delivered_count INTEGER NOT NULL DEFAULT 0,
 bounced_count INTEGER NOT NULL DEFAULT 0,
 complained_count INTEGER NOT NULL DEFAULT 0,
 unsubscribed_count INTEGER NOT NULL DEFAULT 0,
 failed_count INTEGER NOT NULL DEFAULT 0,
 skipped_count INTEGER NOT NULL DEFAULT 0,
 linter TEXT NOT NULL DEFAULT '[]',
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 started_at TEXT,
 completed_at TEXT,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS email_recipients (
 id TEXT PRIMARY KEY,
 campaign_id TEXT NOT NULL REFERENCES email_campaigns(id) ON DELETE CASCADE,
 email TEXT NOT NULL,
 name TEXT,
 contact_id TEXT,
 lead_id TEXT,
 unsubscribe_token TEXT UNIQUE NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING',
 attempts INTEGER NOT NULL DEFAULT 0,
 message_id TEXT,
 error_code TEXT,
 error_message TEXT,
 sent_at TEXT,
 delivered_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE (campaign_id, email)
);
CREATE TABLE IF NOT EXISTS email_suppressions (
 id TEXT PRIMARY KEY,
 email TEXT UNIQUE NOT NULL,
 reason TEXT NOT NULL DEFAULT 'unsubscribe',
 source TEXT NOT NULL DEFAULT 'manual',
 metadata TEXT NOT NULL DEFAULT '{}',
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS email_events (
 id TEXT PRIMARY KEY,
 campaign_id TEXT,
 recipient_id TEXT,
 email TEXT,
 type TEXT NOT NULL,
 detail TEXT,
 payload TEXT NOT NULL DEFAULT '{}',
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
CREATE TABLE IF NOT EXISTS api_keys (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 key_prefix TEXT NOT NULL,
 key_hash TEXT UNIQUE NOT NULL,
 scopes TEXT NOT NULL DEFAULT '["read"]',
 enabled INTEGER NOT NULL DEFAULT 1,
 last_used_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS webhook_subscriptions (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 url TEXT NOT NULL,
 secret_enc TEXT NOT NULL,
 events TEXT NOT NULL DEFAULT '[]',
 channels TEXT NOT NULL DEFAULT '[]',
 enabled INTEGER NOT NULL DEFAULT 1,
 last_success_at TEXT,
 last_failure_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
 id TEXT PRIMARY KEY,
 subscription_id TEXT NOT NULL REFERENCES webhook_subscriptions(id) ON DELETE CASCADE,
 event_id TEXT NOT NULL,
 event_type TEXT NOT NULL,
 payload TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'PENDING',
 attempts INTEGER NOT NULL DEFAULT 0,
 response_status INTEGER,
 response_body TEXT,
 next_attempt_at TEXT,
 delivered_at TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS api_idempotency (
 id TEXT PRIMARY KEY,
 key TEXT NOT NULL,
 method TEXT NOT NULL,
 path TEXT NOT NULL,
 response_status INTEGER NOT NULL,
 response_body TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE (key, method, path)
);
CREATE TABLE IF NOT EXISTS schedules (
 id TEXT PRIMARY KEY,
 name TEXT NOT NULL,
 kind TEXT NOT NULL,
 target_id TEXT,
 payload TEXT NOT NULL DEFAULT '{}',
 schedule_type TEXT NOT NULL DEFAULT 'once',
 next_run_at TEXT,
 timezone TEXT NOT NULL DEFAULT 'UTC',
 recurrence TEXT,
 status TEXT NOT NULL DEFAULT 'SCHEDULED',
 attempts INTEGER NOT NULL DEFAULT 0,
 last_error TEXT,
 last_run_at TEXT,
 completed_at TEXT,
 created_by TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS schedule_runs (
 id TEXT PRIMARY KEY,
 schedule_id TEXT NOT NULL REFERENCES schedules(id) ON DELETE CASCADE,
 run_at TEXT NOT NULL,
 started_at TEXT,
 finished_at TEXT,
 status TEXT NOT NULL DEFAULT 'RUNNING',
 result TEXT NOT NULL DEFAULT '{}',
 error TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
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
CREATE INDEX IF NOT EXISTS idx_contact_identities_contact ON contact_identities(contact_id);
CREATE INDEX IF NOT EXISTS idx_lead_sources_channel ON lead_sources(channel);
CREATE INDEX IF NOT EXISTS idx_leads_contact ON leads(contact_id);
CREATE INDEX IF NOT EXISTS idx_leads_source ON leads(source_id, external_id);
CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);
CREATE INDEX IF NOT EXISTS idx_leads_assignee ON leads(assignee);
CREATE INDEX IF NOT EXISTS idx_leads_conversation ON leads(conversation_id);
CREATE INDEX IF NOT EXISTS idx_lead_events_lead ON lead_events(lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_lead_attributions_campaign ON lead_attributions(campaign_id);
CREATE INDEX IF NOT EXISTS idx_lead_attributions_conversation ON lead_attributions(conversation_id);
CREATE INDEX IF NOT EXISTS idx_meta_ads_adsets_campaign ON meta_ads_adsets(campaign_meta_id);
CREATE INDEX IF NOT EXISTS idx_meta_ads_ads_adset ON meta_ads_ads(adset_meta_id);
CREATE INDEX IF NOT EXISTS idx_meta_ads_ads_campaign ON meta_ads_ads(campaign_meta_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_meta_ad_responses_external ON meta_ad_responses(source, external_id);
CREATE INDEX IF NOT EXISTS idx_meta_ad_responses_type ON meta_ad_responses(type);
CREATE INDEX IF NOT EXISTS idx_meta_ad_responses_created ON meta_ad_responses(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_meta_ad_responses_lead ON meta_ad_responses(lead_id);
CREATE INDEX IF NOT EXISTS idx_tracking_events_link ON tracking_events(link_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracking_events_created ON tracking_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tracking_events_session ON tracking_events(session_id);
CREATE INDEX IF NOT EXISTS idx_email_campaigns_status ON email_campaigns(status);
CREATE INDEX IF NOT EXISTS idx_email_recipients_campaign_status ON email_recipients(campaign_id, status);
CREATE INDEX IF NOT EXISTS idx_email_recipients_email ON email_recipients(email);
CREATE INDEX IF NOT EXISTS idx_email_suppressions_created ON email_suppressions(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_events_campaign ON email_events(campaign_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_email_events_created ON email_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_due ON webhook_deliveries(status, next_attempt_at);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_sub ON webhook_deliveries(subscription_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_webhook_deliveries_event ON webhook_deliveries(event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_schedules_due ON schedules(status, next_run_at);
CREATE INDEX IF NOT EXISTS idx_schedules_kind ON schedules(kind, status);
CREATE INDEX IF NOT EXISTS idx_schedule_runs_schedule ON schedule_runs(schedule_id, created_at DESC);
`;

/**
 * D1's `exec()` splits its input per line, so a multi-line schema cannot be
 * passed to it. Splitting here and using `batch()` keeps every statement
 * intact and runs the whole schema in one transaction.
 */
export const SCHEMA_STATEMENTS: string[] = SCHEMA.split(/;\s*\n/)
  .map((statement) => statement.trim() + ";")
  .filter((statement) => statement !== ";");
