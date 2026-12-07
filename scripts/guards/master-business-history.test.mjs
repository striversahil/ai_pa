// master-business-history.test.mjs — Guard: client business history (mig 0211/0212).
//
// Locks the founder's 2026-12-06 contract:
//   • the 11-category display range (miscellaneous is stored, never rendered);
//   • paise integers + exact Indian money formatting;
//   • tolerant parsing, hidden-only years/categories, newest-first selectors;
//   • BE↔FE mirror parity (same parsing/normalisation/selectors);
//   • detail-only reads (LIST_COLUMNS/PATCH_COLUMNS never carry the column);
//   • the read-only drawer section below Contact (no inputs, no setters);
//   • migration 0211 column + the 0212 history seed + the 0213 notes seed
//     (902 client remarks copied into notes without overwriting or duplicating);
//   • migration 0214 recovery: 3 KYP accounts created only after Zoho-id + exact
//     name checks, 13 mapped remark updates, and 2 empty histories filled.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const BE_MODULE = join(BACKEND_DIR, 'src', 'modules', 'master-data', 'business-history.ts');
const FE_MODULE = join(FRONTEND_SRC, 'master-data', 'business-history.ts');
const STORE = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'store.ts'), 'utf8');
const PARSE = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'parse.ts'), 'utf8');
const TYPES_BE = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'master-data', 'types.ts'), 'utf8');
const TYPES_FE = readFileSync(join(FRONTEND_SRC, 'master-data', 'types.ts'), 'utf8');
const SECTIONS = readFileSync(join(FRONTEND_SRC, 'components', 'master-data', 'customer-drawer', 'Sections.tsx'), 'utf8');
const SECTION = readFileSync(join(FRONTEND_SRC, 'components', 'master-data', 'customer-drawer', 'BusinessHistory.tsx'), 'utf8');
const MIG_0211 = readFileSync(join(BACKEND_DIR, 'migrations', '0211_customer_business_history.sql'), 'utf8');
const SEED_PATH = join(BACKEND_DIR, 'migrations', '0212_business_history_seed_20261206.sql');
const REMARKS_PATH = join(BACKEND_DIR, 'migrations', '0213_client_remarks_seed_20261206.sql');
const RECOVERY_PATH = join(BACKEND_DIR, 'migrations', '0214_kyp_client_recovery_20261206.sql');

const FOUNDER_CATEGORIES = [
  'conveying_accessories',
  'jet_filter_accessories',
  'magnets_and_separators',
  'miscellaneous_mill_spares',
  'perforated_sheets',
  'pipe_and_duct_accessories',
  'plansifter_accessories',
  'power_transmission_elements',
  'purifier_accessories',
  'roller_mill_accessories',
  'scourer_and_destoner_wire_mesh',
];

const RAW = {
  zoho_id: '#1584229000000291049, #1584229000000291050',
  remarks: '  Big year  ',
  '2026': {
    item_accepted: {
      plansifter_accessories: { items: ['Plansifter sieve', 'Plansifter sieve', '  Spare  '], business_value: '₹ 6,120.00' },
      miscellaneous: { items: ['Legacy line'], business_value: '₹ 1,000.00' },
    },
    item_declined: { conveying_accessories: { items: ['Belt', 'Belt'] } },
  },
  '2025': {
    item_accepted: {},
    item_declined: { miscellaneous: { items: ['Only legacy'] } },
  },
};

const be = await import(pathToFileURL(bundleToFile(BE_MODULE)).href);
const fe = await import(pathToFileURL(bundleToFile(FE_MODULE)).href);

