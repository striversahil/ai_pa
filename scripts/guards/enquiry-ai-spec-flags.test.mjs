// enquiry-ai-spec-flags.test.mjs — Guard: AI required-spec flags.
//
// Founder ask 2026-12-21: AI intake checks each matched Product Line item
// against the live required checklist. Every unanswered required spec becomes
// ONE spec loop held by Sales with `origin: 'ai'` + its attrKey; compound
// checklist questions stay one flag. Re-intake never duplicates or reopens a
// flag (any status) and completeness follows the open AI flags. Only a valid
// AI verdict creates flags (failure = no false flags). Sales answers in
// SpecFlagChat; the server appends `Question: answer` to the item spec and
// never replaces the whole spec. Manual spec edits still clear nothing.
// Management/Procurement read the same Q&A in LoopCards with an AI chip.
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/enquiry-ai-spec-flags.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const ai = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'ai-spec-flags.ts')));
const writes = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'update-parts', 'pure.ts')));
const loopsBe = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'loops.ts')));
const queuesBe = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'queues.ts')));
const storeBe = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'store-parts', 'pure.ts')));
const loopsFe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'loops.ts'), { alias: { '@': FRONTEND_SRC } }));
const queuesFe = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'queue.ts'), { alias: { '@': FRONTEND_SRC } }));

const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

const AT = '2026-12-21T09:00:00.000Z';
const MISSING = [
  { key: 'body_material', question: 'What body material is required?', productId: 'prod_pump' },
  { key: 'grade', question: 'Grade — e.g. SS 304 or SS 316 — and finish?', productId: 'prod_pump' },
];
const AI_FLAG = {
  id: 'lp_ai_body',
  kind: 'spec',
  text: MISSING[0].question,
  openedBy: 'management',
  openedAt: AT,
  holder: 'sales',
  status: 'open',
  origin: 'ai',
  specKey: MISSING[0].key,
  specProductId: MISSING[0].productId,
};
const AI_FLAG_2 = { ...AI_FLAG, id: 'lp_ai_grade', text: MISSING[1].question, specKey: MISSING[1].key };
const CTX = {
  sales: { storedItems: [], privileged: false, restricted: false, actingProcurement: false, surface: 'sales' },
  procurement: { storedItems: [], privileged: false, restricted: true, actingProcurement: true, surface: 'procurement' },
  management: { storedItems: [], privileged: true, restricted: false, actingProcurement: false, surface: 'management' },
};

describe('AI intake creates one flag per unanswered required spec', () => {
  it('one loop per missing checklist row, held by sales and labelled AI', () => {
    const loops = ai.mergeAiSpecFlags([], MISSING, AT);
    assert.equal(loops.length, 2);
    assert.deepEqual(loops.map((l) => l.specKey), ['body_material', 'grade']);
    for (const l of loops) {
      assert.equal(l.kind, 'spec');
      assert.equal(l.origin, 'ai');
      assert.equal(l.openedBy, 'management');
      assert.equal(l.holder, 'sales');
      assert.equal(l.status, 'open');
      assert.equal(l.specProductId, 'prod_pump');
      assert.equal(l.openedAt, AT);
    }
  });

  it('a compound Product Line question stays ONE flag with its text intact', () => {
    const compound = [{ key: 'grade', question: 'Grade — e.g. SS 304 or SS 316 — and finish?', productId: 'prod_pump' }];
    const loops = ai.mergeAiSpecFlags([], compound, AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].text, compound[0].question);
    assert.equal(loops[0].specKey, 'grade');
  });

  it('duplicate rows in the same verdict still create one flag', () => {
    const loops = ai.mergeAiSpecFlags([], [MISSING[0], MISSING[0]], AT);
    assert.equal(loops.length, 1);
  });

  it('the new fields survive backend/frontend parsing and D1 sanitize', () => {
    for (const [side, mod] of [['backend', loopsBe], ['frontend', loopsFe]]) {
      const rec = mod.parseLoopRecords([AI_FLAG])[0];
      assert.equal(rec.origin, 'ai', `${side}: origin`);
      assert.equal(rec.specKey, 'body_material', `${side}: specKey`);
      assert.equal(rec.specProductId, 'prod_pump', `${side}: specProductId`);
    }
    const stored = storeBe.sanitize({ items: [{ name: 'Pump', loops: [AI_FLAG] }] });
    assert.equal(stored.items[0].loops[0].origin, 'ai');
    assert.equal(stored.items[0].loops[0].specKey, 'body_material');
  });
});

