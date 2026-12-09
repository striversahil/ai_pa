// enquiry-numbering.test.mjs - Guard: integration intake halt + manual series.
//
// Founder decision 2026-12-03, two asks on one surface:
// 1. leads pushed by an integration (webhook / portal / form) must STOP
//    landing in Sales Enquiries — one registered Setting, checked only on the
//    lead branch, staged row marked processed so nothing retries;
// 2. the running daily series must be re-basable by hand (8, 9, 10 -> 2, 3, 4)
//    from Sales Controller, WITHOUT adding a second numbering source.
//
// Run: node --test "scripts/guards/*.test.mjs"
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const { parseSerial, numbersAtOrAbove, planRebase, NUMBERING_MAX } = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'numbering.ts')),
);
const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('integration lead intake halt', () => {
  const settings = readBe('shared/app-settings.ts');
  const processor = readBe('modules/ingestion/processor.ts');

  it('is one registered Setting, enum on|off, default OFF', () => {
    const at = settings.indexOf("'enquiries:integration_intake': {");
    assert.ok(at > 0, 'the Setting must be registered (unknown keys cannot be written)');
    const block = settings.slice(at, settings.indexOf('},', settings.indexOf("'ai:strategy'", at)));
    assert.match(block, /options: \['on', 'off'\]/);
    assert.match(block, /default: 'off'/);
  });

  it('halts ONLY the lead branch and stages the row as skipped', () => {
    const gate = processor.indexOf("canonical?.kind === 'lead' && (await intakePaused())");
    const route = processor.indexOf('await routeLead(');
    assert.ok(gate > 0, 'the gate must exist on the lead branch');
    assert.ok(route > gate, 'the gate must sit ABOVE routeLead (nothing may slip past it)');
    assert.match(processor, /skipped: 'intake_paused'/);
    assert.match(processor, /markProcessed\(ctx\.db, id, JSON\.stringify\(\{ skipped: 'intake_paused', canonical \}\), ''\)/);
  });

  it('fails CLOSED: an unreadable Setting halts, never admits', () => {
    assert.match(processor, /async function intakePaused\(\): Promise<boolean> \{[\s\S]*?catch \{\s*return true;/);
    assert.match(processor, /!== 'on'/);
  });
});

describe('numbering rules (pure)', () => {
  it('accepts a whole serial 1..MAX only', () => {
    assert.equal(parseSerial('2'), 2);
    assert.equal(parseSerial(2.9), 2);
    assert.equal(parseSerial(0), null);
    assert.equal(parseSerial(-1), null);
    assert.equal(parseSerial(10000), null);
    assert.equal(parseSerial('abc'), null);
  });

  it('re-base maps the day oldest -> newest and parks the counter after it', () => {
    const plan = planRebase([{ id: 'a', dailyNo: 8 }, { id: 'b', dailyNo: 9 }, { id: 'c', dailyNo: 10 }], 2);
    assert.deepEqual(plan.rows.map((r) => r.dailyNo), [2, 3, 4]);
    assert.equal(plan.next, 5);
  });

  it('refuses a series that would pass the max', () => {
    assert.equal(planRebase([{ id: 'a', dailyNo: 1 }, { id: 'b', dailyNo: 2 }], NUMBERING_MAX), null);
    assert.equal(planRebase([{ id: 'a', dailyNo: 1 }], NUMBERING_MAX - 1).next, NUMBERING_MAX);
  });

  it('names the numbers a plain jump would collide with', () => {
    assert.deepEqual(numbersAtOrAbove([{ dailyNo: 2 }, { dailyNo: 3 }, { dailyNo: 9 }], 3), [3, 9]);
  });
});

describe('one numbering source, one controller surface', () => {
  const io = readBe('modules/enquiries/store-parts/io.ts');
  const routes = readBe('worker/routes/enquiries.ts');

  it('the atomic daily allocator is still the only writer of a new number', () => {
    assert.match(io, /CAST\(Setting\.value AS INTEGER\) \+ 1/);
    assert.match(io, /Math\.max\(0, Math\.floor\(next\) - 1\)/);
    assert.match(io, /await this\.db\.batch\(rows\.map/);
  });

  it('every numbering/intake handler is sales-head + root only', () => {
    for (const path of ["'/api/enquiries/numbering'", "'/api/enquiries/numbering/rebase'", "'/api/enquiries/intake'"]) {
      assert.ok(routes.includes(path), `missing ${path}`);
    }
    assert.ok((routes.match(/requireSalesManager\(c\)/g) || []).length >= 4);
  });

  it('re-base is today-scoped, batched, cache-busted and broadcast', () => {
    assert.match(routes, /planRebase\(await store\.listDayNumbers\(day\), start\)/);
    assert.match(routes, /await store\.setDailyNos\(plan\.rows\)/);
    assert.match(routes, /await store\.setDailyNext\(day, plan\.next\)/);
    assert.match(routes, /LiveEvent\.Enquiries/);
  });

  // Founder 2026-12-03: the state lives in the Controller only - the sales
  // list must NOT carry it, so no header banner can reappear.
  it('the sales list carries no intake-banner state', () => {
    assert.doesNotMatch(routes, /\.intake =/);
  });
});

describe('sales surfaces', () => {
  it('Controller mounts the numbering section', () => {
    assert.match(readFe('components/SalesControllerPanel.tsx'), /<EnquiryNumberingSection \/>/);
  });

  it('the section asks before re-basing and goes through the api client', () => {
    const section = readFe('components/sales-controller-panel/EnquiryNumberingSection.tsx');
    assert.match(section, /rebaseEnquiryNumbers/);
    assert.match(section, /setIntegrationIntake/);
    // 2026-12-09: the two cards moved to SeriesNumberingCards (shared with
    // the Quotation series); the confirm step lives there.
    assert.match(section, /<SeriesNumberingCards/);
    const cards = readFe('components/sales-controller-panel/SeriesNumberingCards.tsx');
    assert.match(cards, /Renumber running/);
    assert.match(cards, /Apply/);
    assert.doesNotMatch(section, /\bfetch\(/);
    assert.doesNotMatch(cards, /\bfetch\(/);
  });

  it('the sales board keeps no intake banner (founder decision)', () => {
    assert.doesNotMatch(readFe('components/EnquiryTracker.tsx'), /Integration lead intake is paused/);
    assert.doesNotMatch(readFe('hooks/useEnquiryData.ts'), /setIntake/);
  });
});