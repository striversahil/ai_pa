#!/usr/bin/env node
// backfill-apflow-attribution.mjs — copy ap_flow's explicit lead_attributions
// snapshots into Founder OS hlp_dm_lead_attribution (one-time backfill).
//
//   node scripts/backfill-apflow-attribution.mjs [--crm-db waba-worker-staging]
//
// Requires CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID exported (never source
// the root .env). Production CRM writes are human-only.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const crmDb = (() => {
  const i = args.indexOf('--crm-db');
  return i >= 0 && args[i + 1] ? args[i + 1] : 'waba-worker';
})();
const apflowDb = 'apflow-db';
const backendDir = join(process.cwd(), 'founder-os_backend');

function wranglerJson(db, sql) {
  const out = execFileSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', db, '--remote', '--json', '--command', sql], {
    cwd: backendDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 128 * 1024 * 1024,
  });
  const parsed = JSON.parse(out);
  const arr = Array.isArray(parsed) ? parsed : [parsed];
  const rows = [];
  for (const item of arr) if (Array.isArray(item?.results)) rows.push(...item.results);
  return rows;
}

function esc(v) {
  if (v === null || v === undefined) return 'NULL';
  return "'" + String(v).replace(/'/g, "''") + "'";
}

const attrs = wranglerJson(
  apflowDb,
  `SELECT lead_id, kind, channel_label, campaign_id, campaign_name, ad_id, ad_name,
          template_id, template_name, subject, sent_at, matched_by, message_id, wamid,
          conversation_id, payload
     FROM lead_attributions WHERE kind <> 'none'`,
);
const tags = wranglerJson(
  crmDb,
  `SELECT leadId, apflowLeadId FROM hlp_dm_lead
    WHERE origin = 'ap_flow' AND apflowLeadId IS NOT NULL AND apflowLeadId <> ''`,
);
const leadByApflow = new Map(tags.map((r) => [String(r.apflowLeadId), String(r.leadId)]));
const now = new Date().toISOString();
const statements = [];
let matched = 0;

for (const a of attrs) {
  const leadId = leadByApflow.get(String(a.lead_id));
  if (!leadId) continue;
  let details = {};
  try {
    const p = typeof a.payload === 'string' ? JSON.parse(a.payload || '{}') : (a.payload || {});
    if (p && typeof p === 'object') details = p;
  } catch { /* keep empty */ }
  const match = {
    kind: String(a.kind),
    channelLabel: String(a.channel_label || ''),
    campaignId: String(a.campaign_id || ''),
    campaignName: String(a.campaign_name || ''),
    adId: String(a.ad_id || ''),
    adName: String(a.ad_name || ''),
    templateName: String(a.template_name || a.subject || ''),
    subject: String(a.subject || ''),
    sentAt: String(a.sent_at || ''),
    matchedBy: String(a.matched_by || 'ap_flow_explicit'),
    details,
  };
  matched += 1;
  statements.push(
    `INSERT INTO hlp_dm_lead_attribution
       (leadId, kind, channelLabel, campaignId, campaignName, adId, adName, templateName,
        subject, sentAt, matchedBy, matchesJson, resolvedAt, updatedAt)
     VALUES (${esc(leadId)}, ${esc(match.kind)}, ${esc(match.channelLabel)}, ${esc(match.campaignId)},
             ${esc(match.campaignName)}, ${esc(match.adId)}, ${esc(match.adName)}, ${esc(match.templateName)},
             ${esc(match.subject)}, ${esc(match.sentAt)}, ${esc(match.matchedBy)},
             ${esc(JSON.stringify([match]))}, ${esc(now)}, ${esc(now)})
     ON CONFLICT(leadId) DO UPDATE SET
       kind = excluded.kind, channelLabel = excluded.channelLabel, campaignId = excluded.campaignId,
       campaignName = excluded.campaignName, adId = excluded.adId, adName = excluded.adName,
       templateName = excluded.templateName, subject = excluded.subject, sentAt = excluded.sentAt,
       matchedBy = excluded.matchedBy, matchesJson = excluded.matchesJson,
       resolvedAt = excluded.resolvedAt, updatedAt = excluded.updatedAt;`,
  );
}

if (statements.length) {
  const dir = mkdtempSync(join(tmpdir(), 'apflow-attr-'));
  const file = join(dir, 'attribution.sql');
  try {
    for (let i = 0; i < statements.length; i += 200) {
      writeFileSync(file, statements.slice(i, i + 200).join('\n'));
      execFileSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', crmDb, '--remote', '--file', file], {
        cwd: backendDir,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    }
  } finally {
    if (existsSync(file)) rmSync(file);
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log(JSON.stringify({ apflowAttributions: attrs.length, crmLeads: tags.length, matched }));
