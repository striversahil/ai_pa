// customer-record-workspace.test.mjs — Guard the Customer Master record
// workspace (2026-12-06): a wide, accessible drawer with one call/read surface
// at the top and the telecaller's working order below it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC } from './_bundle.mjs';

const read = (...parts) => readFileSync(join(FRONTEND_SRC, ...parts), 'utf8');
const DRAWER = read('components', 'master-data', 'CustomerDrawer.tsx');
const HERO = read('components', 'master-data', 'customer-drawer', 'RecordHero.tsx');
const SECTIONS = read('components', 'master-data', 'customer-drawer', 'Sections.tsx');
const UI = read('components', 'master-data', 'ui.tsx');
const CSS = readFileSync(join(FRONTEND_SRC, 'app', 'globals.css'), 'utf8');

describe('customer record workspace — accessible drawer and hero', () => {
  it('the drawer names itself, traps focus, closes on Escape and restores focus', () => {
    assert.match(UI, /role="dialog"/);
    assert.match(UI, /aria-modal="true"/);
    assert.match(UI, /aria-labelledby={labelledBy}/);
    assert.match(UI, /document.activeElement === panelRef.current/);
    assert.ok(UI.includes('restoreRef.current?.focus'));
    assert.match(UI, /event.key === "Escape"/);
    assert.match(UI, /max-w-6xl/);
    assert.match(UI, /document.body.style.overflow = "hidden"/);
    assert.match(CSS, /@keyframes record-drawer-in/);
    assert.match(CSS, /@keyframes record-backdrop-in/);
  });

  it('CustomerDrawer owns the page and keeps the field-report mount', () => {
    assert.match(DRAWER, /<RecordHero/);
    assert.match(DRAWER, /labelledBy={titleId}/);
    assert.match(DRAWER, /closeOnEscape={!confirmDelete}/);
    assert.match(DRAWER, /aria-live="polite"/);
    assert.ok(DRAWER.includes('<FieldReportsCard customerId={detail.id} />'));
    assert.ok(!DRAWER.includes('<Modal'), 'the record stays in the drawer shell');
    assert.ok(!DRAWER.includes('fetch('), 'components never fetch');
  });

  it('the hero carries the call, copy and email actions', () => {
    assert.match(HERO, /telHref\(primaryPhone\)/);
    assert.match(HERO, /onCopyPhone\(primaryPhone\)/);
    assert.match(HERO, /aria-label="Copy primary phone number"/);
    assert.match(HERO, /mailto:/);
    assert.match(HERO, /No phone number on file/);
    assert.match(HERO, /Ask for/);
    assert.ok(!HERO.includes('<input') && !HERO.includes('fetch('));
  });

  it('sections follow the telecaller working order', () => {
    const order = [
      '<PrimaryContactSection',
      '<BusinessHistorySection',
      'title="Notes"',
      '<CustomerCallLog',
      '<AdditionalContactsSection',
      '<AddressesSection',
      '<LocationTaxSection',
      '<ExtraFields',
    ];
    const positions = order.map((token) => SECTIONS.indexOf(token));
    for (let i = 0; i < positions.length; i += 1) {
      assert.ok(positions[i] > 0, 'missing section ' + order[i]);
      if (i > 0) assert.ok(positions[i] > positions[i - 1], order[i] + ' must follow ' + order[i - 1]);
    }
    assert.ok(SECTIONS.indexOf('<FieldReportsCard') === -1, 'field reports mount once, from the drawer');
    assert.ok(SECTIONS.includes('Client status') && SECTIONS.includes('set("status", e.target.value)'));
  });
});
