#!/usr/bin/env node
// backfill-campaign-attribution.mjs — historical ap_flow campaign sends into
// Global Inbox conversations/messages + explicit lead attribution.
//
//   node web/ap_flow/scripts/backfill-campaign-attribution.mjs [--dry-run]
//
// Creates campaign-only conversations (no leads) for sent/delivered/read
// recipients, inserts the outbound template message linked to the campaign,
// links campaign_recipients rows, and attributes existing leads from the latest
// campaign message in the same conversation before their first inbound reply.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dryRun = process.argv.includes('--dry-run');
const pass2Only = process.argv.includes('--pass2-only');
const apflowDir = join(process.cwd(), 'web', 'ap_flow');

function wranglerJson(sql) {
  const out = execFileSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', 'apflow-db', '--remote', '--json', '--command', sql], {
    cwd: apflowDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 256 * 1024 * 1024,
  });
  const parsed = JSON.parse(out);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const rows = [];
  for (const item of arr) if (Array.isArray(item?.results)) rows.push(...item.results);
  return rows;
}

function execSqlFile(sql) {
  const dir = mkdtempSync(join(tmpdir(), 'apflow-backfill-'));
  const file = join(dir, 'chunk.sql');
  try {
    writeFileSync(file, sql);
    execFileSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', 'apflow-db', '--remote', '--file', file], {
      cwd: apflowDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } finally {
    if (existsSync(file)) rmSync(file);
    rmSync(dir, { recursive: true, force: true });
  }
}

function esc(v) {
  if (v === null || v === undefined) return 'NULL';
  return "'" + String(v).replace(/'/g, "''") + "'";
}
const digits = (v) => String(v ?? '').replace(/[^0-9]/g, '');
const last10 = (v) => digits(v).slice(-10);
function parseJson(v) {
  if (v && typeof v === 'object') return v;
  try { return JSON.parse(String(v ?? '{}')); } catch { return {}; }
}
function renderBody(tpl, params) {
  return String(tpl ?? '').replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_m, key) => String(params?.[String(key).trim()] ?? ''));
}

const campaigns = new Map(
  wranglerJson(
    `SELECT c.id, c.name, c.template_id, c.started_at, c.created_at,
            t.name AS template_name, t.body_text
       FROM campaigns c JOIN templates t ON t.id = c.template_id`,
  ).map((c) => [String(c.id), c]),
);
const recipients = wranglerJson(
  `SELECT id, campaign_id, phone, params, media_url, status, wamid, created_at, updated_at
     FROM campaign_recipients
    WHERE status IN ('SENT', 'DELIVERED', 'READ')
    ORDER BY created_at ASC`,
);
const existingConversations = wranglerJson(
  "SELECT id, phone, contact_id, lead_id, name FROM conversations",
);
const existingContacts = wranglerJson("SELECT id, phone, name FROM contacts");

const convByPhone = new Map();
const convByLast10 = new Map();
for (const c of existingConversations) {
  convByPhone.set(digits(c.phone), c);
  convByLast10.set(last10(c.phone), c);
}
const contactByPhone = new Map();
const contactByLast10 = new Map();
for (const c of existingContacts) {
  if (c.phone) {
    contactByPhone.set(digits(c.phone), c);
    contactByLast10.set(last10(c.phone), c);
  }
}

const statements = [];
const newContacts = new Map();
const newConversations = new Map();
const stats = { recipients: recipients.length, conversationsCreated: 0, messages: 0, updatedRecipients: 0 };

