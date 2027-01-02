// field-logger-enhancements.test.mjs — guard for the Field Staff Logger +
// CRM review enhancements: requirement/follow-up rule, contacts/email,
// attachments, change snapshots, CSV classification/region scope and the wide
// review UI. Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BACKEND_DIR, FRONTEND_SRC, REPO_ROOT, bundleToFile } from './_bundle.mjs';
import { planCapture, schemaQuery, triggerQuery } from '../../founder-os_backend/scripts/event-capture.mjs';

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');
const readWeb = (p) => readFileSync(join(REPO_ROOT, 'web/field-logger/frontend', p), 'utf8');
const readMig = (p) => readFileSync(join(BACKEND_DIR, 'migrations', p), 'utf8');

const requirement = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'requirement.ts')));
const contacts = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'contacts.ts')));
const promote = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'promote.ts')));
const exporter = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'export.ts')));

function fixtureDb() {
  const sql = new DatabaseSync(':memory:');
  sql.exec(`CREATE TABLE "FieldReportDraft" (
    "id" TEXT PRIMARY KEY, "sourceId" TEXT, "sourceLabel" TEXT, "provider" TEXT, "instanceKey" TEXT,
    "formId" TEXT, "formName" TEXT, "clientType" TEXT, "externalSubmissionId" TEXT, "submittedAt" TEXT,
    "receivedAt" TEXT, "day" TEXT, "rawJson" TEXT, "mappedJson" TEXT, "extraJson" TEXT, "mappingJson" TEXT,
    "mappingVersion" INTEGER, "regionRaw" TEXT, "region" TEXT, "staffId" TEXT, "staffName" TEXT,
    "matchMasterId" TEXT, "matchMasterName" TEXT, "matchKind" TEXT, "matchSource" TEXT,
    "matchCandidatesJson" TEXT, "status" TEXT, "reviewReasonsJson" TEXT, "customerAction" TEXT,
    "confirmedCustomerId" TEXT, "appliedPatchJson" TEXT, "discardReason" TEXT, "confirmedBy" TEXT,
    "confirmedByName" TEXT, "confirmedAt" TEXT, "updatedBy" TEXT, "updatedByName" TEXT,
    "createdAt" TEXT, "updatedAt" TEXT, "contactsJson" TEXT DEFAULT '[]', "changeSummaryJson" TEXT DEFAULT '[]'
  );
  CREATE TABLE core_log (
    id TEXT PRIMARY KEY, domain TEXT, eventType TEXT, entityType TEXT, entityId TEXT,
    action TEXT, actorType TEXT, source TEXT, day TEXT, createdAt TEXT, changesJson TEXT
  );`);
  const all = (q, args = []) => sql.prepare(q).all(...args);
  const db = {
    prepare(q) {
      const args = [];
      const stmt = {
        bind(...v) { args.push(...v); return stmt; },
        async all() { return { results: all(q, args) }; },
        async first() { return sql.prepare(q).get(...args) ?? null; },
        async run() { return sql.prepare(q).run(...args); },
      };
      return stmt;
    },
  };
  return { sql, db };
}

function insertDraft(sql, row) {
  const base = {
    sourceId: 'field-logger:m1', sourceLabel: 'Field Logger', provider: 'field-logger', instanceKey: 'm1',
    formId: 'visit', formName: 'Field visit', clientType: 'Flour Mill', externalSubmissionId: `v-${row.id}`,
    submittedAt: '2026-12-01T10:00:00Z', receivedAt: '2026-12-01T10:00:00Z', day: '2026-12-01',
    rawJson: '{}', mappedJson: JSON.stringify({ millName: 'Mill, "One"', remarks: 'line1\nline2' }),
    extraJson: '[]', mappingJson: '[]', mappingVersion: 1, regionRaw: 'R1', region: 'R1',
    staffId: 'm1', staffName: 'Field One', matchMasterId: '', matchMasterName: '', matchKind: 'none',
    matchSource: 'none', matchCandidatesJson: '[]', status: 'pending', reviewReasonsJson: '[]',
    customerAction: '', confirmedCustomerId: '', appliedPatchJson: '{}', discardReason: '',
    confirmedBy: '', confirmedByName: '', confirmedAt: '', updatedBy: '', updatedByName: '',
    createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z',
    contactsJson: '[]', changeSummaryJson: '[]', ...row,
  };
  const keys = Object.keys(base);
  sql.prepare(`INSERT INTO "FieldReportDraft" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`)
    .run(...keys.map((k) => base[k]));
}

