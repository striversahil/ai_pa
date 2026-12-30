// dm-leads.test.mjs — Guard: ap_flow → Digital Marketing → Sales Quick Capture.
//
// Locks the connected flow:
//   · ap_flow webhook signature + payload/decision parsing (pure);
//   · DM capture source lists mirror backend ↔ frontend;
//   · accepted ap_flow leads / DM captures create Sales Quick Capture leads
//     through the locked core's createCaptureLead() and are assigned to the
//     active Sales Head;
//   · the DM dashboard reads live capture rows with the shared Sales period
//     picker; recurring taskbar / Controller / roster backend is retired.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const readBe = (p) => readFileSync(join(BACKEND_DIR, p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const apPure = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'ap-flow', 'pure.ts')));
const dmSources = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'dm-leads', 'sources.ts')));
const feSources = await import(bundleToFile(join(FRONTEND_SRC, 'digital-marketing', 'sources.ts')));

describe('ap_flow webhook intake', () => {
  it('verifies the X-Apflow-Signature timestamp + "." + rawBody HMAC', async () => {
    const raw = JSON.stringify({ id: 'evt_1', type: 'lead.created', data: { lead: { id: 'lead_1' } } });
    const ts = '1766148900';
    const secret = 'whsec_test';
    const sig = 'sha256=' + createHmac('sha256', secret).update(ts + '.' + raw).digest('hex');
    assert.equal(await apPure.verifyApflowSignature(raw, { 'x-apflow-signature': sig, 'x-apflow-timestamp': ts }, secret), true);
    assert.equal(await apPure.verifyApflowSignature(raw, { 'x-apflow-signature': sig, 'x-apflow-timestamp': ts }, 'wrong'), false);
    assert.equal(await apPure.verifyApflowSignature(raw + ' ', { 'x-apflow-signature': sig, 'x-apflow-timestamp': ts }, secret), false);
    assert.equal(await apPure.verifyApflowSignature(raw, {}, secret), false);
  });

  it('parses a lead.created envelope with the Global Inbox source name', () => {
    const payload = {
      id: 'evt_9', type: 'lead.created',
      data: {
        lead: {
          id: 'lead_9', source_name: 'IndiaMART', channel: 'INDIAMART',
          title: 'Need 500 boxes', description: 'Quotation for corrugated boxes',
          contact_name: 'Meera', contact_company: 'Meera Foods', contact_phone: '+919876543210',
          contact_email: 'meera@example.com', created_at: '2026-12-19T10:00:00Z',
        },
      },
    };
    assert.equal(apPure.apflowExternalId(payload), 'lead_9');
    const parsed = apPure.parseApflowEvent(payload);
    assert.equal(parsed.eventType, 'lead.created');
    assert.equal(parsed.lead.sourceName, 'IndiaMART');
    assert.equal(parsed.lead.contactName, 'Meera');
    assert.equal(parsed.lead.company, 'Meera Foods');
    assert.ok(parsed.lead.rawText.includes('Need 500 boxes'));
    assert.ok(parsed.lead.rawText.includes('Meera Foods'));
    const input = apPure.buildCaptureInput(parsed.lead, 'emp-sales-head');
    assert.equal(input.sourceName, 'IndiaMART');
    assert.equal(input.assignedAgentId, 'emp-sales-head');
  });

  it('parses message.inbound and defers content-less WhatsApp lead.created events', () => {
    const msgPayload = {
      id: 'evt_msg_1', type: 'message.inbound', created_at: '2026-12-25T09:00:00Z',
      data: {
        conversation: {
          id: 'conv_1', lead_id: 'lead_1', phone: '+919876543210', name: 'Meera Foods',
          channel: 'WHATSAPP', contact_phone: '+919876543210', contact_company: 'Meera Foods',
          contact_email: 'meera@example.com', source_name: 'WhatsApp',
        },
        message: {
          id: 'msg_1', conversation_id: 'conv_1', direction: 'INBOUND', type: 'TEXT',
          body: 'Need 500 corrugated boxes, please share quotation', created_at: '2026-12-25T09:00:00Z',
        },
      },
    };
    assert.equal(apPure.apflowExternalId(msgPayload), 'msg_1');
    const msg = apPure.parseApflowInboundMessage(msgPayload);
    assert.equal(msg.leadId, 'lead_1');
    assert.equal(msg.conversationId, 'conv_1');
    assert.equal(msg.messageId, 'msg_1');
    assert.equal(msg.contactName, 'Meera Foods');
    assert.equal(msg.contactPhone, '+919876543210');
    assert.ok(msg.body.includes('500 corrugated boxes'));
    const asLead = apPure.inboundMessageAsLead(msg);
    assert.equal(asLead.id, 'lead_1');
    assert.equal(asLead.sourceName, 'WhatsApp');
    assert.equal(asLead.rawText, 'Need 500 corrugated boxes, please share quotation');
    assert.equal(apPure.parseApflowInboundMessage({ data: { message: { direction: 'OUTBOUND', body: 'x' } } }), null);

    const emptyWa = {
      id: 'lead_wa_1', eventId: 'evt_1', eventType: 'lead.created',
      title: 'shivam technocast', description: '', sourceName: 'WhatsApp', sourceRaw: 'WhatsApp',
      channel: 'WHATSAPP', contactName: 'shivam technocast', contactPhone: '+919510455387',
      contactEmail: '', company: '', occurredAt: '', rawText: 'shivam technocast',
    };
    assert.equal(apPure.shouldDeferApflowLead(emptyWa), true);
    assert.equal(apPure.shouldDeferApflowLead({ ...emptyWa, description: 'Need 500 boxes' }), false);
    assert.equal(apPure.shouldDeferApflowLead({ ...emptyWa, sourceName: 'IndiaMART', channel: 'INDIAMART' }), false);
    assert.equal(apPure.shouldDeferApflowLead({ ...emptyWa, title: 'Need 500 boxes quotation' }), false);
  });

  it('builds typed Decisions questions and parses the Decisions API answers', () => {
    assert.equal(apPure.APFLOW_DECISION_MODEL, 'typesafe/jev-1.16');
    const questions = apPure.buildDecisionQuestions();
    assert.equal(questions.is_lead.type, 'noul');
    assert.ok(questions.is_lead.criteria.true && questions.is_lead.criteria.false);
    assert.equal(questions.category.type, 'choice');
    const state = apPure.buildDecisionState({
      sourceName: 'IndiaMART', channel: 'INDIAMART', contactName: 'Meera', company: 'Meera Foods',
      contactPhone: '', contactEmail: '', rawText: 'Need 500 boxes, share quotation',
    });
    assert.ok(state.includes('IndiaMART') && state.includes('Meera Foods') && state.includes('Need 500 boxes'));
    assert.deepEqual(
      apPure.parseApflowDecision({ answers: { is_lead: { type: 'noul', noul: 0.98 }, category: { type: 'choice', choice: 'lead', confidence: 1 } } }),
      { isLead: true, confidence: 1, reason: 'lead' },
    );
    assert.equal(apPure.parseApflowDecision({ answers: { is_lead: { type: 'noul', noul: 0.01 }, category: { type: 'choice', choice: 'not_lead' } } }).isLead, false);
    assert.equal(apPure.parseApflowDecision({ answers: { is_lead: { type: 'noul', noul: 0.49 } } }).isLead, false);
    assert.throws(() => apPure.parseApflowDecision({ answers: { is_lead: { type: 'refusal' } } }));
    assert.throws(() => apPure.parseApflowDecision({ answers: {} }));
    assert.throws(() => apPure.parseApflowDecision(null));
  });

  it('uses the decisions endpoint via the gateway, locked core createCaptureLead and idempotent staging', () => {
    const svc = readBe('src/modules/ap-flow/service.ts');
    assert.match(svc, /from '\.\.\/core\/leads'/);
    assert.match(svc, /createCaptureLead\(/);
    assert.match(svc, /resolveSalesHeadId\(/);
    assert.match(svc, /findDmLeadByApflowId\(/);
    assert.match(svc, /reserveApflowLead\(/);
    assert.match(svc, /finalizeApflowLead\(/);
    assert.match(svc, /releaseApflowClaim\(/);
    const apStore = readBe('src/modules/dm-leads/store.ts');
    assert.match(apStore, /export async function reserveApflowLead/);
    assert.match(apStore, /export async function finalizeApflowLead/);
    assert.match(apStore, /export async function releaseApflowClaim/);
    assert.match(apStore, /apflow-claim:/);
    assert.match(svc, /APFLOW_DECISION_MODEL/);
    assert.match(svc, /gw\.decide\(/);
    assert.match(svc, /processApflowInboundMessage\(/);
    assert.match(svc, /shouldDeferApflowLead\(/);
    assert.match(svc, /awaiting message\.inbound/);
    assert.ok(!svc.includes('completeJson'), 'decision model is not a chat-completions model');
    const gwIo = readBe('src/shared/ai-gateway-parts/io.ts');
    assert.match(gwIo, /async decide\(req: DecisionRequest\)/);
    assert.match(readBe('src/shared/ai-gateway-parts/headers.ts'), /\/decisions/);
    assert.ok(!/INSERT\s+(OR\s+\w+\s+)?INTO\s+"?core_lead/i.test(svc), 'never writes core_lead directly');
    assert.match(svc, /getDigitalLeadSummary\(/);
    assert.match(svc, /digitalLead/);
    const route = readBe('src/worker/routes/ap-flow.ts');
    assert.match(route, /'\/api\/webhooks\/ap-flow'/);
    assert.match(route, /verifyApflowSignature\(/);
    assert.match(route, /insertIngested\(/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.Leads, digitalLead: outcome\.digitalLead \}\)/);
    assert.match(readBe('src/worker.ts'), /registerApFlowRoutes\(app\)/);
    assert.match(readBe('src/modules/ingestion/processor.ts'), /ap_flow/);
    const head = readBe('src/modules/dm-leads/sales-head.ts');
    assert.match(head, /isSalesHeadTitle/);
    assert.match(head, /HumanResourcesMember/);
  });
});

describe('DM lead capture sources + dashboard', () => {
  it('source lists mirror backend ↔ frontend', () => {
    assert.deepEqual([...feSources.MARKETING_SOURCES], [...dmSources.MARKETING_SOURCES]);
    assert.deepEqual([...feSources.B2B_SOURCES], [...dmSources.B2B_SOURCES]);
    assert.deepEqual([...feSources.DM_CAPTURE_SOURCES], [...dmSources.DM_CAPTURE_SOURCES]);
    for (const s of ['Email', 'WhatsApp', 'Meta', 'IndiaMART', 'TradeIndia', 'JustDial', 'Alibaba', 'ExportersIndia']) {
      assert.ok(dmSources.isDmCaptureSource(s), `missing source ${s}`);
    }
  });

  it('maps digital capture sources to valid stored enquiry sources', () => {
    for (const [raw, want] of [['WhatsApp', 'WhatsApp'], ['Meta Ads', 'Meta'], ['Gmail', 'Email'], ['IndiaMART', 'B2B'], ['Other B2B', 'B2B'], ['TL', 'TL'], ['something', 'Incoming']]) {
      assert.equal(dmSources.enquirySourceForCapture(raw), want);
      assert.equal(feSources.enquirySourceForCapture(raw), want);
    }
  });

  it('DM capture writes a Quick Capture lead through core and tags hlp_dm_lead', () => {
    const svc = readBe('src/modules/dm-leads/service.ts');
    assert.match(svc, /createCaptureLead\(/);
    assert.match(svc, /recordDmLeadOrigin\(/);
    assert.match(svc, /resolveSalesHeadId\(/);
    assert.match(svc, /resolvePeriod\(/);
    assert.match(svc, /withUnqualifiedStage\(/);
    assert.match(svc, /getDigitalLeadSummary\(/);
    assert.match(svc, /digitalLead/);
    const route = readBe('src/worker/routes/digital-marketing.ts');
    assert.match(route, /'\/api\/digital-marketing\/lead-capture'/);
    assert.match(route, /createDigitalLeadCapture\(/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.Leads, \.\.\.\(r\.digitalLead/);
    const sql = readBe('migrations/0277_hlp_dm_lead.sql');
    assert.match(sql, /CREATE TABLE IF NOT EXISTS hlp_dm_lead/);
    assert.match(sql, /apflowLeadId/);
    const store = readBe('src/modules/dm-leads/store.ts');
    assert.match(store, /export interface DigitalLeadSummary/);
    assert.match(store, /getDigitalLeadSummary/);
  });

  it('digital lead live event drives the persistent bottom-right Sales toast', () => {
    const alert = readFe('components/lead-engine/DigitalLeadAlert.tsx');
    assert.match(alert, /useLiveEvent/);
    assert.match(alert, /e\.digitalLead/);
    assert.match(alert, /LiveToast/);
    assert.match(alert, /onDismiss/);
    assert.ok(!alert.includes('setTimeout'), 'digital lead alert stays until clicked/dismissed');
    const sales = readFe('components/SalesWorkspace.tsx');
    assert.match(sales, /DigitalLeadAlert/);
    assert.match(sales, /setLeadCaptureSignal\(\(n\) => n \+ 1\)/);
    assert.match(sales, /openCaptureSignal=\{leadCaptureSignal\}/);
    const toast = readFe('components/enquiry-tracker/LiveToast.tsx');
    assert.match(toast, /"digital"/);
    assert.match(toast, /New digital lead/);
    assert.match(toast, /Open Quick Capture/);
  });

  it('DM dashboard uses the shared Sales period picker and shows live stages', () => {
    const dash = readFe('components/DigitalMarketingDashboard.tsx');
    assert.match(dash, /PeriodRangePicker/);
    assert.match(dash, /workspaceDataUrl\("digital-marketing"\)/);
    assert.match(dash, /Lead Capture/);
    assert.ok(!dash.includes('label: "Controller"') && !dash.includes('key: "controller"'), 'Controller tab is retired');
    assert.ok(!dash.includes('key: "tasks"') && !dash.includes('label: "Tasks"'), 'Tasks tab is retired');
    const lead = readFe('components/digital-marketing-dashboard/LeadDashboard.tsx');
    assert.match(lead, /Enquiry:/);
    assert.match(lead, /Reason:/);
    assert.match(lead, /Unattended/);
    assert.match(readFe('components/telecalling/BoardHeader.tsx'), /PeriodRangePicker/);
  });

  it('DM dashboard can delete an unattended lead through the panel', () => {
    const svc = readBe('src/modules/dm-leads/service.ts');
    assert.match(svc, /export async function deleteDigitalLead/);
    assert.match(svc, /unqualifyCaptureLead\(/);
    assert.match(svc, /DM_DELETE_REMARK/);
    assert.match(svc, /deleteDmLeadOrigin\(/);
    const store = readBe('src/modules/dm-leads/store.ts');
    assert.match(store, /export async function getDmLeadOrigin/);
    assert.match(store, /export async function deleteDmLeadOrigin/);
    const route = readBe('src/worker/routes/digital-marketing.ts');
    assert.match(route, /app\.delete\('\/api\/digital-marketing\/leads\/:id'/);
    assert.match(route, /requireDigitalMarketing\(c\)/);
    assert.match(route, /deleteDigitalLead\(c\.env\.DB/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.Leads \}\)/);
    assert.match(route, /notifyLive\(c, \{ type: LiveEvent\.DigitalMarketing \}\)/);
    const api = readFe('digital-marketing/api.ts');
    assert.match(api, /deleteDigitalLead/);
    assert.match(api, /api\.del<\{ ok: true \}>\(`\/digital-marketing\/leads\//);
    const lead = readFe('components/digital-marketing-dashboard/LeadDashboard.tsx');
    assert.match(lead, /deleteDigitalLead/);
    assert.match(lead, /lead\.stage === "new"/);
    assert.match(lead, /Confirm delete/);
    assert.match(readFe('components/DigitalMarketingDashboard.tsx'), /onChanged=\{\(\) => dash\.refresh\(\)\}/);
  });

  it('Sales Quick Capture no longer offers Marketing; Enquiry conversion maps digital sources', () => {
    const modal = readFe('components/lead-engine/NewLeadModal.tsx');
    assert.match(modal, /allowMarketing=\{false\}/);
    const picker = readFe('components/enquiry-modal/source-picker.tsx');
    assert.match(picker, /allowMarketing\?\: boolean/);
    const enquiry = readFe('components/EnquiryModal.tsx');
    assert.match(enquiry, /enquirySourceForCapture\(/);
  });

  it('retires DM taskbar/Controller backend and UI', () => {
    assert.equal(existsSync(join(BACKEND_DIR, 'src', 'automations', 'digital-marketing', 'service.ts')), false);
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'DigitalMarketingCharts.tsx')), false);
    assert.equal(existsSync(join(FRONTEND_SRC, 'components', 'digital-marketing-dashboard', 'Controller.tsx')), false);
    const route = readBe('src/worker/routes/digital-marketing.ts');
    for (const retired of ["'/api/digital-marketing/roster", "'/api/digital-marketing/templates", "'/api/digital-marketing/export", "'/api/digital-marketing/logs"]) {
      assert.ok(!route.includes(retired), `retired route still present: ${retired}`);
    }
    const idx = readBe('src/automations/digital-marketing/index.ts');
    assert.ok(!idx.includes('runDailyRollover'));
    const registry = readBe('src/modules/automation/registry-worker.ts');
    assert.match(registry, /'digital-marketing':[\s\S]{0,400}trigger: \{ type: 'manual' \}/);
  });
});