describe('business history — stored contract and parsing', () => {
  it('the display range is exactly the founder\'s 11 categories', () => {
    for (const mod of [be, fe]) {
      assert.deepEqual([...mod.DISPLAY_CATEGORIES], FOUNDER_CATEGORIES);
      assert.equal(mod.DISPLAY_CATEGORIES.includes('miscellaneous'), false);
      assert.equal(mod.DISPLAY_CATEGORY_SET.has('miscellaneous'), false);
    }
    assert.equal(fe.CATEGORY_LABELS.miscellaneous, undefined);
    for (const slug of FOUNDER_CATEGORIES) assert.ok(fe.CATEGORY_LABELS[slug], 'missing label ' + slug);
  });

  it('raw KYP history becomes paise integers, de-duped items and hidden categories kept', () => {
    const doc = be.encodeClientHistory(RAW);
    assert.equal(doc.v, 1);
    assert.equal(doc.remarks, 'Big year');
    assert.deepEqual(Object.keys(doc.years).sort().reverse(), ['2026', '2025']);
    const accepted = doc.years['2026'].accepted;
    assert.equal(accepted.plansifter_accessories.valuePaise, 612000);
    assert.equal(accepted.plansifter_accessories.items.length, 2);
    assert.deepEqual(accepted.plansifter_accessories.items, ['Plansifter sieve', 'Spare']);
    assert.equal(accepted.miscellaneous.valuePaise, 100000, 'miscellaneous is preserved');
    assert.deepEqual(doc.years['2026'].declined.conveying_accessories.items, ['Belt']);
    assert.ok(doc.years['2025'].declined.miscellaneous, 'hidden-only year stays in storage');
  });

  it('selectors ignore hidden categories and hidden-only years', () => {
    const doc = be.encodeClientHistory(RAW);
    assert.deepEqual(be.businessYears(doc), ['2026']);
    assert.deepEqual(be.categoryCards(doc, '2026').map((c) => c.category), ['plansifter_accessories', 'conveying_accessories']);
    const cards = be.categoryCards(doc, '2026');
    assert.equal(cards[0].accepted.valuePaise, 612000);
    assert.equal(cards[1].accepted, null, 'declined-only card');
    assert.equal(cards[1].declined.items.length, 1);
    assert.deepEqual(be.categoryHistory(doc, 'plansifter_accessories').map((y) => y.year), ['2026']);
    assert.deepEqual(be.categoryHistory(doc, 'miscellaneous'), []);
    for (const mod of [be, fe]) {
      assert.deepEqual(mod.categoryCards(doc, '2026'), cards);
      assert.deepEqual(mod.businessYears(doc), ['2026']);
    }
  });

  it('invalid/empty JSON is an empty history; prototype keys never land', () => {
    for (const raw of ['', '{bad', '{}', 'null', '[]', '{"v":1,"years":[]}' ]) {
      const doc = be.parseBusinessHistory(raw);
      assert.deepEqual(doc, { v: 1, years: {} });
    }
    const doc = be.parseBusinessHistory(JSON.stringify({
      v: 1,
      years: { 2026: { accepted: JSON.parse('{"__proto__":{"items":["x"],"valuePaise":1},"constructor":{"items":["y"],"valuePaise":1}}') } },
    }));
    assert.deepEqual(Object.keys(doc.years), []);
  });

  it('BE and FE parse/select identically', () => {
    assert.deepEqual(be.encodeClientHistory(RAW), fe.encodeClientHistory(RAW));
    const doc = fe.encodeClientHistory(RAW);
    for (const mod of [be, fe]) {
      assert.equal(mod.formatBusinessValue(0), '₹0.00');
      assert.equal(mod.formatBusinessValue(612000), '₹6,120.00');
      assert.equal(mod.formatBusinessValue(446156994), '₹44,61,569.94');
      assert.equal(mod.formatBusinessValue(1000000000), '₹1,00,00,000.00');
    }
  });
});

describe('business history — detail-only persistence and read-only drawer', () => {
  it('DETAIL_COLUMNS reads it; list and patch can never touch it', () => {
    const list = STORE.slice(STORE.indexOf('const LIST_COLUMNS'), STORE.indexOf('const DETAIL_COLUMNS'));
    const detail = STORE.slice(STORE.indexOf('const DETAIL_COLUMNS'), STORE.indexOf('const PATCH_COLUMNS'));
    const patch = STORE.slice(STORE.indexOf('const PATCH_COLUMNS'), STORE.indexOf('const PATCH_COLUMNS') + 1200);
    assert.ok(detail.includes('business_history'), 'the drawer read must select the column');
    assert.ok(!list.includes('business_history'), 'list rows must stay lean');
    assert.ok(!patch.includes('business_history'), 'the edit API must never overwrite history');
  });

  it('the detail parser serves businessHistory and blankCustomer has an empty one', () => {
    assert.match(PARSE, /businessHistory: parseBusinessHistory\(row\?\.business_history\)/);
    assert.match(TYPES_BE, /businessHistory: BusinessHistory/);
    assert.match(TYPES_FE, /businessHistory: BusinessHistory/);
    const promote = readFileSync(join(BACKEND_DIR, 'src', 'modules', 'field-reporting', 'promote.ts'), 'utf8');
    assert.match(promote, /businessHistory: emptyBusinessHistory\(\)/);
  });

  it('the section sits below Contact, renders detail inline, and has no inputs', () => {
    assert.ok(SECTIONS.includes('<BusinessHistorySection history={detail?.businessHistory} />'));
    const sectionAt = SECTIONS.indexOf('<BusinessHistorySection');
    const contactsAt = SECTIONS.indexOf('Additional contacts');
    assert.ok(sectionAt > 0 && sectionAt < contactsAt, 'history must sit between Contact and Additional contacts');
    assert.ok(!SECTION.includes('<input') && !SECTION.includes('<textarea') && !SECTION.includes('contentEditable'));
    assert.ok(!SECTION.includes('fetch('), 'components never fetch');
    for (const text of ['Business History', 'Accepted', 'Declined', 'emerald', 'business-history-detail', 'aria-expanded']) {
      assert.ok(SECTION.includes(text), 'section missing ' + text);
    }
    assert.ok(!SECTION.includes('<Modal'), 'the year-wise detail must live inside the section');
    assert.ok(SECTION.includes('No purchase or decline history in the tracked categories.'));
  });

  it('migration 0211 adds the exact TEXT column with the empty default', () => {
    assert.match(MIG_0211, /ALTER TABLE "core_customer" ADD COLUMN "business_history" TEXT NOT NULL DEFAULT '\{\}'/);
  });
});

