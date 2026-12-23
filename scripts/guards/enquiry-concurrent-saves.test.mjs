// enquiry-concurrent-saves — two people on one enquiry never lose each other's
// work (2026-12-23). Runs the real save path and D1 store against SQLite.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile, bundleWorkerToFile } from './_bundle.mjs';
import { insertRow, sqliteD1 } from './_sqlite-d1.mjs';

const SRC = join(BACKEND_DIR, 'src');
const m = await import(pathToFileURL(await bundleWorkerToFile([
  ['enquiryUpdate, enquiryAddRequirement', 'modules/enquiries/routes-parts/io.ts'],
  ['D1EnquiryStore', 'modules/enquiries/store-parts/io.ts'],
  ['stripMarginFields', 'modules/enquiries/scopes.ts'],
  ['mutateEnquiry, StaleWriteError', 'modules/enquiries/fresh-write.ts'],
  ['initD1', 'shared/prisma-d1.ts'],
])).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'enquiry', 'item-base.ts'))).href);

const boss = { user: { id: 'm', name: 'Boss', email: 'b@x' }, isRoot: true, isAdmin: true, scopes: ['admin'], roles: [] };
let sql, db, hooks, store;
const item = (name, over = {}) => ({ name, qty: '1', spec: `${name} spec`, media: [], rates: [], ...over });
const rate = (vendor, value) => ({ vendor, rate: value });

beforeEach(async () => {
  ({ sql, db, hooks } = sqliteD1(['Enquiry', 'EnquiryThread', 'EnquiryComment', 'Setting', 'core_log', 'core_quote']));
  m.initD1({ DB: db });
  store = new m.D1EnquiryStore(db);
  insertRow(sql, 'Enquiry', {
    id: 'e1', enquiryNumber: 'E1', clientCompany: 'Acme', title: '', status: 'new', rateStatus: 'rates_received',
    createdAt: '2026-12-20T05:00:00.000Z', updatedAt: '2026-12-20T05:00:00.000Z',
    items: JSON.stringify([
      item('Belt', { rates: [rate('V1', 100)] }), item('Roller', { rates: [rate('V2', 200)] }), item('Pulley', { rates: [rate('V3', 300)] }),
    ]),
  });
});
const read = async () => (await store.getEnquiry('e1')).items;
/** A screen's save: the rows it started from, and what it made of them. */
const save = (from, change, extra = {}) =>
  m.enquiryUpdate(store, boss, 'e1', { items: change(structuredClone(from)), itemBase: fe.itemBase(from), surface: 'management', ...extra });
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 300));
const thread = (id, itemIndex) => sql.prepare(`INSERT INTO EnquiryThread (id, enquiryId, itemIndex, itemName, channel, status, openedBy, waitingOn, createdAt, updatedAt)
  VALUES (?, 'e1', ?, '', 'sales', 'open', 'sales', 'management', '', '')`).run(id, itemIndex);
const slot = (id) => sql.prepare('SELECT itemIndex, status FROM EnquiryThread WHERE id = ?').get(id);

describe('two saves from the same starting point', () => {
  it('edits to different items both survive', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => { xs[0].spec = 'belt by A'; return xs; }));
    ok(await save(seen, (xs) => { xs[1].spec = 'roller by B'; return xs; }));
    assert.deepEqual((await read()).map((x) => x.spec), ['belt by A', 'roller by B', 'Pulley spec']);
  });

  it('a quote and a photo added meanwhile stay on a stale save', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => { xs[0].rates.push(rate('V9', 90)); xs[0].media = [{ type: 'image', url: '/f/1' }]; return xs; }));
    ok(await save(seen, (xs) => { xs[0].qty = '5'; return xs; }));
    const [belt] = await read();
    assert.equal(belt.qty, '5');
    assert.deepEqual(belt.rates.map((r) => r.vendor), ['V1', 'V9']);
    assert.equal(belt.media.length, 1);
  });

  it('a quote removed meanwhile does not come back', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => { xs[0].rates = []; xs[0].removedRates = ['V1|100']; return xs; }));
    ok(await save(seen, (xs) => { xs[0].qty = '5'; return xs; }));
    assert.equal((await read())[0].rates?.length ?? 0, 0);
  });

  it('an item added meanwhile is not erased, a new one is not dropped', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => [...xs, item('Gear')]));
    ok(await save(seen, (xs) => [...xs, item('Chain')]));
    assert.deepEqual((await read()).map((x) => x.name).sort(), ['Belt', 'Chain', 'Gear', 'Pulley', 'Roller']);
  });

  it('the same field changed by both is refused, naming the item, and nothing is written', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => { xs[0].spec = 'by A'; return xs; }));
    const r = await save(seen, (xs) => { xs[0].spec = 'by B'; xs[1].qty = '9'; return xs; });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /specification of "Belt"/);
    assert.equal(fe.saveError(r.body, 'x').lineIds[0], seen[0].lineId);
    const now = await read();
    assert.equal(now[0].spec, 'by A');
    assert.equal(now[1].qty, '1');
  });

  it('two different final prices for one item are refused', async () => {
    const seen = await read();
    const price = (v) => (xs) => { Object.assign(xs[0], { selectedVendor: 'V1', selectedRateIdx: 0, markup: v - 100, finalRate: v }); return xs; };
    ok(await save(seen, price(150)));
    assert.equal((await save(seen, price(170))).status, 409);
    assert.equal((await read())[0].finalRate, 150);
  });

  it('an edit box that was open during a refresh still counts as a clash', async () => {
    const opened = await read();
    ok(await save(opened, (xs) => { xs[0].spec = 'by A'; return xs; }));
    const fresh = await read();
    const { items, base } = fe.splitEditedFrom(fresh.map((x, i) => (i === 0 ? { ...x, spec: 'by B', editedFrom: { spec: 'Belt spec' } } : x)), fresh);
    assert.equal(items[0].editedFrom, undefined);
    const r = await m.enquiryUpdate(store, boss, 'e1', { items, itemBase: fe.itemBase(base), surface: 'sales' });
    assert.equal(r.status, 409);
  });
});

