// enquiry-spec-flag-reply.test.mjs - Guard: a spec flag clears only on a REPLY.
//
// Founder report 2026-11-27: procurement flagged an item's spec, the sales
// staff only edited the spec field, and the flag "got fixed automatically" -
// the answer record read "Spec corrected" and procurement never saw a reply.
// Two edit-driven auto-answers were removed:
//   loops-parts/pure.ts   answered every open spec loop when item.spec moved
//   update-parts/pure.ts  answered it on a spec change OR on media landing
// A spec loop now clears only on an explicit loopAnswer from its holder, the
// opener's withdraw/reject, a committed decision (decided = done) or
// "Resolved on sent". This guard replays the real write pipeline.
//
// Run: node --test "scripts/guards/*.test.mjs"
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const { normalizeItemWrites } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update.ts')));
const { pickEnquiryFields } = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'parse.ts')));

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const CTX = {
  sales: { storedItems: [], privileged: false, restricted: false, actingProcurement: false, surface: 'sales' },
  procurement: { storedItems: [], privileged: false, restricted: true, actingProcurement: true, surface: 'procurement' },
  management: { storedItems: [], privileged: true, restricted: false, actingProcurement: false, surface: 'management' },
};

const FLAG = { id: 'lp_spec_1', kind: 'spec', text: 'Client wants SS 316 body, correct it', openedBy: 'procurement', openedAt: '2026-11-26T09:00:00.000Z', holder: 'sales', status: 'open' };
const PIC = '/api/enquiries/files/enq/pic.jpg';
const SHEET = '/api/enquiries/files/enq/spec.pdf';
const flagged = () => ({ name: 'Pump', qty: '1', spec: 'CI body', loops: [{ ...FLAG }], thread: [] });
const snapshot = (extra) => Object.assign(flagged(), extra);
const run = (role, incoming) => normalizeItemWrites([incoming], { ...CTX[role], storedItems: [flagged()] })[0];
const openSpec = (out) => (out.loops ?? []).filter((l) => l.kind === 'spec' && l.status === 'open');
const recOf = (out) => (out.loops ?? []).find((l) => l.id === FLAG.id);

describe('a spec flag is cleared by a reply, never by editing the field', () => {
  it('[sales] editing the spec alone leaves the flag OPEN (the reported incident)', () => {
    const out = run('sales', snapshot({ spec: 'SS 316 body' }));
    assert.strictEqual(out.spec, 'SS 316 body');
    assert.strictEqual(openSpec(out).length, 1, 'the flag must survive a spec edit');
    assert.strictEqual(recOf(out).status, 'open');
    assert.strictEqual(recOf(out).answer, undefined);
  });

  it('[sales] attaching a reference alone leaves the flag OPEN', () => {
    const out = run('sales', snapshot({ media: [{ type: 'image', url: PIC }] }));
    assert.strictEqual(openSpec(out).length, 1, 'media must not answer a spec flag');
    assert.strictEqual(recOf(out).answer, undefined);
  });

  it('[procurement] the opener editing the spec never answers its own flag', () => {
    const out = run('procurement', snapshot({ spec: 'SS 316 body' }));
    assert.strictEqual(openSpec(out).length, 1);
  });

  it('[management] a privileged spec edit never answers the sales flag', () => {
    const out = run('management', snapshot({ spec: 'SS 316 body' }));
    assert.strictEqual(openSpec(out).length, 1);
  });

  it('[sales] the reply window answers it - text, media and spec in one save', () => {
    const out = run('sales', snapshot({
      spec: 'SS 316 body',
      loopAnswer: { id: FLAG.id, text: 'Corrected to SS 316, client sheet attached.', media: [{ type: 'pdf', url: SHEET }] },
    }));
    assert.strictEqual(openSpec(out).length, 0);
    const rec = recOf(out);
    assert.strictEqual(rec.status, 'answered');
    assert.strictEqual(rec.answer.by, 'sales');
    assert.ok(String(rec.answer.text).includes('SS 316'), 'the reply text is the audit trail');
    assert.strictEqual(rec.answer.media.length, 1);
    assert.strictEqual(out.spec, 'SS 316 body');
  });

  it('[sales] an attachment-only reply is a legal answer', () => {
    const out = run('sales', snapshot({ loopAnswer: { id: FLAG.id, text: '', media: [{ type: 'image', url: PIC }] } }));
    assert.strictEqual(openSpec(out).length, 0);
    assert.strictEqual(recOf(out).answer.text, '(attachment)');
  });

  it('[sales] a reply from the wrong desk is refused (holder rule intact)', () => {
    // Procurement answering its own flag through the verb never lands.
    const out = run('procurement', snapshot({ loopAnswer: { id: FLAG.id, text: 'I fixed it myself' } }));
    assert.strictEqual(openSpec(out).length, 1);
  });

  it('a committed decision still resolves the flag (deliberate, not an edit)', () => {
    const decided = Object.assign(flagged(), {
      rates: [{ vendor: 'CBPL', rate: 54920 }],
      selectedVendor: 'CBPL', finalRate: 54920, finalizedAt: '2026-11-26T10:00:00.000Z',
    });
    const out = normalizeItemWrites([{ ...decided }], { ...CTX.management, storedItems: [{ ...decided }] })[0];
    assert.strictEqual(openSpec(out).length, 0);
    assert.ok(String(recOf(out).answer.text).includes('decided'), 'decided-means-done must keep stamping its reason');
  });

  it('the reply and its attachments survive the PATCH whitelist', () => {
    const picked = pickEnquiryFields({ items: [{
      name: 'Pump', qty: '1', spec: 'SS 316 body',
      loopAnswer: { id: FLAG.id, text: 'see sheet', media: [{ type: 'pdf', url: SHEET }] },
    }] });
    assert.strictEqual(picked.items[0].loopAnswer.id, FLAG.id);
    assert.strictEqual(picked.items[0].loopAnswer.media.length, 1);
    assert.strictEqual(picked.items[0].spec, 'SS 316 body');
  });
});

