// crm-item-description.test.mjs — Guard: item descriptions are visible on
// both dispatch surfaces and editable in the client-confirmed amendment.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const bePure = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/modules/crm/scheduling-parts/pure.ts'))).href);
const feLife = await import(
  pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'crm/lifecycle.ts'), { alias: { '@': FRONTEND_SRC } })).href
);
const panel = readFileSync(join(FRONTEND_SRC, 'crm/OrderPanel.tsx'), 'utf8');
const cancel = readFileSync(join(FRONTEND_SRC, 'crm/CancelDialog.tsx'), 'utf8');
const soDoc = readFileSync(join(FRONTEND_SRC, 'core-quote/so-document.ts'), 'utf8');
const route = readFileSync(join(BACKEND_DIR, 'src/worker/routes/crm.ts'), 'utf8');
const parse = readFileSync(join(BACKEND_DIR, 'src/modules/crm/details-parse.ts'), 'utf8');
const store = readFileSync(join(BACKEND_DIR, 'src/modules/crm/store-parts/details-io.ts'), 'utf8');
const storeTypes = readFileSync(join(BACKEND_DIR, 'src/modules/crm/store-parts/details-commit.ts'), 'utf8');
const itemEditor = readFileSync(join(FRONTEND_SRC, 'components/core-quote/QuoteItemEditor.tsx'), 'utf8');
const adapter = readFileSync(join(FRONTEND_SRC, 'crm/item-adapter.ts'), 'utf8');
const soDetails = readFileSync(join(FRONTEND_SRC, 'crm/order-panel/EditDetails.tsx'), 'utf8');

describe('item description visibility + amendment', () => {
  it('effectiveDescription mirrors between backend and frontend', () => {
    const cases = [
      { description: 'MS plate', amendedDescription: null },
      { description: 'MS plate', amendedDescription: '  ' },
      { description: 'MS plate', amendedDescription: 'SS 304 plate' },
      { description: '', amendedDescription: 'added note' },
    ];
    for (const c of cases) {
      assert.equal(feLife.effectiveDescription(c), bePure.effectiveDescription(c));
    }
    assert.equal(bePure.effectiveDescription({ description: 'MS plate', amendedDescription: 'SS 304 plate' }), 'SS 304 plate');
  });

  it('validateAmend accepts description changes and rejects removal conflicts', () => {
    const items = [{ id: 'a', dispatchState: 'unscheduled', qty: 1, dispatchedQty: 0, name: 'Roller', description: 'old', amendedDescription: null }];
    const ok = bePure.validateAmend({ items, descriptionChanges: [{ itemId: 'a', description: 'new' }], reason: 'Client confirmed the description' });
    assert.equal(ok.ok, true);
    const conflict = bePure.validateAmend({ items, descriptionChanges: [{ itemId: 'a', description: 'new' }], removals: [{ itemId: 'a' }], reason: 'Client confirmed the change' });
    assert.equal(conflict.ok, false);
    const feOk = feLife.validateAmend({ items, descriptionChanges: [{ itemId: 'a', description: 'new' }], reason: 'Client confirmed the description' });
    assert.equal(feOk.ok, true);
    const feConflict = feLife.validateAmend({ items, descriptionChanges: [{ itemId: 'a', description: 'new' }], removals: [{ itemId: 'a' }], reason: 'Client confirmed the change' });
    assert.equal(feConflict.ok, false);
  });

  it('the route and store persist descriptionChanges + added descriptions', () => {
    assert.match(route, /parseDetailsBody\(body\)/);
    assert.match(parse, /descriptionChanges: arr\(body\?\.descriptionChanges\)/);
    assert.match(parse, /description: optStr\(e\?\.description\)/);
    assert.match(storeTypes, /descriptionChanges\?: AmendDescription\[\]/);
    assert.match(store, /data\.amendedDescription =/);
    assert.match(store, /Description "\$\{effectiveDescription\(lite\)\}" → "\$\{want\}"/);
    assert.match(store, /description: str\(a\.description\)/);
  });

  it('both dispatch surfaces show the description and allow editing it', () => {
    assert.match(panel, /effectiveDescription\(it\)/);
    assert.match(cancel, /effectiveDescription\(it\)/);
    // The editor itself is the SHARED quotation table, driven by the adapter.
    assert.match(itemEditor, /placeholder="Spec \/ description"/);
    assert.match(adapter, /descriptionChanges\.push/);
    assert.match(soDetails, /diffEditorItems/);
    assert.match(soDoc, /it\.amendedDescription \|\| it\.description/);
  });

  it('ships the amendedDescription column (mig 0270)', () => {
    const mig = readFileSync(join(BACKEND_DIR, 'migrations', '0270_crm_amend_description.sql'), 'utf8');
    assert.match(mig, /amendedDescription/);
  });
});