describe('desks that see a cut-down copy', () => {
  const sales = { user: { id: 's', name: 'Agent', email: 's@x' }, isRoot: false, isAdmin: false, scopes: ['sales-dashboard'], roles: [] };
  const decide = async () => ok(await save(await read(), (xs) => {
    Object.assign(xs[0], { selectedVendor: 'V1', selectedRateIdx: 0, markup: 50, finalRate: 150 }); return xs;
  }));

  it('a Sales edit never wipes the vendor, markup or price it cannot see', async () => {
    await decide();
    const seen = m.stripMarginFields(await store.getEnquiry('e1')).items;
    ok(await m.enquiryUpdate(store, sales, 'e1', {
      items: seen.map((x, i) => (i === 1 ? { ...x, qty: '8' } : x)), itemBase: fe.itemBase(seen), surface: 'sales',
    }));
    const now = await read();
    assert.equal(now[1].qty, '8');
    assert.deepEqual([now[0].selectedVendor, now[0].markup, now[0].finalRate, now[0].rates[0].vendor], ['V1', 50, 150, 'V1']);
    assert.deepEqual(now.map((x) => x.rates[0].rate), [100, 200, 300]);
  });

  it('a Procurement quote lands beside a price set meanwhile', async () => {
    const seen = await read();
    await decide();
    ok(await m.enquiryUpdate(store, sales, 'e1', {
      items: seen.map((x, i) => (i === 0 ? { ...x, rates: [...x.rates, rate('V5', 95)] } : x)), itemBase: fe.itemBase(seen), surface: 'procurement',
    }));
    const [belt] = await read();
    assert.deepEqual(belt.rates.map((r) => r.vendor), ['V1', 'V5']);
    assert.equal(belt.finalRate, 150);
  });
});

describe('removing and moving items', () => {
  it('removing the first item keeps every rate and query on its own item', async () => {
    thread('q-belt', 0); thread('q-roller', 1); thread('q-pulley', 2);
    ok(await save(await read(), (xs) => xs.slice(1)));
    assert.deepEqual((await read()).map((x) => [x.name, x.rates[0].vendor]), [['Roller', 'V2'], ['Pulley', 'V3']]);
    assert.deepEqual({ ...slot('q-belt') }, { itemIndex: -1, status: 'resolved' });
    assert.deepEqual({ ...slot('q-roller') }, { itemIndex: 0, status: 'open' });
    assert.deepEqual({ ...slot('q-pulley') }, { itemIndex: 1, status: 'open' });
  });

  it('a stale save after the removal does not shift or restore anything', async () => {
    const seen = await read();
    ok(await save(seen, (xs) => xs.slice(1)));
    ok(await save(seen, (xs) => { xs[2].qty = '7'; return xs; }));
    assert.deepEqual((await read()).map((x) => [x.name, x.qty, x.rates[0].vendor]), [['Roller', '1', 'V2'], ['Pulley', '7', 'V3']]);
  });

  it('a tab from before this release cannot erase an item it never mentions', async () => {
    const old = (await read()).slice(0, 2).map(({ lineId, ...x }) => x);
    ok(await m.enquiryUpdate(store, boss, 'e1', { items: old, surface: 'management' }));
    assert.equal((await read()).length, 3);
  });

  it('ids are permanent and never shared by a copied item', async () => {
    const before = await read();
    ok(await save(before, (xs) => [xs[0], { ...xs[0] }, xs[1], xs[2]]));
    const ids = (await read()).map((x) => x.lineId);
    assert.equal(new Set(ids).size, ids.length);
    for (const x of before) assert.ok(ids.includes(x.lineId));
  });
});

