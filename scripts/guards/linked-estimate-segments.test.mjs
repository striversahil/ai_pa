// Exercise the actual Worker readers against D1 tables, including duplicate
// names with different types (EST-26120344, EST-26120352).
import { it } from 'node:test';
import assert from 'node:assert/strict';
import { bundleWorkerToFile } from './_bundle.mjs';
import { sqliteD1, insertRow } from './_sqlite-d1.mjs';

const m = await import(await bundleWorkerToFile([
  ['initD1', 'shared/prisma-d1.ts'],
  ['getEstimateClassifications, getEstimateSegments', 'modules/estimates/segments.ts'],
  ['resolveQuoteSegments', 'modules/core-quote/segments.ts'],
  ['invalidateDerivedEstimateCaches', 'shared/estimates-cache.ts'],
]));

it('linked accounts decide each conversion independently across Quotes, Analyzer and leaderboard', async () => {
  const { db, sql } = sqliteD1(['Estimate', 'EstimateDetail', 'core_quote', 'Enquiry', 'ClientLink',
    'core_customer', 'ClientTypeRule', 'ClientSegment', 'CacheGen']);
  m.initD1({ DB: db });
  const add = (table, fields) => insertRow(sql, table, fields);
  const ganesh = 'Ganesh Consumer Products Ltd';
  const jai = 'Jaibundelkhand Roller Flour Mill Private Limited';
  for (const [typeBase, segment] of [['Flour Mill', 'consumer'], ['Dealer', 'reseller'], ['Unspecified', '']]) {
    add('ClientTypeRule', { typeBase, segment });
  }
  for (const [id, companyName, region, type, second] of [
    ['empty', 'Ganesh Consumer Products Limited', '', 'Unspecified'],
    ['south', 'Ganesh Consumer Products Limited', 'R4', 'Flour Mill'],
    ['agra', ganesh, 'R2', 'Flour Mill'],
    ['unknown', jai, '', 'Unspecified'],
    ['tikamgarh', jai, 'R2', 'Flour Mill'],
    ['dealer', jai, 'R3', 'Flour Mill', 'Dealer'],
    ['old', 'Unique Historical Client', 'R1', 'Dealer'],
  ]) add('core_customer', { id, zohoCustomerId: `z-${id}`, companyName, displayName: companyName, region,
    customerTypeBase: type, customerTypesJson: JSON.stringify([type, second].filter(Boolean)), status: 'Active' });

  const quotes = [];
  for (const [id, customerId, clientName, zohoEstimateId = ''] of [
    ['344', 'agra', ganesh], ['352', 'tikamgarh', jai], ['other', 'dealer', jai],
    ['fresh', '', ganesh], ['pinned', 'agra', ganesh], ['zoho', 'agra', jai, 'zq-987'],
    ['missing', 'gone', 'Unique Historical Client'], ['unset', 'empty', 'Unique Historical Client'],
    ['unlinked', '', 'Unique Historical Client'],
  ]) {
    const q = { id, customerId, clientName, zohoEstimateId, quoteNo: `EST-${id}`, enquiryId: `enq-${id}` };
    quotes.push(q);
    add('core_quote', q);
    if (id !== 'fresh') add('Estimate', { estimateId: id === 'zoho' ? '987' : `cq:${id}`, customerName: clientName });
  }
  add('ClientLink', { kind: 'enquiry', refId: 'enq-fresh', customerId: 'agra', matchKind: 'picked' });
  add('ClientLink', { kind: 'estimate', refId: '987', customerId: 'dealer', matchKind: 'fuzzy' });
  add('ClientSegment', { clientKey: 'EST:cq:pinned', segment: 'reseller', matchKind: 'estimate' });
  for (const estimateId of ['past', 'picked', 'exact']) add('Estimate', { estimateId, customerName: 'Unique Historical Client' });
  add('ClientLink', { kind: 'estimate', refId: 'picked', customerId: 'agra', matchKind: 'picked' });
  add('ClientLink', { kind: 'estimate', refId: 'exact', customerId: 'dealer', matchKind: 'fuzzy' });
  add('EstimateDetail', { estimateId: 'exact', zohoCustomerId: 'z-agra' });

  const classes = await m.getEstimateClassifications();
  for (const id of ['cq:344', 'cq:352', 'cq:fresh', 'picked', '987', 'exact']) {
    assert.deepEqual(classes[id], { segment: 'consumer', source: 'auto', masterRegion: 'R2' }, id);
  }
  assert.equal(classes['cq:pinned'].source, 'manual');
  assert.equal(classes.past.segment, 'reseller');
  const analyzer = await m.getEstimateSegments();
  const chips = await m.resolveQuoteSegments(quotes);
  for (const [id, expected] of Object.entries({ 344: 'consumer', 352: 'consumer', other: 'reseller', fresh: 'consumer',
    pinned: 'reseller', zoho: 'consumer', missing: '', unset: '', unlinked: '' })) {
    assert.equal(chips.get(id), expected, id);
    assert.equal(analyzer[id === 'zoho' ? '987' : `cq:${id}`], expected, id);
  }
  const newlyCreated = { id: 'new', quoteNo: 'EST-NEW', customerId: 'agra', clientName: jai };
  add('core_quote', newlyCreated);
  assert.equal((await m.resolveQuoteSegments([newlyCreated])).get('new'), 'consumer');
  sql.exec("UPDATE core_quote SET customerId='dealer' WHERE id='352'");
  await m.invalidateDerivedEstimateCaches();
  assert.equal((await m.resolveQuoteSegments(quotes)).get('352'), 'reseller');
  sql.close();
});