for (const r of recipients) {
  const campaign = campaigns.get(String(r.campaign_id));
  if (!campaign) continue;
  const phone = String(r.phone || '');
  const d = digits(phone);
  if (!d) continue;
  let conv = convByPhone.get(d) || convByLast10.get(last10(phone));
  let contactId = conv?.contact_id || contactByPhone.get(d)?.id || contactByLast10.get(last10(phone))?.id || "";
  if (!contactId) {
    contactId = "wa-contact-camp-" + d;
    if (!newContacts.has(contactId)) {
      newContacts.set(contactId, { id: contactId, phone, name: phone });
      statements.push(
        `INSERT OR IGNORE INTO contacts (id, name, phone, created_at, updated_at) VALUES (${esc(contactId)}, ${esc(phone)}, ${esc(phone)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
      );
      statements.push(
        `INSERT OR IGNORE INTO contact_identities (id, contact_id, channel, identifier, display_name, created_at) VALUES (${esc("wa-identity-camp-" + d)}, ${esc(contactId)}, 'WHATSAPP', ${esc(phone)}, ${esc(phone)}, CURRENT_TIMESTAMP);`,
      );
    }
  }
  const params = parseJson(r.params);
  const body = renderBody(campaign.body_text, params).slice(0, 4000);
  const sentAt = String(campaign.started_at || r.updated_at || r.created_at || new Date().toISOString());
  const raw = JSON.stringify({
    campaign_id: campaign.id,
    campaign_name: campaign.name,
    template_id: campaign.template_id,
    template_name: campaign.template_name,
    media_url: r.media_url || null,
    params,
    backfilled: true,
  });
  if (!conv) {
    const convId = "wa-conv-camp-" + d;
    conv = { id: convId, phone, contact_id: contactId, lead_id: null, name: phone };
    convByPhone.set(d, conv);
    convByLast10.set(last10(phone), conv);
    newConversations.set(convId, { ...conv, firstAt: sentAt, lastAt: sentAt, preview: body.slice(0, 200) });
    stats.conversationsCreated += 1;
  } else if (newConversations.has(conv.id)) {
    const entry = newConversations.get(conv.id);
    if (sentAt < entry.firstAt) entry.firstAt = sentAt;
    if (sentAt >= entry.lastAt) {
      entry.lastAt = sentAt;
      entry.preview = body.slice(0, 200);
    }
  }
  const messageId = "wa-camp-msg-" + String(r.id);
  statements.push(
    `INSERT OR IGNORE INTO messages
       (id, conversation_id, channel, direction, type, body, template_id, wamid, status, raw,
        created_at, updated_at, campaign_id, campaign_recipient_id)
     VALUES (${esc(messageId)}, ${esc(conv.id)}, 'WHATSAPP', 'OUTBOUND', 'TEMPLATE', ${esc(body)},
             ${esc(campaign.template_id)}, ${r.wamid ? esc(r.wamid) : 'NULL'},
             ${esc(String(r.status || 'SENT'))}, ${esc(raw)}, ${esc(sentAt)}, ${esc(sentAt)},
             ${esc(campaign.id)}, ${esc(r.id)});`,
  );
  statements.push(
    `UPDATE campaign_recipients
        SET conversation_id = ${esc(conv.id)}, contact_id = ${esc(contactId)},
            message_id = ${esc(messageId)}, sent_at = COALESCE(sent_at, ${esc(sentAt)}),
            updated_at = CURRENT_TIMESTAMP
      WHERE id = ${esc(r.id)};`,
  );
  stats.messages += 1;
  stats.updatedRecipients += 1;
}

const conversationInserts = [];
for (const c of newConversations.values()) {
  conversationInserts.push(
    `INSERT OR IGNORE INTO conversations
       (id, phone, channel, thread_key, contact_id, name, created_at, last_message_at,
        last_message_preview, last_message_direction, updated_at)
     VALUES (${esc(c.id)}, ${esc(c.phone)}, 'WHATSAPP', ${esc("WHATSAPP:" + c.phone)}, ${esc(c.contact_id)},
             ${esc(c.name)}, ${esc(c.firstAt)}, ${esc(c.lastAt)}, ${esc(c.preview)}, 'OUTBOUND', CURRENT_TIMESTAMP);`,
  );
}
const allStatements = [...conversationInserts, ...statements];

if (!dryRun && !pass2Only) {
  for (let i = 0; i < allStatements.length; i += 500) {
    execSqlFile(allStatements.slice(i, i + 500).join('\n'));
  }
}

// Pass 2: attribute existing leads from the latest campaign message in the
// same conversation before their first inbound reply.
const leadRows = dryRun
  ? []
  : wranglerJson(
      `SELECT c.id AS conversation_id, c.lead_id,
              (SELECT MIN(m.created_at) FROM messages m
                WHERE m.conversation_id = c.id AND m.direction = 'INBOUND') AS first_inbound
         FROM conversations c WHERE c.lead_id IS NOT NULL`,
    );
const campaignMessages = dryRun
  ? []
  : wranglerJson(
      `SELECT m.conversation_id, m.id AS message_id, m.wamid, m.campaign_id, m.created_at,
              m.template_id, c.name AS campaign_name, t.name AS template_name
         FROM messages m
         JOIN conversations cv ON cv.id = m.conversation_id
         LEFT JOIN campaigns c ON c.id = m.campaign_id
         LEFT JOIN templates t ON t.id = m.template_id
        WHERE cv.lead_id IS NOT NULL AND m.campaign_id IS NOT NULL AND m.direction = 'OUTBOUND'
        ORDER BY m.created_at ASC`,
    );
const messagesByConversation = new Map();
for (const m of campaignMessages) {
  const key = String(m.conversation_id);
  if (!messagesByConversation.has(key)) messagesByConversation.set(key, []);
  messagesByConversation.get(key).push(m);
}
const attributionStatements = [];
for (const row of leadRows) {
  if (!row.first_inbound) continue;
  const candidates = (messagesByConversation.get(String(row.conversation_id)) || [])
    .filter((m) => new Date(m.created_at).getTime() <= new Date(row.first_inbound).getTime());
  const msg = candidates[candidates.length - 1];
  if (!msg) continue;
  const details = JSON.stringify({ backfilled: true });
  attributionStatements.push(
    `INSERT OR IGNORE INTO lead_attributions
       (lead_id, kind, channel_label, campaign_id, campaign_name, ad_id, ad_name,
        template_id, template_name, subject, sent_at, matched_by, message_id, wamid,
        conversation_id, payload, created_at, updated_at)
     VALUES (${esc(row.lead_id)}, 'whatsapp', 'WhatsApp', ${esc(msg.campaign_id)},
             ${esc(msg.campaign_name || '')}, NULL, '', ${esc(msg.template_id || '')},
             ${esc(msg.template_name || '')}, '', ${esc(msg.created_at)}, 'latest_campaign_in_conversation',
             ${esc(msg.message_id)}, ${msg.wamid ? esc(msg.wamid) : 'NULL'},
             ${esc(row.conversation_id)}, ${esc(details)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);`,
  );
}
if (!dryRun && attributionStatements.length) {
  for (let i = 0; i < attributionStatements.length; i += 300) {
    execSqlFile(attributionStatements.slice(i, i + 300).join('\n'));
  }
}
stats.attributedLeads = attributionStatements.length;
console.log(JSON.stringify({ dryRun, ...stats }));