describe('re-intake is idempotent and never reopens a closed flag', () => {
  it('same product + attrKey suppresses a duplicate in any status', () => {
    for (const status of ['open', 'answered', 'withdrawn', 'rejected']) {
      const existing = { ...AI_FLAG, status, ...(status === 'answered' ? { answer: { text: 'SS 316', by: 'sales', at: AT } } : {}) };
      const loops = ai.mergeAiSpecFlags([existing], MISSING, AT);
      assert.equal(loops.filter((l) => l.specKey === 'body_material').length, 1, `${status}: no duplicate`);
      assert.equal(loops.find((l) => l.specKey === 'body_material').status, status, `${status}: not reopened`);
      assert.equal(loops.filter((l) => l.specKey === 'grade').length, 1, `${status}: other missing spec still flagged`);
    }
  });

  it('an open human spec flag asking the same question suppresses the AI copy', () => {
    const human = { ...AI_FLAG, id: 'lp_human', origin: undefined, specKey: undefined, specProductId: undefined, openedBy: 'procurement' };
    const loops = ai.mergeAiSpecFlags([human], [MISSING[0]], AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].id, 'lp_human');
  });

  it('completeness follows the open AI flags, not the raw re-intake verdict', () => {
    const answered = { ...AI_FLAG, status: 'answered', answer: { text: 'SS 316', by: 'sales', at: AT } };
    assert.deepEqual(ai.aiSpecProgress([AI_FLAG]), { kypMissing: [MISSING[0].question], kypComplete: false });
    assert.deepEqual(ai.aiSpecProgress([answered]), { kypMissing: [], kypComplete: true });
    assert.equal(ai.aiSpecProgress([answered, AI_FLAG_2]).kypComplete, false);
    assert.equal(ai.aiSpecProgress([]), null, 'no AI flags leaves manual completeness alone');
    assert.equal(ai.aiSpecProgress([{ ...AI_FLAG, origin: undefined }]), null);
  });

  it('phase 2 applies AI progress after merge and creates flags only from a valid verdict', () => {
    const src = readBe('modules/enquiries/vision-intake-parts/io.ts');
    assert.ok(src.includes('if (Array.isArray(c.missing)) missingSpecs[lineIdx] = missing;'), 'only an explicit missing array is a valid verdict');
    assert.equal((src.match(/missingSpecs\[lineIdx\]\s*=/g) ?? []).length, 1, 'the failure/missing-check branches must not invent missing specs');
    assert.ok(src.includes('mergeAiSpecFlags(beforeLoops, missingSpecs[li] ?? [], flagNow)'));
    assert.ok(src.includes('const progress = aiSpecProgress(loops);'), 're-intake completeness must follow open AI flags');
    assert.ok(src.includes('kypMissing: progress ? progress.kypMissing : kypMissing[li]'));
    assert.ok(src.includes('kypComplete: progress ? progress.kypComplete : kypComplete[li]'));
    assert.ok(!src.includes('missingSpecs[lineIdx] = perItemAttrs'), 'AI failure path must not create false flags');
  });
});

describe('Sales answers append to the spec and clear the flag', () => {
  const stored = () => ({
    name: 'Pump',
    qty: '1',
    spec: 'Client asked for SS body',
    kypMissing: [MISSING[0].question, MISSING[1].question],
    kypComplete: false,
    loops: [{ ...AI_FLAG }, { ...AI_FLAG_2 }],
  });
  const run = (role, incoming, storedItem) => writes.normalizeItemWrites([incoming], {
    ...CTX[role],
    storedItems: [storedItem],
  })[0];

  it('appends `Question: answer` without replacing the existing spec', () => {
    const base = stored();
    const out = run('sales', { ...base, loopAnswer: { id: AI_FLAG.id, text: 'SS 316' } }, base);
    assert.equal(out.spec, 'Client asked for SS body\nWhat body material is required?: SS 316');
    const rec = out.loops.find((l) => l.id === AI_FLAG.id);
    assert.equal(rec.status, 'answered');
    assert.equal(rec.answer.by, 'sales');
    assert.equal(rec.answer.text, 'SS 316');
    assert.deepEqual(out.kypMissing, [MISSING[1].question]);
    assert.equal(out.kypComplete, false);
  });

  it('answering the last flag makes the item complete', () => {
    const base = stored();
    const first = run('sales', { ...base, loopAnswer: { id: AI_FLAG.id, text: 'SS 316' } }, base);
    const second = run('sales', { ...first, loopAnswer: { id: AI_FLAG_2.id, text: 'SS 316, mirror finish' } }, first);
    assert.equal(second.spec, 'Client asked for SS body\nWhat body material is required?: SS 316\nGrade — e.g. SS 304 or SS 316 — and finish?: SS 316, mirror finish');
    assert.deepEqual(second.kypMissing, []);
    assert.equal(second.kypComplete, true);
    assert.equal(second.loops.filter((l) => l.kind === 'spec' && l.status === 'open').length, 0);
  });

  it('only the holder (sales) can answer; procurement/management replies are refused', () => {
    for (const role of ['procurement', 'management']) {
      const base = stored();
      const out = run(role, { ...base, loopAnswer: { id: AI_FLAG.id, text: 'I fixed it myself' } }, base);
      assert.equal(out.spec, base.spec, `${role}: spec untouched`);
      assert.equal(out.loops.find((l) => l.id === AI_FLAG.id).status, 'open', `${role}: flag stays open`);
    }
  });

  it('editing the spec alone still clears no AI flag', () => {
    const base = stored();
    const out = run('sales', { ...base, spec: 'Client asked for SS 316 body' }, base);
    assert.equal(out.spec, 'Client asked for SS 316 body');
    assert.equal(out.loops.find((l) => l.id === AI_FLAG.id).status, 'open');
    assert.equal(out.kypComplete, false);
  });

  it('sending the estimate resolves open AI flags and updates completeness', () => {
    const base = stored();
    const updates = { rateStatus: 'sent', items: [{ ...base }] };
    writes.applyRateLifecycles(updates, {
      storedForItems: { rateStatus: 'finalized', items: [base] },
      storedItems: [base],
      privileged: false,
      restricted: false,
    });
    const it = updates.items[0];
    assert.ok(it.loops.filter((l) => l.kind === 'spec').every((l) => l.status === 'answered' && l.answer.text === 'Resolved on sent'));
    assert.deepEqual(it.kypMissing, []);
    assert.equal(it.kypComplete, true);
    assert.equal(it.spec, base.spec, 'auto-resolve never invents a spec answer');
  });
});

