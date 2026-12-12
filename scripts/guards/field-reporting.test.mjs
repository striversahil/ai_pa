// field-reporting.test.mjs — guard for configured form intake: provider
// extraction, draft mapping, existing-customer matcher reuse, safe promotion
// and the Controller/Field-Visit/Customer surfaces.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const parse = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'parse.ts')));
const providers = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'providers.ts')));
const promote = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'promote.ts')));

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const sample = {
  eventId: 'evt_1', eventType: 'FORM_RESPONSE',
  data: {
    formId: 'rDODa2', formName: 'Daily Field Staff Visit Report',
    responseId: '2j0ep8L', submittedAt: '2026-12-04T10:15:00Z',
    fields: [
      { key: 'q_day', label: 'Visit date', type: 'INPUT_DATE', value: '2026-12-04' },
      { key: 'q_region', label: 'Region', type: 'DROPDOWN', value: '0798b232-8031-4b11-8728-a5918f9fd3dc',
        options: [{ id: '0798b232-8031-4b11-8728-a5918f9fd3dc', text: 'R2' }] },
      { key: 'q_city', label: 'City', type: 'INPUT_TEXT', value: 'Agra' },
      { key: 'q_mill', label: 'Mill name', type: 'INPUT_TEXT', value: 'B P Flour Mill Pvt Ltd' },
      { key: 'q_contact', label: 'Key contact', type: 'INPUT_TEXT', value: 'Veibhav Agarwal' },
      { key: 'q_phone', label: 'Phone', type: 'INPUT_PHONE_NUMBER', value: '+91 98765 43210' },
      { key: 'q_roller', label: 'Roller plants', type: 'INPUT_NUMBER', value: '7' },
      { key: 'q_atta', label: 'Atta chakkis', type: 'INPUT_NUMBER', value: '12' },
      { key: 'q_size', label: 'Chakki size', type: 'INPUT_TEXT', value: '30"' },
      { key: 'q_hours', label: 'Running hours', type: 'INPUT_NUMBER', value: '12' },
      { key: 'q_age', label: 'Mill age', type: 'INPUT_NUMBER', value: '13' },
      { key: 'q_brand', label: 'Machine brand', type: 'INPUT_TEXT', value: 'Buler' },
      { key: 'q_req', label: 'Requirement', type: 'DROPDOWN', value: 'No' },
      { key: 'q_notes', label: 'Remarks', type: 'TEXTAREA', value: 'Ashish Garg will place the order.' },
      { key: 'q_extra', label: 'Plant area', type: 'INPUT_TEXT', value: '2 acres' },
      { key: 'q_file', label: 'Photo', type: 'FILE_UPLOAD', value: 'https://files.example.com/private.jpg' },
    ],
  },
};

const mapping = [
  ['q_day', 'day', '', 'date', true],
  ['q_region', 'region', '', 'text', true],
  ['q_city', 'city', 'cityZoho', 'text', false],
  ['q_mill', 'millName', 'companyName', 'text', true],
  ['q_contact', 'keyContact', 'contactPerson', 'text', false],
  ['q_phone', 'phone', 'phones', 'phone', false],
  ['q_roller', 'rollerPlantNos', '', 'number', false],
  ['q_atta', 'attaChakkiNos', '', 'number', false],
  ['q_size', 'chakkiSize', '', 'text', false],
  ['q_hours', 'runningTime', '', 'number', false],
  ['q_age', 'millAgeYrs', '', 'number', false],
  ['q_brand', 'machineBrand', '', 'text', false],
  ['q_req', 'requirement', '', 'text', false],
  ['q_notes', 'remarks', 'notes', 'text', false],
].map(([sourceKey, draftField, customerTarget, transform, required]) => ({
  sourceKey, sourceLabel: sourceKey, sourceType: 'text', draftField, customerTarget, transform, required,
}));

