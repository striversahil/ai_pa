import { it } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bundleWorkerToFile, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';
import { join } from 'node:path';

const { comparePurchase, purchaseSQL, awaitingPurchase, computeSpecCheckResults, normalizeItemWrites, parseItems, canSeeProcurementRequests } = await import(await bundleWorkerToFile([
  ['comparePurchase, purchaseSQL, awaitingPurchase', 'modules/enquiries/purchase-prices.ts'],
  ['computeSpecCheckResults', 'modules/enquiries/spec-check-pure.ts'],
  ['normalizeItemWrites', 'modules/enquiries/update-parts/pure.ts'],
  ['parseItems', 'modules/enquiries/parse.ts'],
  ['canSeeProcurementRequests', 'modules/enquiries/scopes.ts'],
]));
const { asVendorQuote } = await import(bundleToFile(join(FRONTEND_SRC, 'enquiry/api.ts'), { alias: { '@': FRONTEND_SRC } }));
const product = { id: 'p', required: ['ply'], props: {
  ply: { type: 'integer', label: 'Ply' }, width: { type: 'number', label: 'Width (mm)' },
} };
const values = { ply: 4, width: 150 };
const item = { name: 'Belt', spec: '4 ply, 150 mm', qty: '2', productId: 'p', lineId: 'a', kypComplete: true, rates: [], specValues: values };

it('structured optional specs narrow the exact list; a cheaper partial/different quote cannot win', () => {
  const quote = { vendorName: 'Mill', pricePerUnit: 500, discountPercent: 10, specs: values, unit: 'm' };
  const { exact, similar } = comparePurchase(product, values, [
    { ...quote, pricePerUnit: 475, discountPercent: null, vendorName: 'Second' },
    { ...quote, pricePerUnit: 99, specs: { ...values, ply: 3 } },
    { ...quote, pricePerUnit: 55, specs: { ply: 4 } },
    { ...quote, pricePerUnit: 0 }, { ...quote, discountPercent: 100 },
    { ...quote, specs: { ply: '4', width: '150.0' } },
  ]);
  assert.deepEqual(exact.map(r => r.net), [450, 475]);
  assert.deepEqual(similar.map(r => r.differences), [['Ply: 3 (requested 4)'], ['Width (mm): not specified (requested 150)']]);
  const used = asVendorQuote(exact[0]);
  assert.equal(used.rate, 500);
  assert.equal(used.discountPercent, 10);
  assert.equal(used.vendor, 'Mill');
  assert.equal(used.size, 'm');
  assert.equal(used.finalRate, undefined);
  for (const unsafe of [undefined, {}, { width: 150 }, { ...values, unknown: 'x' }]) {
    assert.equal(comparePurchase(product, unsafe, [quote]).verified, false);
  }
});

it('SQL uses only active requested products and vendors and latest same-variant prices', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE ProductItem(id TEXT PRIMARY KEY, active INTEGER);
    CREATE TABLE Vendor(id TEXT PRIMARY KEY, name TEXT, vendorType TEXT, active INTEGER);
    CREATE TABLE VendorRate(id TEXT, productId TEXT, vendorId TEXT, attrValues TEXT, pricePerUnit REAL,
      discountPercent REAL, unit TEXT, moq TEXT, deliveryDays INTEGER, quotedAt TEXT, updatedAt TEXT, active INTEGER, attrKey TEXT);
    INSERT INTO ProductItem VALUES ('p',1),('q',1),('off',0);
    INSERT INTO Vendor VALUES ('v','Vendor A','Trader',1), ('off','Vendor B','Trader',0);`);
  const add = db.prepare(`INSERT INTO VendorRate VALUES (?,?,?,'{"ply":4}',?,0,'m',null,null,?,'',?,'ply=4')`);
  add.run('old','p','v',20,'2026-05-01',1);
  add.run('new','p','v',40,'2026-06-01',1);
  add.run('disabled','p','v',50,'2026-07-01',0);
  add.run('other','q','v',30,'2026-07-01',1);
  add.run('inactive','p','off',30,'2026-07-01',1);
  add.run('inactive-product','off','v',30,'2026-07-01',1);
  assert.deepEqual(db.prepare(purchaseSQL).all('["p","off"]').map(r => r.id), ['new']);
  db.close();
});

it('a complete flag alone cannot promote missing, ambiguous or misaligned AI values', () => {
  const extract = check => computeSpecCheckResults([check], [{ item, product, questions: [{ key:'ply', question:'Ply' }] }])[0];
  const valid = { index: 0, missing: [], values, unmapped: false };
  assert.deepEqual(extract(valid).specValues, values);
  for (const invalid of [{ index: 1 }, { unmapped: true }, { missing: [0] }, { values: { ply: 'maybe' } }]) {
    assert.equal(Object.keys(extract({ ...valid, ...invalid }).specValues ?? {}).length, 0);
  }
});

it('server-owned snapshots survive unrelated writes, expire on changes, and never create enquiry rates', () => {
  const [stored] = parseItems(JSON.stringify([item]));
  const write = change => normalizeItemWrites([{ ...stored, ...change }], { storedItems: [stored], surface: 'sales' })[0];
  assert.deepEqual(write({ specValues: { ply: 3 } }).specValues, values);
  assert.equal(write({ spec: '3 ply' }).specValues, undefined);
  assert.equal(write({ productId: 'q' }).specValues, undefined);
  assert.deepEqual(write({}).rates, []);
  assert.equal(awaitingPurchase(item), true);
  for (const patch of [{ kypComplete: false }, { internalRates: true }, { rateAvailable: true }, { notAvailable: true },
    { rates: [{ rate: 1 }] }, { loops: [{ kind: 'spec', status: 'open' }] }]) assert.equal(awaitingPurchase({ ...item, ...patch }), false);
  assert.equal(canSeeProcurementRequests({ scopes: ['telecalling'] }), false);
  for (const scope of ['enquiry-management', 'procurement']) assert.equal(canSeeProcurementRequests({ scopes: [scope] }), true);
});