describe('no edit-driven spec auto-answer survives', () => {
  it('update-parts answers no spec flag on a field change', () => {
    const src = readBe('modules/enquiries/update-parts/pure.ts');
    assert.ok(!src.includes("'Spec corrected'"), 'update-parts re-adds the Spec corrected auto-answer');
    assert.ok(!src.includes('Reference attachments added'), 'media must never answer a spec flag');
    assert.ok(!src.includes('specChanged'), 'update-parts re-adds the spec-change trigger');
    // 'Resolved on sent' (applyRateLifecycles) is a deliberate lifecycle clear; keep it.
    assert.ok(src.includes("answerOpen(loops, 'spec', 'Resolved on sent'"), 'the sent-estimate clear must stay');
    assert.ok(!src.includes('specChanged'), 'update-parts re-adds the spec-change trigger');
    assert.ok(!src.includes('Reference attachments added'), 'media must never answer a spec flag');
  });

  it('loops-parts carries no spec auto-answer block', () => {
    const src = readBe('modules/enquiries/loops-parts/pure.ts');
    assert.ok(!src.includes("text: 'Spec corrected'"), 'loops-parts re-adds the Spec corrected answer');
    assert.ok(!src.includes('Auto-answer triggers'), 'the field-change trigger block is back');
  });
});

describe('a closed loop shows the ask and the reply in full', () => {
it('LoopCards renders asked + reply inline, never one truncated hover line', () => {
// Founder report 2026-12-02: after sales answered a flag, the card was a
// 10px log line whose full "asked → answered" text appeared only on hover.
// Both texts now render in full on the closed record (one component for
// sales / procurement / management).
const src = readFe('components/LoopCards.tsx');
assert.ok(!src.includes('title={full}'), 'the hover-only summary line must stay retired');
assert.ok(!src.includes('min-w-0 flex-1 truncate'), 'the ask/reply must not be truncated again');
assert.ok(src.includes('>Asked: </span>'), 'the ask must be labelled and shown');
assert.ok(src.includes('>Reply: </span>'), 'the reply must be labelled and shown');
assert.ok(src.includes('whitespace-pre-wrap text-[var(--text-secondary)]'), 'the ask keeps its line breaks');
assert.ok(src.includes('whitespace-pre-wrap text-[var(--text-primary)]'), 'the reply keeps its line breaks');
});
});

describe('the sales surface answers through the reply window only', () => {
  it('SpecificationsSection mounts SpecFlagChat and sends one save', () => {
    const src = readFe('components/SpecificationsSection.tsx');
    assert.ok(src.includes('<SpecFlagChat'), 'SpecFlagChat missing from the sales item card');
    assert.ok(src.includes('...(nextSpec !== undefined ? { spec: nextSpec } : {})'), 'the corrected spec must ride the reply save');
    assert.ok(src.includes('loopAnswer: { id: loopId, text: reply, media, ...(answers ? { answers } : {}) }'), 'the reply + AI line answers must ride loopAnswer');
    assert.ok(!src.includes('Fix spec'), 'the fix-spec button belongs to SpecFlagChat only');
  });

  it('SpecFlagChat is ONE "Corrected spec" box that carries the answer and the spec', () => {
    const src = readFe('components/SpecFlagChat.tsx');
    assert.ok(src.includes('AttachButton') && src.includes('AttachmentList'), 'the window must carry attachments');
    assert.ok(src.includes('openLoops(item, "spec", "sales")'), 'the window must read only the spec flag transmitted to Sales');
    // Founder report 2026-12-02: two boxes ("Corrected spec" + "Reply to
    // Procurement") confused the desk — the pre-filled one never cleared the
    // flag. One textarea, labelled "Corrected spec", is both the spec and
    // the reply, so what sales types is exactly what procurement reads.
    assert.strictEqual((src.match(/>Corrected spec</g) ?? []).length, 1, 'manual flags keep ONE "Corrected spec" box');
    assert.ok(src.includes('✎ Corrected spec'), 'the trigger opens the manual box');
    assert.ok(!/>Reply to /.test(src), 'the second "Reply to …" box must stay retired');
    assert.ok(src.includes('...(changed ? { spec: typed } : {})'), 'the typed spec must ride the answer save');
    assert.ok(src.includes('reply: typed'), 'the same text must be the reply that clears a manual flag');
    assert.ok(src.includes('specItems') && src.includes('Send answers'), 'AI flags render one line-by-line card with one save');
    assert.ok(src.includes('flag closes once every line is answered'), 'AI answers append per line and keep the one flag open until done');
  });
});