describe('provider extraction', () => {
  it('reads the custom webhook envelope and resolves dropdown option ids', () => {
    const submission = providers.extractSubmission('custom', sample);
    assert.ok(submission);
    assert.equal(submission.formId, 'rDODa2');
    assert.equal(submission.formName, 'Daily Field Staff Visit Report');
    assert.equal(submission.externalSubmissionId, '2j0ep8L');
    assert.equal(submission.fields.find((f) => f.key === 'q_region').value, 'R2');
    assert.equal(submission.fields.find((f) => f.key === 'q_phone').value, '+91 98765 43210');
  });

  it('never exposes a private upload URL from the payload', () => {
    const submission = providers.extractSubmission('custom', sample);
    assert.equal(submission.fields.find((f) => f.key === 'q_file').value, '');
    assert.doesNotMatch(JSON.stringify(submission), /private\.jpg/);
  });

  it('keeps a generic provider adapter so a future form source needs no new draft', () => {
    assert.deepEqual(providers.listFormProviders().map((p) => p.key), ['custom']);
    const generic = providers.extractSubmission('custom', {
      data: { formId: 'f1', submissionId: 's1', fields: [{ key: 'a', label: 'A', value: 'x' }] },
    });
    assert.equal(generic.provider, 'custom');
    assert.equal(generic.fields[0].value, 'x');
  });
});

describe('draft mapping', () => {
  it('maps the field visit, normalises the region and keeps unmapped facts', () => {
    const submission = providers.extractSubmission('custom', sample);
    const result = parse.mapSubmission(submission, mapping);
    assert.equal(result.day, '2026-12-04');
    assert.equal(result.region, 'R2');
    assert.equal(result.mapped.millName, 'B P Flour Mill Pvt Ltd');
    assert.equal(result.mapped.rollerPlantNos, '7');
    assert.equal(result.mapped.day, '2026-12-04');
    assert.equal(result.extra.find((e) => e.key === 'q_extra').value, '2 acres');
    assert.equal(result.extra.some((e) => e.key === 'q_file'), false);
    assert.doesNotMatch(JSON.stringify(result), /private\.jpg/);
  });

  it('normalises dates and region labels from the field', () => {
    assert.equal(parse.normalizeDay('04/12/2026'), '2026-12-04');
    assert.equal(parse.normalizeDay('2026-12-04T10:00:00Z'), '2026-12-04');
    assert.equal(parse.normalizeFieldRegion('North'), 'R1');
    assert.equal(parse.normalizeFieldRegion('r2'), 'R2');
    assert.equal(parse.normalizeFieldRegion('West & South'), 'R4');
    assert.equal(parse.normalizeFieldRegion('somewhere'), '');
  });

  it('flags missing required facts and an ambiguous customer match', () => {
    const missing = parse.missingRequired({ day: '', region: 'R2', millName: 'Mill' });
    assert.deepEqual(missing, ['Missing day']);
    const reasons = parse.buildReviewReasons({
      mapped: { day: '2026-12-04', region: 'R2', millName: 'Mill' },
      region: 'R2', staffId: '', matchKind: 'ambiguous',
    });
    assert.ok(reasons.includes('No field staff for this region'));
    assert.ok(reasons.includes('Customer match is ambiguous'));
  });
});

function customer(overrides = {}) {
  return {
    id: 'c1', company: 'Existing Mill', customerTypes: ['flour_mill'], typeBase: 'flour_mill',
    phones: ['9999911111'], emails: [], notes: 'Prior note', factoryAddress: '', extra: {},
    ...overrides,
  };
}
function draft(targets = ['companyName', 'phones', 'notes']) {
  const map = [
    { sourceKey: 'm', draftField: 'millName', customerTarget: 'companyName', transform: 'text' },
    { sourceKey: 'p', draftField: 'phone', customerTarget: 'phones', transform: 'phone' },
    { sourceKey: 'n', draftField: 'remarks', customerTarget: 'notes', transform: 'text' },
    { sourceKey: 'x', draftField: '', customerTarget: 'extra.capacity', transform: 'text' },
  ].filter((row) => targets.includes(row.customerTarget));
  return {
    mapped: { millName: 'New Mill', phone: '8888822222, 9999911111', remarks: 'Wants a quote' },
    extra: [{ key: 'x', label: 'Capacity', value: '5 tph', type: 'text' }],
    mapping: map, day: '2026-12-04', submittedAt: '2026-12-04T10:00:00Z',
  };
}
const schemas = [{ typeKey: 'flour_mill', sections: [{ fields: [{ key: 'capacity', label: 'Capacity' }] }] }];