describe('business history — Zoho-id recovery seed', () => {
  it('creates only the three absent accounts, never a duplicate id or exact name', () => {
    assert.ok(existsSync(RECOVERY_PATH), 'run the 0214 recovery seed');
    const sql = readFileSync(RECOVERY_PATH, 'utf8');
    assert.match(sql, /Scope: the 16 KYP clients with remarks/);
    assert.match(sql, /Zoho-id duplicates: 0\. Created: 3\. Existing under another id \/ name variant: 13/);
    assert.ok(!/^(DELETE|DROP|ALTER|CREATE)\b/im.test(sql), 'recovery must never delete, drop or alter');
    assert.ok(!/_backup_/.test(sql), 'recovery is not a book backup');
    const inserts = sql.match(/^INSERT OR IGNORE INTO "core_customer"/gm) ?? [];
    assert.equal(inserts.length, 3);
    for (const id of ['1584229000000525057', '1584229000007540005', '1584229000000566270']) {
      assert.ok(sql.includes("'" + id + "'"), 'missing created id ' + id);
    }
    assert.equal((sql.match(/WHERE NOT EXISTS \(SELECT 1 FROM "core_customer" WHERE "id" = '/g) ?? []).length, 3);
    assert.equal((sql.match(/OR lower\(trim\("companyName"\)\) = lower\(trim\('/g) ?? []).length, 3);
    assert.ok(!sql.includes("'1584229000000619592'"), 'the existing Kuber id must never be inserted');
  });

  it('appends remarks once and only fills empty histories', () => {
    const sql = readFileSync(RECOVERY_PATH, 'utf8');
    assert.equal((sql.match(/^UPDATE "core_customer" SET "notes" = CASE/gm) ?? []).length, 13);
    assert.equal((sql.match(/^UPDATE "core_customer" SET "business_history" = '/gm) ?? []).length, 2);
    assert.ok(sql.includes('WHEN INSTR("notes", '), 'remarks must use the no-duplicate append');
    assert.ok(sql.includes('ELSE "notes" || char(10) || char(10) || '), 'remarks append with a blank line');
    assert.ok(sql.includes("AND \"business_history\" = '{}';"), 'history fill is empty-only');
    assert.ok(!/SET "companyName"/.test(sql), 'existing names are never rewritten');
    assert.ok(!/SET "business_history" = '[^']+' WHERE "id" = '[^']+';/.test(sql), 'history is never overwritten');
  });
});

describe('business history — the generated seeds', () => {
  it('updates every matched client and never deletes/backs up', () => {
    assert.ok(existsSync(SEED_PATH), 'run scripts/build-business-history-seed.ts');
    const sql = readFileSync(SEED_PATH, 'utf8');
    assert.match(sql, /history clients 5932 · matched 5771 · updated 5623 · empty 148 · unmatched 161/);
    assert.ok(!/^(DELETE|DROP|ALTER|CREATE)\b/im.test(sql), 'the history seed must never delete, drop or alter');
    assert.ok(!/_backup_/.test(sql), 'the history seed is not a book backup');
    const updates = sql.match(/^UPDATE core_customer SET "business_history" = '/gm) ?? [];
    assert.equal(updates.length, 5623);
    assert.ok(updates.length > 5000);
    assert.match(sql, /WHERE "id" = '1584229000000291049';/);
  });

  it('copies KYP remarks into notes without overwriting or duplicating', () => {
    assert.ok(existsSync(REMARKS_PATH), 'run scripts/build-business-history-seed.ts --remarks');
    const sql = readFileSync(REMARKS_PATH, 'utf8');
    assert.match(sql, /remark clients 918 · updated 902 · unmatched 16/);
    assert.ok(!/^(DELETE|DROP|ALTER|CREATE)\b/im.test(sql), 'the remarks seed must never delete, drop or alter');
    assert.ok(!/_backup_/.test(sql), 'the remarks seed is not a book backup');
    assert.ok(!/SET "business_history"/.test(sql), 'the remarks seed never touches history');
    const updates = sql.match(/^UPDATE core_customer SET "notes" = CASE/gm) ?? [];
    assert.equal(updates.length, 902);
    assert.match(sql, /WHEN TRIM\(COALESCE\("notes", ''\)\) = '' THEN 'SENDING GOODS FOR REPAIRING'/);
    assert.match(sql, /WHEN INSTR\("notes", 'SENDING GOODS FOR REPAIRING'\) > 0 THEN "notes"/);
    assert.match(sql, /ELSE "notes" \|\| char\(10\) \|\| char\(10\) \|\|/);
    assert.match(sql, /WHERE "id" = '1584229000001471091';/);
  });
});