describe('AI flags hold the item like manual spec flags while procurement can still quote', () => {
  const item = { name: 'Pump', qty: '1', spec: 'SS body', rates: [], loops: [{ ...AI_FLAG }] };
  it('holds management decision and procurement submission on both mirrors', () => {
    for (const [side, mod] of [['backend', queuesBe], ['frontend', queuesFe]]) {
      assert.equal(mod.itemNeedsDecision(item), false, `${side}: held out of decision`);
      assert.equal(mod.itemNeedsRates(item), true, `${side}: procurement can still add rates`);
      assert.equal(mod.procurementSubmittable({ items: [item] }).ok, false, `${side}: submit held`);
    }
  });

  it('a closed AI flag stops holding the item', () => {
    const answered = { ...item, rates: [{ vendor: 'V', rate: 10 }], loops: [{ ...AI_FLAG, status: 'answered', answer: { text: 'SS 316', by: 'sales', at: AT } }] };
    assert.equal(queuesFe.isOpenSpecFlag(answered), false, 'frontend: no open hold');
    assert.equal(queuesBe.itemNeedsDecision(answered), true, 'backend: decision no longer held');
    assert.equal(queuesBe.procurementSubmittable({ items: [answered] }).ok, true, 'backend: submit no longer held');
    assert.equal(queuesFe.procurementSubmittable({ items: [answered] }).ok, true, 'frontend: submit no longer held');
  });
});

describe('frontend surfaces show AI flags in the Q&A block and drop legacy shortcuts', () => {
  it('LoopCards chips AI records on open and closed cards without losing Asked/Reply', () => {
    const src = readFe('components/LoopCards.tsx');
    assert.ok((src.match(/AI flagged/g) ?? []).length >= 2, 'chip must render on open and closed records');
    assert.ok(src.includes('l.origin === "ai"'), 'chip is gated on the AI origin');
    assert.ok(src.includes('>Asked: </span>'), 'closed card keeps Asked label');
    assert.ok(src.includes('>Reply: </span>'), 'closed card keeps Reply label');
  });

  it('SpecificationsSection hides the legacy Missing Detail table and Fill-spec shortcut for AI rows', () => {
    const src = readFe('components/SpecificationsSection.tsx');
    assert.ok(src.includes('allLoops(it).some((l) => l.kind === "spec" && l.origin === "ai")'), 'must detect AI flags');
    assert.ok(src.includes('{isIncomplete && !hasAiSpecFlag && Array.isArray(kypMissing)'), 'legacy Missing Detail table hidden');
    assert.ok(src.includes('{isIncomplete && !hasAiSpecFlag && editable && ('), 'legacy append-all-questions shortcut hidden');
    assert.ok(src.includes('<SpecFlagChat'), 'sales still answers in the corrected-spec block');
    assert.ok(!src.includes('Fix spec'), 'no separate fix-spec button');
  });

  it('SpecFlagChat labels AI flags and sends only the reply (server appends the spec)', () => {
    const src = readFe('components/SpecFlagChat.tsx');
    assert.ok(src.includes('AI flagged'), 'sales card shows the AI chip');
    assert.ok(src.includes('AI spec check'), 'attribution reads AI, not Management');
    assert.ok(src.includes('const isAi = active?.origin === "ai"'));
    assert.ok(src.includes('const changed = !!active && !isAi && !!typed && typed !== current.trim();'), 'AI answer never replaces the spec client-side');
    assert.ok(src.includes('...(changed ? { spec: typed } : {})'));
    assert.ok(src.includes('reply: typed'));
    assert.strictEqual((src.match(/<textarea/g) ?? []).length, 1, 'one editor box at a time');
    assert.ok(!/>Reply to /.test(src), 'second Reply-to box stays retired');
  });
});
