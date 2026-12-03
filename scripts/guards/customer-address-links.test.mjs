// customer-address-links.test.mjs — Guard: the four-address "same as" control
// (2026-12-03, transformed Customer Master).
//
// The extract carries shipping / billing / office / factory and no relation
// column, so a link is UI-only and derived from normalized equality:
//   text/whitespace/case/CRLF are ignored (normalizeAddressKey)
//   the first non-empty equal address wins (deriveAddressLinks)
//   a linked card renders its source text read-only (linkedAddressText)
// Saving still writes concrete strings — there is no API field for a link.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile } from './_bundle.mjs';

const FE = join(process.cwd(), 'founder-os_frontend', 'src');
const REL = ['components', 'master-data', 'customer-drawer', 'addresses.ts'];
const mod = await import(pathToFileURL(bundleToFile(join(FE, ...REL))).href);

describe('the four address cards carry a UI-only same-as link', () => {
  it('normalizes whitespace, case and CRLF before comparing', () => {
    assert.equal(mod.normalizeAddressKey('  Plot 1,  Indore '), mod.normalizeAddressKey('plot 1, indore'));
    assert.equal(mod.normalizeAddressKey('A\r\nB'), mod.normalizeAddressKey('a\nb'));
    assert.notEqual(mod.normalizeAddressKey('Plot 1'), mod.normalizeAddressKey('Plot 2'));
  });

  it('derives the link from equality; the first non-empty address wins; blanks never link', () => {
    const values = { shipping: 'Plot 1, Indore', billing: '  plot 1,  indore ', office: '', factory: '' };
    assert.deepEqual(mod.deriveAddressLinks(values), { billing: 'shipping' });
    const all = { shipping: '', billing: 'Same', office: 'same', factory: 'SAME' };
    assert.deepEqual(mod.deriveAddressLinks(all), { office: 'billing', factory: 'billing' });
    const blank = { shipping: '', billing: '  ', office: '', factory: '' };
    assert.deepEqual(mod.deriveAddressLinks(blank), {});
  });

  it('a linked card reads its source, an unlinked card reads nothing extra', () => {
    const links = { billing: 'shipping' };
    const values = { shipping: 'Plot 1, Indore', billing: 'Plot 1, Indore', office: 'O', factory: 'F' };
    assert.equal(mod.linkedAddressText('billing', links, values), 'Plot 1, Indore');
    assert.equal(mod.linkedAddressText('office', links, values), '');
    assert.deepEqual(mod.ADDRESS_KEYS, ['shipping', 'billing', 'office', 'factory']);
    for (const key of mod.ADDRESS_KEYS) {
      assert.equal(mod.ADDRESS_FIELDS[key].endsWith('Address'), true, `missing Draft field for ${key}`);
      assert.equal(typeof mod.ADDRESS_LABELS[key], 'string');
    }
  });
});
