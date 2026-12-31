// field-reporting.test.mjs — guard for phone-native field intake: identity
// mapping, existing-customer matcher reuse, safe promotion and the
// Controller/Field-Staff/Customer surfaces.
//
// External form sources were removed (founder decision 2026-12-12 — the
// Field Logger phone is the only intake): no source can be configured, so
// this guard also pins that the sources path stays gone.
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const parse = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'parse.ts')));
const promote = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'promote.ts')));

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('phone intake builds safe submissions', () => {
  const visits = readBe('modules/field-logger/visits.ts');

  it('maps phone keys with session-detected region/city', () => {
    assert.ok(visits.includes('buildVisitMapping'), 'no identity mapping for phone keys');
    assert.ok(visits.includes('session.region') && visits.includes('session.city'), 'region/city must come from the detected check-in session');
    assert.ok(!visits.includes('body?.region') && !visits.includes('input?.region'), 'the phone can smuggle a region');
    assert.ok(visits.includes('getAllowedTypeBases'), 'client type is not validated');
  });

  it('maps a phone-shaped submission through the shared mapping', () => {
    const submission = {
      provider: 'field-logger', formId: 'visit', formName: 'Field visit',
      externalSubmissionId: 'v1', submittedAt: '2026-12-04T10:00:00Z',
      fields: [
        { key: 'millName', label: 'Mill name', type: 'text', value: 'B P Flour Mill Pvt Ltd' },
        { key: 'region', label: 'Region', type: 'text', value: 'R2' },
        { key: 'day', label: 'Visit date', type: 'date', value: '2026-12-04' },
        { key: 'phone', label: 'Phone', type: 'phone', value: '+91 98765 43210' },
        { key: 'rollerPlantNos', label: 'Roller plants', type: 'number', value: '7' },
        { key: 'extra_note', label: 'Site note', type: 'text', value: 'Wants a quote' },
      ],
    };
    const mapping = [
      ['millName', 'millName', 'companyName', 'text', true],
      ['region', 'region', '', 'text', true],
      ['day', 'day', '', 'date', true],
      ['phone', 'phone', 'phones', 'phone', false],
      ['rollerPlantNos', 'rollerPlantNos', '', 'number', false],
    ].map(([sourceKey, draftField, customerTarget, transform, required]) => ({
      sourceKey, sourceLabel: sourceKey, sourceType: 'text', draftField, customerTarget, transform, required,
    }));
    const result = parse.mapSubmission(submission, mapping);
    assert.equal(result.mapped.millName, 'B P Flour Mill Pvt Ltd');
    assert.equal(result.region, 'R2');
    assert.equal(result.mapped.rollerPlantNos, '7');
    assert.ok(result.extra.some((e) => e.key === 'extra_note' && e.value === 'Wants a quote'));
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

describe('no form-source path (external intake removed)', () => {
  const processor = readBe('modules/ingestion/processor.ts');
  const route = readBe('worker/routes/field-reporting.ts');

  it('ingestion reaches Global Inbox processing with no draft branch', () => {
    assert.ok(!processor.includes('../field-reporting/sources'), 'processor still reaches the sources module');
    assert.ok(!processor.includes('../field-reporting/providers'), 'processor still reaches the form providers');
    assert.ok(!processor.includes('sourceLookup'), 'a form source can still be looked up');
    assert.ok(!processor.includes('extractSubmission'), 'a form submission can still be extracted');
    assert.ok(!processor.includes('lookup.source'), 'a looked-up source can still become a draft');
    assert.ok(!processor.includes("skipped: 'source_paused'"), 'paused-source ack is dead code');
    assert.match(processor, /processApflowIngestRow/);
    assert.doesNotMatch(processor, /mapInbound/);
  });

  it('no source can be configured, listed or paused', () => {
    assert.ok(!route.includes('/api/field-reporting/sources'), 'a sources endpoint still exists');
    assert.ok(!route.includes('/api/field-reporting/options'), 'the source console endpoint still exists');
    assert.ok(!route.includes('createSource') && !route.includes('updateSource'), 'source writes still exist');
    const store = readBe('modules/field-reporting/store.ts');
    assert.ok(!store.includes('FieldReportSource'), 'source persistence still exists');
  });

  it('the discard gate stays manager-only', () => {
    assert.match(route, /app\.post\("\/api\/field-reporting\/drafts\/:id\/discard",[\s\S]*?await requireManager\(c\)/);
    assert.match(route, /canConfirm: canEditMaster\(me\)/);
    assert.match(route, /canCreate: isSalesHead\(me\)/);
  });

  it('the routes still broadcast to the field and master surfaces', () => {
    assert.match(route, /type: "master-data"/);
    assert.match(route, /type: "field-staff"/);
  });
});

describe('sales surfaces', () => {
  it('the Field Staff tab reviews in the shared draft inbox', () => {
    assert.match(readFe('components/FieldStaffPanel.tsx'), /<DraftInbox title=\{`All /);
    assert.match(readFe('components/field-logger/StaffActivityCard.tsx'), /<DraftInbox title=\{`Reports — /);
  });

  it('the Controller carries no source console', () => {
    assert.ok(!readFe('components/SalesControllerPanel.tsx').includes('FieldReportingSection'), 'the source console is still mounted');
    assert.throws(() => readFe('components/field-reporting/SourceWizard.tsx'), /ENOENT/, 'SourceWizard still exists');
    assert.throws(() => readFe('components/field-reporting/FieldReportingSection.tsx'), /ENOENT/, 'FieldReportingSection still exists');
  });

  it('the customer drawer carries the read-only provenance card', () => {
    assert.match(readFe('components/master-data/CustomerDrawer.tsx'), /<FieldReportsCard customerId=\{detail\.id\} \/>/);
    assert.match(readFe('components/field-reporting/FieldReportsCard.tsx'), /fetchCustomerReports/);
    assert.match(readFe('components/field-reporting/FieldReportsCard.tsx'), /draft\.extra\.filter/);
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
