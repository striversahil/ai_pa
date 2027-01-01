// employee-display-name.test.mjs — Guard: one display-name rule everywhere.
//
// The HR register keeps the legal `name`. HR picks one dashboard display per
// employee (`displayNameMode`: legal | character | designation); character and
// designation render ALONE — never "Character (Legal)". Salary slips and
// statutory documents always use the legal name. Backend and frontend mirrors
// must agree, the migration must be additive, and the employee API must expose
// the fields.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bundleToFile, BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const be = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src/shared/employee-name.ts'))).href);
const fe = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'hr/display.ts'), { alias: { '@': FRONTEND_SRC } })).href);

const CASES = [
  { name: 'Rahul Singh', displayNameMode: 'legal' },
  { name: 'Rahul Singh', characterName: 'Iron Man', displayNameMode: 'character' },
  { name: 'Rahul Singh', characterName: '  Iron   Man  ', displayNameMode: 'character' },
  { name: 'Rahul Singh', characterName: 'Iron Man', displayNameMode: 'legal' },
  { name: 'Rahul Singh', designation: 'Sr. Sales Executive', displayNameMode: 'designation' },
  // Empty selected source falls back to the legal name, never to "".
  { name: 'Rahul Singh', characterName: '', displayNameMode: 'character' },
  { name: 'Rahul Singh', designation: '', displayNameMode: 'designation' },
  // Legacy rows without the mode column keep the old boolean behaviour.
  { name: 'Rahul Singh', characterName: 'Iron Man', useCharacterName: true },
  { name: 'Rahul Singh', characterName: 'Iron Man', useCharacterName: false },
  { name: 'Rahul Singh', characterName: 'rahul singh', displayNameMode: 'character' },
  { name: '', characterName: 'Iron Man', displayNameMode: 'character' },
  { name: null, characterName: null, displayNameMode: 'character' },
];

const EXPECTED = [
  'Rahul Singh',
  'Iron Man',
  'Iron Man',
  'Rahul Singh',
  'Sr. Sales Executive',
  'Rahul Singh',
  'Rahul Singh',
  'Iron Man',
  'Rahul Singh',
  'Rahul Singh',
  'Iron Man',
  '',
];

describe('employee display name', () => {
  it('renders the chosen source alone and falls back to legal', () => {
    CASES.forEach((row, i) => assert.equal(be.employeeDisplayName(row), EXPECTED[i], `case ${i}`));
  });

  it('character output never carries the legal name in brackets', () => {
    for (const row of CASES) {
      const out = be.employeeDisplayName(row);
      assert.doesNotMatch(out, /\(.*\)/, `no brackets: ${out}`);
      if (String(row.displayNameMode ?? '') === 'character' && row.characterName && String(row.characterName).trim() && row.name && String(row.name).trim()) {
        assert.ok(!out.toLowerCase().includes(String(row.name ?? '').toLowerCase()) || out.toLowerCase() === String(row.name ?? '').toLowerCase(), `no legal leak: ${out}`);
      }
    }
  });

  it('frontend mirror is byte-identical for every case', () => {
    for (const row of CASES) assert.equal(fe.employeeDisplayName(row), be.employeeDisplayName(row));
  });

  it('email resolution prefers loginEmail over the contact cell', () => {
    const index = be.buildEmployeeNameIndex([
      { name: 'Legal A', characterName: 'Hero A', displayNameMode: 'character', loginEmail: 'a@x.com', email: 'shared@x.com' },
      { name: 'Legal B', characterName: 'Hero B', displayNameMode: 'character', loginEmail: 'b@x.com', email: 'shared@x.com' },
    ]);
    assert.equal(be.displayNameForEmail(index, 'a@x.com', null), 'Hero A');
    assert.equal(be.displayNameForEmail(index, 'shared@x.com', null), 'Hero A');
  });

  it('migration 0240 adds the mode column and backfills without rewriting name', () => {
    const sql = readFileSync(join(BACKEND_DIR, 'migrations/0240_hr_display_name_mode.sql'), 'utf8');
    assert.match(sql, /ADD COLUMN "displayNameMode"/);
    assert.match(sql, /SET "displayNameMode" = 'character'/);
    assert.doesNotMatch(sql, /UPDATE\s+"HumanResourcesMember"\s+SET\s+"name"/i);
  });

  it('HR employee payload exposes the mode and computed display name', () => {
    const employees = readFileSync(join(BACKEND_DIR, 'src/automations/human-resources/employees.ts'), 'utf8');
    assert.match(employees, /displayNameMode/);
    assert.match(employees, /displayName: employeeDisplayName/);
  });

  it('salary slips keep the legal name, never the display choice', () => {
    const payroll = readFileSync(join(BACKEND_DIR, 'src/automations/human-resources/payroll.ts'), 'utf8');
    assert.doesNotMatch(payroll, /displayName: employeeDisplayName\(member\)/);
    assert.match(payroll, /String\(member\.name \?\? ''\)/);
  });

  it('employeeLegalName always returns the legal Full name (HR dashboard rule) and mirrors', () => {
    for (const row of CASES) assert.equal(fe.employeeLegalName(row), be.employeeLegalName(row), `mirror case ${JSON.stringify(row)}`);
    assert.equal(be.employeeLegalName({ name: 'Rahul Singh', characterName: 'Iron Man', displayNameMode: 'character' }), 'Rahul Singh');
    assert.equal(be.employeeLegalName({ name: 'Rahul Singh', designation: 'Sr. Sales Executive', displayNameMode: 'designation' }), 'Rahul Singh');
    assert.equal(be.employeeLegalName({ name: '', characterName: 'Iron Man', displayNameMode: 'character' }), 'Iron Man');
    assert.equal(be.employeeLegalName(null), '');
  });

  it('legal lookup maps mirror display lookup keys (audit labels resolve to original names)', () => {
    const index = be.buildDisplayNameIndex([
      { name: 'Legal A', characterName: 'Hero A', displayNameMode: 'character', loginEmail: 'a@x.com', email: 'shared@x.com' },
      { name: 'Legal B', characterName: 'Hero B', displayNameMode: 'designation', designation: 'Sales Head', loginEmail: 'b@x.com', email: 'shared@x.com' },
    ], [{ id: 'u1', name: 'Auth A', email: 'a@x.com', displayName: 'Auth Display' }]);
    assert.equal(be.displayNameForLabel(index, 'Hero A'), 'Hero A');
    assert.equal(be.legalNameForLabel(index, 'Hero A'), 'Legal A');
    assert.equal(be.displayNameForLabel(index, 'a@x.com'), 'Hero A');
    assert.equal(be.legalNameForLabel(index, 'a@x.com'), 'Legal A');
  });
});
