// lead-attribution.test.mjs — Guard: digital lead campaign attribution +
// merging new Global Inbox messages into an unattended Quick Capture lead.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const readBe = (p) => readFileSync(join(BACKEND_DIR, p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const attrPure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'dm-leads', 'attribution-pure.ts')));
const mergePure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'ap-flow', 'merge-pure.ts')));

describe('lead attribution pure rules', () => {
  it('normalises phone/email and checks campaign send time before lead arrival', () => {
    assert.equal(attrPure.phoneKey('+91 98942 51629'), '9894251629');
    assert.equal(attrPure.phoneKey('09894251629'), '9894251629');
    assert.equal(attrPure.phoneKey(''), '');
    assert.equal(attrPure.normalizeEmail(' Meera@Example.com '), 'meera@example.com');
    assert.equal(attrPure.isSentBeforeLead('2026-12-30 07:36:15', '2026-12-30T09:00:00Z'), true);
    assert.equal(attrPure.isSentBeforeLead('2026-12-30T10:00:00Z', '2026-12-30T09:00:00Z'), false);
    assert.equal(attrPure.isSentBeforeLead('bad', '2026-12-30T09:00:00Z'), false);
  });

  it('selects the latest campaign with Meta referral priority, keeping earlier matches', () => {
    const matches = [
      { kind: 'whatsapp', campaignId: 'wa1', campaignName: 'Flour mills', sentAt: '2026-12-30T06:00:00Z', matchedBy: 'whatsapp_campaign_recipient' },
      { kind: 'whatsapp', campaignId: 'wa2', campaignName: 'Conveyor belt', sentAt: '2026-12-30T07:00:00Z', matchedBy: 'whatsapp_campaign_recipient' },
      { kind: 'email', campaignId: 'em1', campaignName: 'Price list', sentAt: '2026-12-29T07:00:00Z', matchedBy: 'email_recipient' },
    ];
    const snap = attrPure.snapshotFromMatches(matches, 'WhatsApp', '2026-12-31T00:00:00Z');
    assert.equal(snap.kind, 'whatsapp');
    assert.equal(snap.primary.campaignName, 'Conveyor belt');
    assert.equal(snap.matches.length, 3);
    assert.equal(snap.matches[1].campaignName, 'Flour mills');

    const meta = attrPure.snapshotFromMatches([
      ...matches,
      { kind: 'meta', campaignId: 'c1', campaignName: 'Meta Diwali', adName: 'Ad 1', sentAt: '2026-12-30T05:00:00Z', matchedBy: 'ctwa_referral' },
    ], 'WhatsApp');
    assert.equal(meta.kind, 'meta');
    assert.equal(meta.primary.campaignName, 'Meta Diwali');

    assert.equal(attrPure.snapshotFromMatches([], 'WhatsApp').kind, 'none');
    assert.equal(attrPure.normalizeMatch({ kind: 'meta', campaignName: '' }), null);
  });
});

describe('Global Inbox message merge pure rules', () => {
  it('appends new messages and keeps the latest tail when over 2000 chars', () => {
    assert.equal(mergePure.mergeCaptureRawText('Need boxes', '500 pcs, share rate'), 'Need boxes\n\n500 pcs, share rate');
    assert.equal(mergePure.mergeCaptureRawText('Need boxes', 'Need boxes'), 'Need boxes');
    const long = 'A'.repeat(2000);
    const merged = mergePure.mergeCaptureRawText(long, 'LATEST MESSAGE');
    assert.ok(merged.length <= 2000);
    assert.ok(merged.includes('LATEST MESSAGE'), 'newest message survives the 2000-char cap');
    assert.ok(merged.includes('\n…\n'));
  });

  it('fills only blank contact fields on the existing lead', () => {
    const patch = mergePure.blankCaptureContactPatch(
      { contactName: 'Meera', contactPhone: '', clientCompany: '', contactEmail: '' },
      { contactName: 'Other', contactPhone: '+919876543210', clientCompany: 'Meera Foods', contactEmail: 'meera@example.com' },
    );
    assert.deepEqual(patch, { contactPhone: '+919876543210', clientCompany: 'Meera Foods', contactEmail: 'meera@example.com' });
  });
});