describe('saves landing at the same instant', () => {
  /** Slip `other` in just before the first write of the next save. */
  const slipIn = (other) => {
    hooks.before = async (q) => { if (/^UPDATE Enquiry SET/.test(q)) { hooks.before = null; await other(); } };
  };

  it('the later one is redone on the new version', async () => {
    const seen = await read();
    slipIn(async () => ok(await save(seen, (xs) => { xs[1].rates.push(rate('V8', 80)); return xs; })));
    ok(await save(seen, (xs) => { xs[0].qty = '4'; return xs; }));
    const now = await read();
    assert.equal(now[0].qty, '4');
    assert.deepEqual(now[1].rates.map((r) => r.vendor), ['V2', 'V8']);
  });

  it('an AI write keeps a rate saved while it was thinking', async () => {
    const seen = await read();
    slipIn(async () => ok(await save(seen, (xs) => { xs[0].rates.push(rate('V7', 70)); return xs; })));
    await m.mutateEnquiry(store, 'e1', (row) => ({ items: row.items.map((it) => ({ ...it, category: 'Belts' })) }));
    const [belt] = await read();
    assert.equal(belt.category, 'Belts');
    assert.equal(belt.rates.length, 2);
  });

  it('a field save does not put back the columns it did not change', async () => {
    slipIn(async () => { sql.prepare(`UPDATE Enquiry SET contactPhone = '99' WHERE id = 'e1'`).run(); });
    await store.updateEnquiry('e1', { priority: 'high' });
    assert.equal((await store.getEnquiry('e1')).contactPhone, '99');
  });

  it('a stale version is refused, never silently written', async () => {
    const old = (await store.getEnquiry('e1')).updatedAt;
    await store.updateEnquiry('e1', { priority: 'high' });
    await assert.rejects(store.updateEnquiry('e1', { priority: 'low' }, { expect: old }), m.StaleWriteError);
  });

  it('a failed write reaches the caller', async () => {
    hooks.failOn = /^UPDATE Enquiry SET/;
    await assert.rejects(save(await read(), (xs) => xs));
  });

  it('daily numbers never repeat', async () => {
    const now = new Date('2026-12-23T06:00:00Z');
    const got = await Promise.all(Array.from({ length: 20 }, () => store.allocateDailyNo(now)));
    assert.equal(new Set(got).size, 20);
    hooks.failOn = null;
  });
});

describe('new code keeps the rule', () => {
  const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    (e.isDirectory() ? files(join(dir, e.name)) : /\.ts$/.test(e.name) ? [join(dir, e.name)] : []));
  const code = [...files(join(SRC, 'modules')), ...files(join(SRC, 'worker')), ...files(join(SRC, 'automations'))]
    .map((f) => [f.slice(SRC.length + 1).replace(/\\/g, '/'), readFileSync(f, 'utf8')]);

  it('enquiry and quotation saves are never swallowed', () => {
    const bad = /(updateEnquiry|createEnquiry|mutateEnquiry|allocateDailyNo|commitQuote|acceptQuote)\([^;]*?\)\s*\.catch\(\(\) =>/;
    for (const [f, src] of code) assert.doesNotMatch(src, bad, `${f} ignores a failed save`);
  });

  it('items are written only through the version-checked helpers', () => {
    const allowed = ['modules/enquiries/fresh-write.ts', 'modules/enquiries/routes-parts/io.ts'];
    for (const [f, src] of code) {
      if (!allowed.includes(f)) assert.doesNotMatch(src, /store\.updateEnquiry\(/, `${f}: use mutateEnquiry() or enquiryUpdate()`);
    }
  });

  it('every screen that saves items says what it started from', () => {
    const hook = readFileSync(join(FRONTEND_SRC, 'hooks/useEnquiryData.ts'), 'utf8');
    assert.match(hook, /\{ items, itemBase: itemBase\(startedFrom\)/);
    assert.match(readFileSync(join(FRONTEND_SRC, 'components/ManagementReview.tsx'), 'utf8'), /itemBase: itemBase\(itemsFrom\)/);
    assert.match(readFileSync(join(FRONTEND_SRC, 'components/ManagementRatesPanel.tsx'), 'utf8'), /useDraftsFollowLines\(enquiry\.id, baseItems/);
  });
});