describe('safe promotion (preview and confirm share one builder)', () => {
  it('fills blanks, merges phones, appends notes and never silently overwrites', () => {
    const preview = promote.buildPromotionPreview(draft(), customer(), schemas, { createNew: false, isManager: false });
    const company = preview.changes.find((c) => c.target === 'companyName');
    assert.equal(company.blocked, true);
    assert.equal(company.selected, false);
    assert.match(company.reason, /select this row/i);
    const phones = preview.changes.find((c) => c.target === 'phones');
    assert.equal(phones.policy, 'merge');
    assert.deepEqual(phones.after, ['9999911111', '8888822222']);
    const notes = preview.changes.find((c) => c.target === 'notes');
    assert.equal(notes.policy, 'append');
    assert.match(notes.after, /\[Field report 2026-12-04\]/);
  });

  it('applies a differing value only when the operator selects that target', () => {
    const preview = promote.buildPromotionPreview(draft(), customer(), schemas, {
      createNew: false, isManager: false, selectedTargets: ['companyName'],
    });
    const company = preview.changes.find((c) => c.target === 'companyName');
    assert.equal(company.blocked, false);
    assert.equal(company.selected, true);
    const patch = promote.buildPromotionPatch(preview).patch;
    assert.equal(patch.companyName, 'New Mill');
  });

  it('blocks an additional field that is not on this customer type', () => {
    const preview = promote.buildPromotionPreview(
      draft(['extra.capacity']), customer({ customerTypes: ['conveyor_belt'], typeBase: 'conveyor_belt' }),
      schemas, { createNew: false, isManager: false },
    );
    assert.match(preview.errors.join(' '), /not on this customer/i);
  });

  it('blocks an extra field that the source client type does not author', () => {
    const preview = promote.buildPromotionPreview(draft(['companyName', 'extra.capacity']), null, [], {
      createNew: true, clientType: 'flour_mill', isManager: true,
    });
    assert.match(preview.errors.join(' '), /not authored for the source client type/i);
  });

  it('honours the operator selection when creating a new customer', () => {
    const preview = promote.buildPromotionPreview(draft(['companyName', 'phones', 'notes']), null, schemas, {
      createNew: true, clientType: 'flour_mill', isManager: true, selectedTargets: ['companyName'],
    });
    assert.equal(preview.changes.find((c) => c.target === 'phones').selected, false);
    assert.equal(preview.changes.find((c) => c.target === 'notes').selected, false);
    const patch = promote.buildPromotionPatch(preview).patch;
    assert.equal(patch.companyName, 'New Mill');
    assert.equal(patch.phones, undefined);
    assert.equal(patch.notes, undefined);
  });

  it('creates a new customer from the source client type without an existing id', () => {
    const preview = promote.buildPromotionPreview(draft(['companyName', 'extra.capacity']), null, schemas, {
      createNew: true, clientType: 'flour_mill', isManager: true,
    });
    assert.equal(preview.createNew, true);
    const company = preview.changes.find((c) => c.target === 'companyName');
    assert.equal(company.selected, true);
    const patch = promote.buildPromotionPatch(preview).patch;
    assert.equal(patch.companyName, 'New Mill');
    assert.deepEqual(patch.extra, { capacity: '5 tph' });
  });
});