describe('lead attribution + inbound merge wiring', () => {
  it('resolves campaign attribution from read-only ap_flow tables and caches a snapshot', () => {
    const resolver = readBe('src/modules/dm-leads/attribution.ts');
    assert.match(resolver, /meta_ad_responses/);
    assert.match(resolver, /meta_ads_campaigns/);
    assert.match(resolver, /tracking_events/);
    assert.match(resolver, /email_recipients/);
    assert.match(resolver, /email_campaigns/);
    assert.match(resolver, /campaign_recipients/);
    assert.match(resolver, /JOIN campaigns/);
    assert.match(resolver, /APFLOW_DB/);
    assert.ok(!/\b(?:INSERT|UPDATE|DELETE)\b[\s\S]{0,80}\b(?:meta_ad_responses|campaign_recipients|email_recipients|tracking_events)\b/i.test(resolver), 'ap_flow binding is read-only');
    const store = readBe('src/modules/dm-leads/attribution-store.ts');
    assert.match(store, /hlp_dm_lead_attribution/);
    assert.match(store, /saveLeadAttribution/);
    assert.ok(!/INSERT[\s\S]{0,80}"?core_lead/i.test(store), 'no core_lead writes');
    const sql = readBe('migrations/0299_hlp_dm_lead_attribution.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS hlp_dm_lead_attribution/);
    assert.match(sql, /fos_capture_hlp_dm_lead_attribution_created/);
    assert.match(sql, /fos_capture_hlp_dm_lead_attribution_updated/);
    assert.match(sql, /fos_capture_hlp_dm_lead_attribution_deleted/);
    const wrangler = readFileSync(join(BACKEND_DIR, 'wrangler.toml'), 'utf8');
    assert.match(wrangler, /binding = "APFLOW_DB"/);
    assert.match(wrangler, /database_name = "apflow-db"/);
  });

  it('merges new Global Inbox messages only into stage new capture leads via locked core', () => {
    const merge = readBe('src/modules/ap-flow/merge.ts');
    assert.match(merge, /updateCaptureLead\(/);
    assert.match(merge, /facts\.stage !== 'new'/);
    assert.match(merge, /mergeCaptureRawText\(/);
    assert.match(merge, /blankCaptureContactPatch\(/);
    assert.match(merge, /listUnattendedApflowLeads\(/);
    assert.ok(!/INSERT\s+(OR\s+\w+\s+)?INTO\s+"?core_lead/i.test(merge), 'never writes core_lead directly');
    const svc = readBe('src/modules/ap-flow/service.ts');
    assert.match(svc, /mergeInboundMessageIntoCapture\(/);
    assert.match(svc, /findUnattendedApflowLeadByContact\(/);
    assert.match(svc, /resolveAndSaveApflowAttribution\(/);
    assert.match(svc, /if \(mergeMessage && !existing\)/);
    assert.match(svc, /if \(mergeMessage && existing\)/);
    assert.match(readBe('src/modules/ap-flow/merge-pure.ts'), /CAPTURE_RAW_MAX = 2000/);
    const route = readBe('src/worker/routes/ap-flow.ts');
    assert.match(route, /outcome\.ok && outcome\.merged/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.DigitalMarketing \}\)/);
  });

  it('exposes attribution routes, dashboard fields and Quick Capture UI without ap_flow links', () => {
    const dmRoute = readBe('src/worker/routes/digital-marketing.ts');
    assert.match(dmRoute, /'\/api\/digital-marketing\/leads\/:id\/attribution'/);
    assert.match(dmRoute, /requireDigitalMarketing\(c\)/);
    assert.match(dmRoute, /'\/api\/runner\/apflow-attribution-backfill'/);
    assert.match(dmRoute, /requireSecret\(c\)/);
    const leadRoute = readBe('src/worker/routes/leads-attribution.ts');
    assert.match(leadRoute, /'\/api\/leads\/capture\/:id\/attribution'/);
    assert.match(leadRoute, /canUseCaptureDesk\(me\)/);
    assert.match(readBe('src/worker.ts'), /registerLeadAttributionRoutes\(app\)/);
    const leads = readBe('src/worker/routes/leads.ts');
    assert.match(leads, /attribution: attributions\.get\(String\(r\.id\)\) \?\? null/);
    const dmSvc = readBe('src/modules/dm-leads/service.ts');
    assert.match(dmSvc, /attribution: attributions\.get\(String\(r\?\.id \?\? ''\)\) \?\? null/);
    assert.match(dmSvc, /deleteLeadAttribution\(db, id\)/);
    const chip = readFe('components/lead-attribution/AttributionChip.tsx');
    assert.match(chip, /Primary campaign/);
    assert.match(chip, /Earlier campaign matches/);
    assert.match(chip, /onLoadRef\.current\(\)/);
    assert.ok(!chip.includes('Check campaign'), 'campaign name auto-loads instead of a manual check label');
    assert.ok(!chip.includes('ap-flow.connect') && !/Open in ap_flow/i.test(chip), 'no external ap_flow links');
    assert.match(readFe('components/digital-marketing-dashboard/LeadDashboard.tsx'), /fetchDmLeadAttribution/);
    assert.match(readFe('components/lead-engine/LeadDetailModal.tsx'), /fetchCaptureLeadAttribution/);
    const dash = readFe('components/digital-marketing-dashboard/LeadDashboard.tsx');
    assert.match(dash, /AttributionChip/);
    assert.match(dash, /refreshDmLeadAttribution/);
    const modal = readFe('components/lead-engine/LeadDetailModal.tsx');
    assert.match(modal, /AttributionChip/);
    assert.match(modal, /refreshCaptureLeadAttribution/);
    assert.match(readFe('components/lead-engine/LeadRow.tsx'), /interactive=\{false\}/);
    assert.match(readFe('lead-attribution/api.ts'), /refreshCaptureLeadAttribution/);
    assert.ok(existsSync(join(REPO_ROOT, 'scripts', 'backfill-apflow-attribution.mjs')));
  });
});
