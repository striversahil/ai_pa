// enquiry-ai-spec-flags.test.mjs — Guard: AI required-spec flags.
//
// Founder decision 2026-12-21: AI intake checks each matched Product Line item
// against the live required checklist. All unanswered required specs for one
// item + product live on ONE consolidated spec loop held by Sales
// (`origin: 'ai'`, `specItems` line by line). Sales answers every line in one
// save; each answer is appended to the item spec as `Question: answer`, the
// flag stays open only for unanswered lines and closes when all are answered.
// Re-intake never duplicates or reopens a flag. Only a valid AI verdict
// creates flags (failure = no false flags). Management/Procurement read the
// same Q&A line by line in LoopCards with an AI chip.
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
const CONSOLIDATED = ai.mergeAiSpecFlags([], MISSING, AT)[0];
const CTX = {
  sales: { storedItems: [], privileged: false, restricted: false, actingProcurement: false, surface: 'sales' },
  procurement: { storedItems: [], privileged: false, restricted: true, actingProcurement: true, surface: 'procurement' },
  management: { storedItems: [], privileged: true, restricted: false, actingProcurement: false, surface: 'management' },
};

describe('AI intake creates ONE consolidated flag per item + product', () => {
  it('one loop with every missing spec line by line', () => {
    const loops = ai.mergeAiSpecFlags([], MISSING, AT);
    assert.equal(loops.length, 1);
    const l = loops[0];
    assert.equal(l.kind, 'spec');
    assert.equal(l.origin, 'ai');
    assert.equal(l.openedBy, 'management');
    assert.equal(l.holder, 'sales');
    assert.equal(l.status, 'open');
    assert.equal(l.specProductId, 'prod_pump');
    assert.equal(l.openedAt, AT);
    assert.deepEqual(l.specItems.map((x) => x.key), ['body_material', 'grade']);
    assert.equal(l.text, `${MISSING[0].question}\n${MISSING[1].question}`);
  });

  it('a compound Product Line question stays ONE line with its text intact', () => {
    const compound = [{ key: 'grade', question: 'Grade — e.g. SS 304 or SS 316 — and finish?', productId: 'prod_pump' }];
    const loops = ai.mergeAiSpecFlags([], compound, AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].specItems.length, 1);
    assert.equal(loops[0].specItems[0].question, compound[0].question);
    assert.equal(loops[0].specKey, 'grade');
  });

  it('duplicate rows in the same verdict still create one line', () => {
    const loops = ai.mergeAiSpecFlags([], [MISSING[0], MISSING[0]], AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].specItems.length, 1);
  });

  it('the consolidated fields survive backend/frontend parsing and D1 sanitize', () => {
    for (const [side, mod] of [['backend', loopsBe], ['frontend', loopsFe]]) {
      const rec = mod.parseLoopRecords([CONSOLIDATED])[0];
      assert.equal(rec.origin, 'ai', `${side}: origin`);
      assert.equal(rec.specProductId, 'prod_pump', `${side}: specProductId`);
      assert.deepEqual(rec.specItems.map((x) => x.key), ['body_material', 'grade'], `${side}: specItems`);
    }
    const stored = storeBe.sanitize({ items: [{ name: 'Pump', loops: [CONSOLIDATED] }] });
    assert.equal(stored.items[0].loops[0].origin, 'ai');
    assert.deepEqual(stored.items[0].loops[0].specItems.map((x) => x.key), ['body_material', 'grade']);
  });
});