describe('confirmed draft match integrity', () => {
  it('an explicit clear wins over the mapped payload echo', () => {
    const src = readBe('modules/field-reporting/drafts.ts');
    assert.match(src, /const matchProvided = input.customerId !== undefined/);
    assert.match(src, /const millChanged/);
    assert.match(src, /shouldRematch = !matchProvided && \(!!input\.rematch \|\| millChanged\)/);
    assert.match(src, /shouldRematch && \(!!input\.rematch \|\| draft\.match\.source !== "manual"\)/);
  });

  it('rechecks the current name and still allows a same-draft retry', () => {
    const src = readBe('modules/master-data/field-report-create.ts');
    assert.match(src, /if \(!name\) throw new MasterDataError/);
    assert.match(src, /if \(!text\(draft\.region\)\) throw new MasterDataError/);
    assert.match(src, /const fresh = await suggestMillMatch\(name\)/);
    assert.match(src, /const freshSelf = fresh.matchMasterId === selfId/);
    assert.match(src, /patch: CustomerPatch/);
    assert.match(src, /text\(patch\.companyName\)/);
    assert.match(src, /SELECT "id" FROM core_customer WHERE "id" = \? LIMIT 1/);
    assert.match(src, /await updateCustomer\(customer\.id, patch, actor, isManager, "field-report-create"\)/);
  });

  it('preview refuses a customer that is not the saved match', () => {
    const src = readBe('modules/field-reporting/promotions.ts');
    assert.match(src, /assertNewCustomerAllowed\(draft, draft\.clientType/);
    assert.match(src, /Choose the region before creating a customer/);
    assert.match(src, /Mill \/ company name is required to create a customer/);
    assert.match(src, /The requested customer is not the saved match/);
  });
});

describe('one ingestion path, before lead intake', () => {
  const processor = readBe('modules/ingestion/processor.ts');
  const webhook = readBe('worker/routes/webhooks.ts');
  const route = readBe('worker/routes/field-reporting.ts');

  it('checks the configured form before mapInbound and the lead halt', () => {
    const branch = processor.indexOf('if (formSubmission)');
    const mapped = processor.indexOf('const mapped = mapInbound');
    const halt = processor.indexOf("await intakePaused()", branch);
    assert.ok(branch > 0 && mapped > branch, 'field-report branch must precede lead mapping');
    assert.ok(halt > mapped, 'the halt must remain on the lead branch below the field-report branch');
    assert.match(processor, /sourceLookup\(ctx\.db, providerKey, accountKey/);
    assert.match(processor, /createDraftFromSubmission\(ctx\.db, lookup\.source/);
  });

  it('a paused source is acknowledged and replayable without a draft', () => {
    assert.match(processor, /skipped: 'source_paused'/);
    assert.match(processor, /return \{ ok: true, liveEvent: 'integrations', skipped: 'source_paused' \}/);
  });

  it('routes the live event to field-staff and masters, not enquiries', () => {
    assert.match(processor, /liveEvent: 'field-staff'/);
    assert.match(webhook, /outcome\.liveEvent \|\| manifest\.inbound\.liveEvent \|\| 'integrations'/);
    assert.match(route, /type: "master-data"/);
    assert.match(route, /type: "field-staff"/);
  });

  it('source options merge optional columns across recent deliveries', () => {
    const src = readBe('modules/field-reporting/sources.ts');
    assert.match(src, /const byForm = new Map/);
    assert.match(src, /form\.fields\.some\(\(known\) => known\.key === field\.key\)/);
    assert.match(src, /const mergeable = row\.customerTarget === "phones" \|\| row\.customerTarget === "emails"/);
  });

  it('source configuration, create and discard are manager-only', () => {
    assert.match(route, /app\.post\("\/api\/field-reporting\/sources",[\s\S]*?await requireManager\(c\)/);
    assert.match(route, /app\.put\("\/api\/field-reporting\/sources\/:id",[\s\S]*?await requireManager\(c\)/);
    assert.match(route, /app\.post\("\/api\/field-reporting\/drafts\/:id\/discard",[\s\S]*?await requireManager\(c\)/);
    assert.match(route, /canConfirm: canEditMaster\(me\)/);
    assert.match(route, /canCreate: isSalesHead\(me\)/);
  });
});

describe('sales surfaces', () => {
  it('the Field Visit tab and Sales Controller share the draft inbox', () => {
    assert.match(readFe('components/FieldStaffPanel.tsx'), /<DraftInbox title=\{`All /);
    assert.match(readFe('components/field-logger/StaffActivityCard.tsx'), /<DraftInbox title=\{`Reports — /);
    assert.match(readFe('components/SalesControllerPanel.tsx'), /<FieldReportingSection \/>/);
    assert.match(readFe('components/field-reporting/FieldReportingSection.tsx'), /<DraftInbox title="Incoming field reports"/);
  });

  it('the customer drawer carries the read-only provenance card', () => {
    assert.match(readFe('components/master-data/CustomerDrawer.tsx'), /<FieldReportsCard customerId=\{detail\.id\} \/>/);
    assert.match(readFe('components/field-reporting/FieldReportsCard.tsx'), /fetchCustomerReports/);
    assert.match(readFe('components/field-reporting/FieldReportsCard.tsx'), /draft\.extra\.filter/);
  });

  it('the wizard offers every standard target plus authored additional fields', () => {
    const wizard = readFe('components/field-reporting/SourceWizard.tsx');
    assert.match(wizard, /STANDARD_CUSTOMER_TARGETS\.map/);
    assert.match(wizard, /extraFields\.map/);
    assert.match(wizard, /DRAFT_FIELDS\.map/);
  });
});

describe('migration', () => {
  it('keeps source and submission identities unique', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations', '0208_field_reporting.sql'), 'utf8');
    assert.match(sql, /ux_FieldReportSource_form/);
    assert.match(sql, /\("provider", "instanceKey", "formId"\)/);
    assert.match(sql, /ux_FieldReportDraft_submission/);
    assert.match(sql, /\("provider", "instanceKey", "formId", "externalSubmissionId"\)/);
  });
});
