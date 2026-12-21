// enquiry-rate-unit.test.mjs - Guard: Management's sales-facing rate unit.
//
// Founder 2026-12-03: the unit shown with a shared/final rate is automatic
// today (the decided quote's own size), and Management had no way to
// overwrite it before sales reads it. It now works like the transferable
// note: Management-owned, text only, served with the rate; sales and
// procurement echoes can never change or wipe it.
//
// Run: node --test "scripts/guards/*.test.mjs"
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const { parseRateUnit, RATE_UNIT_MAX } = await import(
  bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'enquiries', 'parse.ts')),
);
const readBe = (p) => readFileSync(join(BACKEND_DIR, 'src', p), 'utf8');
const readFe = (p) => readFileSync(join(FRONTEND_SRC, p), 'utf8');

describe('rate unit text', () => {
  it('collapses whitespace and caps the length', () => {
    assert.equal(parseRateUnit('  kg   bag '), 'kg bag');
    assert.equal(parseRateUnit(''), undefined);
    assert.equal(parseRateUnit(null), undefined);
    assert.equal(parseRateUnit('x'.repeat(40)).length, RATE_UNIT_MAX);
  });
});

describe('one owner: Management', () => {
  const pure = readBe('modules/enquiries/update-parts/pure.ts');

  it('sales and procurement echoes follow the stored unit', () => {
    assert.match(pure, /base\.rateUnit = stored\.rateUnit/);
  });

  it('a privileged save is sanitized before it is stored', () => {
    assert.match(pure, /if \(privileged\) base\.rateUnit = parseRateUnit/);
  });

  it('the stored JSON keeps it (read-path allowlist)', () => {
    assert.match(readBe('modules/enquiries/parse.ts'), /rateUnit: parseRateUnit\(r\?\.rateUnit\)/);
    assert.match(readBe('modules/enquiries/store-parts/pure.ts'), /rateUnit: parseRateUnit\(r\?\.rateUnit\)/);
  });
});

describe('surfaces', () => {
  it('Management edits it with a note-style field', () => {
    const panel = readFe('components/ManagementRatesPanel.tsx');
    // Folded into the "Sent to sales with the rate" box (2026-12-07).
    assert.match(panel, /<SalesExtras[\s\S]*unit=\{rateUnits\[i\] \?\? \(it as any\)\.rateUnit \?\? ""\}/);
    assert.match(readFe('components/management-rates-panel/SalesExtras.tsx'), /Unit \(defaults to the quote&apos;s size\)/);
    assert.match(panel, /out as any\)\.rateUnit = rateUnits\[i\]/);
  });

  it('sales prints the override and keeps the size fallback', () => {
    const sales = readFe('components/SpecificationsSection.tsx');
    assert.match(sales, /\(it as any\)\.rateUnit/);
    assert.match(sales, /· Size: /);
  });

  it('the client normalizer carries it through', () => {
    assert.match(readFe('enquiry/normalize.ts'), /rateUnit: r\?\.rateUnit/);
    assert.match(readFileSync(join(FRONTEND_SRC, 'types', 'index.ts'), 'utf8'), /rateUnit\?: string/);
  });
});