describe('re-intake is idempotent, never reopens, consolidates legacy flags', () => {
  it('legacy multiple open flags for one product collapse into one', () => {
    const loops = ai.mergeAiSpecFlags([AI_FLAG, AI_FLAG_2], [], AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].status, 'open');
    assert.deepEqual(loops[0].specItems.map((x) => x.key), ['body_material', 'grade']);
  });

  it('same missing set keeps the one open flag unchanged', () => {
    const loops = ai.mergeAiSpecFlags([CONSOLIDATED], MISSING, AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].id, CONSOLIDATED.id);
    assert.equal(loops[0].status, 'open');
    assert.deepEqual(loops[0].specItems.map((x) => x.key), ['body_material', 'grade']);
  });

  it('a closed flag never reopens; a genuinely new key can open one fresh flag', () => {
    const answered = { ...CONSOLIDATED, status: 'answered', answer: { text: 'SS 316', by: 'sales', at: AT } };
    assert.equal(ai.mergeAiSpecFlags([answered], MISSING, AT).filter((l) => l.status === 'open').length, 0);
    const extra = { key: 'finish', question: 'Finish?', productId: 'prod_pump' };
    const loops = ai.mergeAiSpecFlags([answered], [...MISSING, extra], AT);
    assert.equal(loops.filter((l) => l.status === 'open').length, 1);
    assert.deepEqual(loops.find((l) => l.status === 'open').specItems.map((x) => x.key), ['finish']);
  });

  it('an open human spec flag asking the same question suppresses that AI line', () => {
    const human = { ...AI_FLAG, id: 'lp_human', origin: undefined, specKey: undefined, specProductId: undefined, openedBy: 'procurement' };
    const loops = ai.mergeAiSpecFlags([human], [MISSING[0]], AT);
    assert.equal(loops.length, 1);
    assert.equal(loops[0].id, 'lp_human');
  });

  it('completeness follows the open AI lines, not the raw re-intake verdict', () => {
    assert.deepEqual(ai.aiSpecProgress([CONSOLIDATED]), {
      kypMissing: [MISSING[0].question, MISSING[1].question],
      kypComplete: false,
    });
    const partial = ai.applyAiSpecAnswers([CONSOLIDATED], CONSOLIDATED.id, [{ key: 'body_material', answer: 'SS 316' }], 'sales', AT);
    assert.deepEqual(ai.aiSpecProgress(partial.loops), { kypMissing: [MISSING[1].question], kypComplete: false });
    const answered = ai.applyAiSpecAnswers(partial.loops, CONSOLIDATED.id, [{ key: 'grade', answer: 'SS 316' }], 'sales', AT);
    assert.deepEqual(ai.aiSpecProgress(answered.loops), { kypMissing: [], kypComplete: true });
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

describe('Sales answers every line in one save', () => {
  const stored = () => ({
    name: 'Pump',
    qty: '1',
    spec: 'Client asked for SS body',
    kypMissing: MISSING.map((m) => m.question),
    kypComplete: false,
    loops: [{ ...CONSOLIDATED, specItems: CONSOLIDATED.specItems.map((x) => ({ ...x })) }],
  });
  const run = (role, incoming, storedItem) => writes.normalizeItemWrites([incoming], {
    ...CTX[role],
    storedItems: [storedItem],
  })[0];

  it('one save appends every `Question: answer` and closes the single flag', () => {
    const base = stored();
    const out = run('sales', {
      ...base,
      loopAnswer: {
        id: CONSOLIDATED.id,
        text: '',
        answers: [
          { key: 'body_material', answer: 'SS 316' },
          { key: 'grade', answer: 'SS 316, mirror finish' },
        ],
      },
    }, base);
    assert.equal(out.spec, `Client asked for SS body\n${MISSING[0].question}: SS 316\n${MISSING[1].question}: SS 316, mirror finish`);
    const rec = out.loops.find((l) => l.id === CONSOLIDATED.id);
    assert.equal(rec.status, 'answered');
    assert.equal(rec.answer.by, 'sales');
    assert.equal(rec.answer.text, `${MISSING[0].question}: SS 316\n${MISSING[1].question}: SS 316, mirror finish`);
    assert.deepEqual(out.kypMissing, []);
    assert.equal(out.kypComplete, true);
    assert.equal(out.loops.filter((l) => l.kind === 'spec' && l.status === 'open').length, 0);
  });

  it('partial answers append what is known and keep the single flag open', () => {
    const base = stored();
    const first = run('sales', {
      ...base,
      loopAnswer: { id: CONSOLIDATED.id, text: '', answers: [{ key: 'body_material', answer: 'SS 316' }] },
    }, base);
    assert.equal(first.spec, `Client asked for SS body\n${MISSING[0].question}: SS 316`);
    assert.equal(first.loops[0].status, 'open');
    assert.deepEqual(first.kypMissing, [MISSING[1].question]);
    assert.equal(first.kypComplete, false);

    const second = run('sales', {
      ...first,
      loopAnswer: { id: CONSOLIDATED.id, text: '', answers: [{ key: 'grade', answer: 'SS 316, mirror finish' }] },
    }, first);
    assert.equal(second.spec, `Client asked for SS body\n${MISSING[0].question}: SS 316\n${MISSING[1].question}: SS 316, mirror finish`);
    assert.equal(second.loops[0].status, 'answered');
    assert.deepEqual(second.kypMissing, []);
    assert.equal(second.kypComplete, true);
  });

  it('only the holder (sales) can answer; procurement/management replies are refused', () => {
    for (const role of ['procurement', 'management']) {
      const base = stored();
      const out = run(role, {
        ...base,
        loopAnswer: { id: CONSOLIDATED.id, text: '', answers: [{ key: 'body_material', answer: 'I fixed it myself' }] },
      }, base);
      assert.equal(out.spec, base.spec, `${role}: spec untouched`);
      assert.equal(out.loops[0].status, 'open', `${role}: flag stays open`);
    }
  });

  it('editing the spec alone still clears no AI flag', () => {
    const base = stored();
    const out = run('sales', { ...base, spec: 'Client asked for SS 316 body' }, base);
    assert.equal(out.spec, 'Client asked for SS 316 body');
    assert.equal(out.loops[0].status, 'open');
    assert.equal(out.kypComplete, false);
  });

  it('sending the estimate resolves the consolidated AI flag and updates completeness', () => {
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
  const item = { name: 'Pump', qty: '1', spec: 'SS body', rates: [], loops: [{ ...CONSOLIDATED }] };
  it('holds management decision and procurement submission on both mirrors', () => {
    for (const [side, mod] of [['backend', queuesBe], ['frontend', queuesFe]]) {
      assert.equal(mod.itemNeedsDecision(item), false, `${side}: held out of decision`);
      assert.equal(mod.itemNeedsRates(item), true, `${side}: procurement can still add rates`);
      assert.equal(mod.procurementSubmittable({ items: [item] }).ok, false, `${side}: submit held`);
    }
  });

  it('a closed AI flag stops holding the item', () => {
    const answered = { ...item, rates: [{ vendor: 'V', rate: 10 }], loops: [{ ...CONSOLIDATED, status: 'answered', answer: { text: 'SS 316', by: 'sales', at: AT } }] };
    assert.equal(queuesFe.isOpenSpecFlag(answered), false, 'frontend: no open hold');
    assert.equal(queuesBe.itemNeedsDecision(answered), true, 'backend: decision no longer held');
    assert.equal(queuesBe.procurementSubmittable({ items: [answered] }).ok, true, 'backend: submit no longer held');
    assert.equal(queuesFe.procurementSubmittable({ items: [answered] }).ok, true, 'frontend: submit no longer held');
  });
});

describe('frontend surfaces show one line-by-line AI card and the backfill exists', () => {
  it('LoopCards chips AI records and keeps full Asked/Reply text', () => {
    const src = readFe('components/LoopCards.tsx');
    assert.ok((src.match(/AI flagged/g) ?? []).length >= 2, 'chip must render on open and closed records');
    assert.ok(src.includes('l.origin === "ai"'), 'chip is gated on the AI origin');
    assert.ok(src.includes('>Asked: </span>'), 'closed card keeps Asked label');
    assert.ok(src.includes('>Reply: </span>'), 'closed card keeps Reply label');
    assert.ok(src.includes('whitespace-pre-wrap'), 'line-by-line text is not truncated');
  });

  it('SpecificationsSection hides the legacy Missing Detail table and Fill-spec shortcut for AI rows', () => {
    const src = readFe('components/SpecificationsSection.tsx');
    assert.ok(src.includes('allLoops(it).some((l) => l.kind === "spec" && l.origin === "ai")'), 'must detect AI flags');
    assert.ok(src.includes('{isIncomplete && !hasAiSpecFlag && Array.isArray(kypMissing)'), 'legacy Missing Detail table hidden');
    assert.ok(src.includes('{isIncomplete && !hasAiSpecFlag && editable && ('), 'legacy append-all-questions shortcut hidden');
    assert.ok(src.includes('<SpecFlagChat'), 'sales still answers in the corrected-spec block');
    assert.ok(!src.includes('Fix spec'), 'no separate fix-spec button');
  });

  it('SpecFlagChat renders one AI card with per-line inputs and sends answers in one save', () => {
    const src = readFe('components/SpecFlagChat.tsx');
    assert.ok(src.includes('AI flagged'), 'sales card shows the AI chip');
    assert.ok(src.includes('AI spec check'), 'attribution reads AI, not Management');
    assert.ok(src.includes('specItems'), 'reads consolidated spec lines');
    assert.ok(src.includes('Send answers'), 'one save answers every line');
    assert.ok(src.includes('answers,') || src.includes('answers:'), 'sends structured per-line answers');
    assert.ok(src.includes('flag closes once every line is answered'), 'partial answers keep the single flag open');
    assert.ok(!/>Reply to /.test(src), 'second Reply-to box stays retired');
  });

  it('backend has a secret-gated consolidation endpoint for legacy open flags', () => {
    const runner = readBe('worker/routes/runner.ts');
    const mod = readBe('modules/enquiries/consolidate-ai-flags.ts');
    assert.ok(runner.includes('/api/runner/enquiries/consolidate-ai-flags'));
    assert.ok(runner.includes('requireSecret(c)'));
    assert.ok(mod.includes('mergeAiSpecFlags(loops, [], now)'));
  });
});