describe('migration 0302 + capture', () => {
  it('adds contacts/changeSummary to drafts, creates attachments, and capture triggers match', () => {
    const mig = readMig('0302_field_logger_enhancements.sql');
    assert.match(mig, /ALTER TABLE "FieldReportDraft" ADD COLUMN contactsJson/);
    assert.match(mig, /ALTER TABLE "FieldReportDraft" ADD COLUMN changeSummaryJson/);
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "FieldVisitAttachment"/);
    assert.match(mig, /ux_FieldVisitAttachment_r2Key[\s\S]*\("r2Key"\)|"r2Key" TEXT NOT NULL UNIQUE/i);
    assert.match(mig, /fos_capture_FieldVisitAttachment_created/);
    assert.match(mig, /fos_capture_FieldReportDraft_updated[\s\S]*contactsJson/);
    const prisma = readFileSync(join(BACKEND_DIR, 'prisma/schema.prisma'), 'utf8');
    assert.match(prisma, /model FieldVisitAttachment \{/);
    assert.match(readBe('shared/d1-prisma.ts'), /get fieldVisitAttachment\(\)/);

    const mig208 = readMig('0208_field_reporting.sql');
    const start = mig208.indexOf('CREATE TABLE IF NOT EXISTS "FieldReportDraft"');
    const end = mig208.indexOf('CREATE UNIQUE INDEX IF NOT EXISTS "ux_FieldReportDraft_submission"');
    const mig285 = readMig('0285_crm_event_capture.sql');
    const oldDraftTriggers = [...mig285.matchAll(/CREATE TRIGGER IF NOT EXISTS "fos_capture_FieldReportDraft_(?:created|updated|deleted)"[\s\S]*?END;/g)].map((m) => m[0]);
    const sql = new DatabaseSync(':memory:');
    sql.exec(`CREATE TABLE core_log(id TEXT PRIMARY KEY, domain TEXT, eventType TEXT, entityType TEXT, entityId TEXT, action TEXT, actorType TEXT, source TEXT, day TEXT, createdAt TEXT, changesJson TEXT);`);
    sql.exec(mig208.slice(start, end));
    oldDraftTriggers.forEach((trigger) => sql.exec(trigger));
    sql.exec(mig);
    const rows = (q) => sql.prepare(q).all();
    assert.equal(planCapture(rows(schemaQuery), rows(triggerQuery)).changes.length, 0, 'capture triggers drift');
    sql.prepare(`INSERT INTO "FieldVisitAttachment" (id,draftId,sessionId,memberId,visitId,name,mime,bytes,r2Key,kind,createdAt) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run('a1', 'd1', 's1', 'm1', 'v1', 'card.png', 'image/png', 10, 'visit-files/x.png', 'card', '2026-12-01T10:00:00Z');
    const logged = rows(`SELECT entityType, eventType FROM core_log`);
    assert.deepEqual(logged.map((row) => [row.entityType, row.eventType]), [['FieldVisitAttachment', 'database.created']]);
  });
});

describe('requirement + follow-up validator', () => {
  it('requires requirement text when active and follow-up date otherwise', () => {
    assert.equal(requirement.validateRequirementFollowUp({ requirement: '2 roller mills' }).ok, true);
    assert.equal(requirement.validateRequirementFollowUp({ requirement: '', nextFollowUpAt: '' }).ok, false);
    assert.equal(requirement.validateRequirementFollowUp({ requirement: '', nextFollowUpAt: 'bad' }).ok, false);
    const ok = requirement.validateRequirementFollowUp({ requirement: '', nextFollowUpAt: '2026-12-09' });
    assert.equal(ok.ok, true);
    assert.equal(ok.nextFollowUpAt, '2026-12-09');
  });

  it('phone mirrors the validator and the server enforces it on intake and review', () => {
    assert.match(readWeb('src/lib/validation.ts'), /Next follow-up date is required when there is no active requirement/);
    assert.match(readBe('modules/field-logger/visits.ts'), /validateRequirementFollowUp/);
    assert.match(readBe('modules/field-reporting/drafts.ts'), /validateRequirementFollowUp/);
    assert.match(readWeb('src/components/field/VisitForm.tsx'), /active requirement/);
    assert.match(readWeb('src/components/field/VisitForm.tsx'), /Next follow-up date/);
  });
});

describe('contacts + email carry through review/merge', () => {
  it('normalizes primary first and requires designation on explicit contacts', () => {
    const list = contacts.normalizeReportContacts([
      { name: 'Ramesh', designation: 'Owner', phone: '98111 11111', email: 'ram@example.com', primary: true },
      { name: 'Sita', designation: 'Manager', phones: ['98222 22222'], emails: ['sita@example.com'] },
    ]);
    assert.equal(list.length, 2);
    assert.equal(list[0].primary, true);
    assert.deepEqual(list[0].phones, ['9811111111']);
    assert.deepEqual(list[1].emails, ['sita@example.com']);
    assert.match(readBe('modules/field-logger/visits.ts'), /Designation is required for every contact/);
    assert.match(readBe('modules/master-data/types.ts'), /emails: string\[\]/);
    assert.match(readFe('components/master-data/customer-drawer/ContactSections.tsx'), /E-mails/);
  });

  it('previews additional-contact append/fill and primary email with new/update classification', () => {
    const draft = {
      mapped: { millName: 'Mill', keyContact: 'Ramesh', designation: 'Owner', phone: '9811111111', email: 'ram@example.com', requirement: '2 roller mills', nextFollowUpAt: '', remarks: 'note' },
      extra: [], contacts: [
        { name: 'Ramesh', designation: 'Owner', phones: ['9811111111'], emails: ['ram@example.com'], primary: true },
        { name: 'Sita', designation: 'Manager', phones: ['9822222222'], emails: ['sita@example.com'], primary: false },
        { name: 'New Guy', designation: 'Accountant', phones: ['9833333333'], emails: [], primary: false },
      ],
      mapping: [
        { sourceKey: 'millName', draftField: 'millName', customerTarget: 'companyName', transform: 'text' },
        { sourceKey: 'keyContact', draftField: 'keyContact', customerTarget: 'contactPerson', transform: 'text' },
        { sourceKey: 'designation', draftField: 'designation', customerTarget: 'designation', transform: 'text' },
        { sourceKey: 'phone', draftField: 'phone', customerTarget: 'phones', transform: 'phone' },
        { sourceKey: 'email', draftField: 'email', customerTarget: 'emails', transform: 'email' },
        { sourceKey: 'remarks', draftField: 'remarks', customerTarget: 'notes', transform: 'text' },
      ],
      day: '2026-12-01', submittedAt: '2026-12-01T10:00:00Z',
    };
    const customer = {
      id: 'c1', company: 'Mill', customerTypes: ['flour_mill'], typeBase: 'flour_mill',
      contact: '', designation: '', phones: ['9811111111'], emails: [], notes: '',
      secondaryContacts: [{ name: 'Sita', designation: '', phones: ['9822222222'], emails: [] }],
      factoryAddress: '', extra: {},
    };
    const schemas = [{ typeKey: 'flour_mill', sections: [{ fields: [] }] }];
    const preview = promote.buildPromotionPreview(draft, customer, schemas, { createNew: false, isManager: true });
    const email = preview.changes.find((c) => c.target === 'emails');
    assert.equal(email.kind, 'new');
    assert.deepEqual(email.after, ['ram@example.com']);
    assert.equal(preview.changes.find((c) => c.target === 'contactPerson').blocked, false);
    const extraContacts = preview.changes.find((c) => c.target === 'secondaryContacts');
    assert.ok(extraContacts, 'additional contacts change missing');
    assert.equal(extraContacts.kind, 'update');
    assert.equal(extraContacts.after.length, 2);
    assert.equal(extraContacts.after[0].designation, 'Manager', 'missing designation filled');
    assert.equal(extraContacts.after[1].name, 'New Guy');
    const patch = promote.buildPromotionPatch(preview).patch;
    assert.equal(patch.emails[0], 'ram@example.com');
    assert.equal(patch.secondaryContacts.length, 2);
    // conflicting designation blocks until selected
    const conflictCustomer = { ...customer, secondaryContacts: [{ name: 'Sita', designation: 'Director', phones: ['9822222222'], emails: [] }] };
    const blocked = promote.buildPromotionPreview(draft, conflictCustomer, schemas, { createNew: false, isManager: true });
    const conflictChange = blocked.changes.find((c) => c.target === 'secondaryContacts');
    assert.equal(conflictChange.blocked, true);
    const explicit = promote.buildPromotionPreview(draft, conflictCustomer, schemas, {
      createNew: false, isManager: true, selectedTargets: ['secondaryContacts'],
    });
    assert.equal(explicit.changes.find((c) => c.target === 'secondaryContacts').blocked, false);
  });

  it('new-customer creation carries additional contacts', () => {
    const createSrc = readBe('modules/master-data/field-report-create.ts');
    assert.match(createSrc, /secondaryContacts = Array\.isArray\(patch\.secondaryContacts\)/);
    assert.match(createSrc, /phones, emails, secondaryContacts,/);
  });
});

describe('CRM review merge snapshot + attachments', () => {
  it('confirm persists changeSummaryJson and marks new vs update', () => {
    assert.match(readBe('modules/field-reporting/store.ts'), /"changeSummaryJson"=\?/);
    assert.match(readBe('modules/field-reporting/promotions.ts'), /summary = preview\.changes/);
    assert.match(readBe('modules/field-reporting/promotions.ts'), /kind: change\.kind, remark: change\.remark/);
    assert.match(readBe('modules/field-reporting/promote.ts'), /kind: "new" \| "update"/);
  });

  it('visit attachments reuse FIELD_RECEIPTS under visit-files with auth/scope routes', () => {
    const attachments = readBe('modules/field-reporting/attachments.ts');
    assert.match(attachments, /visit-files\//);
    assert.match(attachments, /MAX_BYTES = 20 \* 1024 \* 1024/);
    assert.match(attachments, /MAX_PER_VISIT = 10/);
    assert.match(attachments, /canAccessFieldRegion\(scope, draft\.region\)/);
    const routes = readBe('worker/routes/field-logger-visits.ts') + readBe('worker/routes/field-reporting-extras.ts');
    for (const path of [
      '/api/field-logger/visits/:visitId/attachments',
      '/api/field-reporting/drafts/:id/attachments',
    ]) assert.ok(routes.includes(path), `${path} missing`);
    assert.match(readBe('modules/field-logger/bootstrap.ts'), /attachments/);
    assert.match(readFe('components/field-reporting/DraftReviewSections.tsx'), /Visit attachments/);
    assert.match(readFe('components/field-reporting/DraftReviewSections.tsx'), /<img/);
  });
});

describe('phone post-checkout editing + offline attachments', () => {
  it('allows checkout without visit and POST/PATCH intake for active/completed sessions', () => {
    const sessions = readBe('modules/field-logger/sessions.ts');
    assert.doesNotMatch(sessions, /File the visit before checking out/);
    assert.match(sessions, /status IN \('active','completed'\)/);
    assert.match(sessions, /export function checkoutVisitFields/);
    const visits = readBe('modules/field-logger/visits.ts');
    assert.match(visits, /export async function updateVisit/);
    assert.match(visits, /already \$\{draft\.status\} and cannot be edited/);
    assert.match(visits, /checkoutVisitFields\(session\)/);
    const routes = readBe('worker/routes/field-logger-visits.ts');
    assert.match(routes, /app\.patch\("\/api\/field-logger\/visits\/:visitId"/);
    assert.match(routes, /LiveEvent\.FieldStaff/);
    assert.match(routes, /\/api\/field-logger\/visit-sessions\/:id\/visit/);
  });

  it('phone stores visit forms/attachments offline, queues updates and hides edit once confirmed', () => {
    const offline = readWeb('src/lib/offline.ts');
    assert.match(offline, /DB_VERSION = 2/);
    assert.match(offline, /objectStore\("blobs"/);
    assert.match(offline, /saveBlob/);
    assert.match(offline, /readBlob/);
    assert.match(offline, /visitForms/);
    assert.match(offline, /LocalAttachment/);
    const store = readWeb('src/hooks/useFieldStore.ts');
    assert.match(store, /visit-update/);
    assert.match(store, /uploadVisitAttachment/);
    assert.match(store, /deleteVisitAttachment/);
    assert.match(store, /editSession/);
    assert.match(store, /addAttachment/);
    const card = readWeb('src/components/field/VisitSessionCard.tsx');
    assert.match(card, /Check out of/);
    const history = readWeb('src/components/field/VisitHistoryCard.tsx');
    assert.match(history, /Pending visits/);
    assert.match(history, /Complete visit/);
    assert.match(readWeb('src/components/field/VisitTab.tsx'), /filter\(\(s\) => s\.status === "completed" && !s\.visitId\)/);
    assert.match(readWeb('src/components/field/VisitForm.tsx'), /Photos, visiting cards/);
  });
});

describe('CSV export classification, counts, escaping and regional scope', () => {
  it('exports new data vs updates with remarks, counts, fallback and escaping', async () => {
    const { sql, db } = fixtureDb();
    insertDraft(sql, {
      id: 'd1', status: 'confirmed', customerAction: 'update', confirmedCustomerId: 'c1',
      confirmedByName: 'Head One', confirmedAt: '2026-12-02T10:00:00Z',
      changeSummaryJson: JSON.stringify([
        { target: 'phones', label: 'Phone numbers', before: ['98111'], after: ['98111', '98222'], policy: 'merge', kind: 'update', remark: 'Added 98222 to phone numbers' },
        { target: 'emails', label: 'E-mail addresses', before: [], after: ['a@b.com'], policy: 'merge', kind: 'new', remark: 'Added a@b.com to e-mail addresses' },
        { target: 'notes', label: 'Notes', before: '', after: 'line1\nline2', policy: 'append', kind: 'new', remark: 'Added notes' },
      ]),
    });
    insertDraft(sql, {
      id: 'd2', status: 'confirmed', customerAction: 'update', confirmedCustomerId: 'c2',
      appliedPatchJson: JSON.stringify({ phones: ['99999'], companyName: 'Older Mill' }),
    });
    insertDraft(sql, { id: 'd3', status: 'pending', region: 'R2' });
    const allScope = { allRegions: true, regions: [], canView: true };
    const out = await exporter.buildFieldReportCsv(db, allScope, { status: 'all' });
    const lines = out.csv.trim().split('\r\n');
    assert.equal(out.count, 3);
    assert.match(lines[0], /"Change type"/);
    assert.match(lines[0], /"New additions","Updates"/);
    assert.ok(lines.some((l) => l.includes('"Update to existing data"') && l.includes('"Added 98222 to phone numbers"')));
    assert.ok(lines.some((l) => l.includes('"New data"') && l.includes('"a@b.com"')));
    assert.ok(lines.some((l) => l.includes('"Mill, ""One"""')), 'CSV quoting failed');
    assert.ok(lines.some((l) => l.includes('line1\nline2')), 'newlines must stay quoted');
    // historical fallback + pending row zero counts
    assert.ok(lines.some((l) => l.includes('"d1"') && l.includes(',"2","1","Head One"')), 'per-report counts wrong');
    assert.ok(lines.some((l) => l.includes('"d2"') && l.includes('Applied from historical confirmation')));
    assert.ok(lines.some((l) => l.includes('"d3"') && l.includes('"Awaiting review"') && l.includes(',"0","0",')));
    // restricted scope: R1 drafts only, R2 throws; region filter respected
    const r1Scope = { allRegions: false, regions: ['R1'], canView: true };
    const restricted = await exporter.buildFieldReportCsv(db, r1Scope, { status: 'all' });
    assert.ok(!restricted.csv.includes('"d3"'));
    assert.equal(restricted.count, 2);
    await assert.rejects(() => exporter.buildFieldReportCsv(db, r1Scope, { region: 'R2', status: 'all' }), /outside your regions/);
    const noRegion = { allRegions: false, regions: [], canView: false };
    await assert.rejects(() => exporter.buildFieldReportCsv(db, noRegion, {}), /No field-report region/);
    const route = readBe('worker/routes/field-reporting-extras.ts');
    assert.match(route, /fieldReportScope\(me\)/);
    assert.match(route, /\/api\/field-reporting\/export\.csv/);
    assert.match(readBe('worker/routes/field-reporting.ts'), /requireDraftInScope\(draft, scope\)/);
    assert.match(readBe('modules/field-reporting/scope.ts'), /resolveSelfTelecallerId/);
  });

  it('shows Export CSV in All Field Reports and wires the selected region', () => {
    const panel = readFe('components/FieldStaffPanel.tsx');
    assert.match(panel, /<DraftInbox title=\{`All \$\{current\} field reports`\} region=\{current\} \/>/);
    const inbox = readFe('components/field-reporting/DraftInbox.tsx');
    assert.match(inbox, /Export CSV/);
    assert.match(inbox, /downloadFieldReportCsv/);
    assert.match(inbox, /region: region \|\| undefined/);
  });
});

describe('wide, readable CRM review workspace', () => {
  it('uses a large drawer, side-by-side compare panel, attachments and sticky merge counts', () => {
    const dialog = readFe('components/field-reporting/DraftDialog.tsx');
    assert.match(dialog, /width="max-w-6xl"/);
    assert.match(dialog, /lg:grid-cols-\[minmax\(0,1fr\)_400px\]/);
    assert.match(dialog, /useLiveQuery/);
    assert.match(dialog, /events: \["field-staff", "master-data"\]/);
    const merge = readFe('components/field-reporting/DraftMergePanel.tsx');
    assert.match(merge, /lg:sticky/);
    assert.match(merge, /New data/);
    assert.match(merge, /Update to existing/);
    assert.match(merge, /Existing/);
    assert.match(merge, /Submitted/);
    assert.match(merge, /newCount/);
    assert.match(merge, /updateCount/);
    assert.match(merge, /Confirm update/);
    const sections = readFe('components/field-reporting/DraftReviewSections.tsx');
    assert.match(sections, /Additional contact/);
    assert.match(sections, /Requirement, follow-up/);
    assert.match(sections, /Read-only · immutable/);
  });
});
