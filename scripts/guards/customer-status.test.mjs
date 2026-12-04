// customer-status.test.mjs — Guard: a client can be set Active / Inactive from
// the Customer Master drawer (2026-12-04, founder report: "I am unable to set a
// client as inactive in customer master").
//
// The transformed extract's `status` is the client's live/dead state (never a
// delete — Delete is blocked once estimates/orders exist and the row is
// tombstoned instead). It is editable by any appointed editor (not
// manager-only), persisted through the same allow-listed PATCH_COLUMNS path as
// every other drawer field, and the drawer renders a Client status picker in
// edit mode. The list's Status filter already reads the same column.
//
// Run: `node --test "scripts/guards/*.test.mjs"`
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, FRONTEND_SRC } from './_bundle.mjs';

const read = (p) => readFileSync(p, 'utf8');
const service = read(join(BACKEND_DIR, 'src/modules/master-data/service.ts'));
const store = read(join(BACKEND_DIR, 'src/modules/master-data/store.ts'));
const route = read(join(BACKEND_DIR, 'src/worker/routes/master-data.ts'));
const sections = read(join(FRONTEND_SRC, 'components/master-data/customer-drawer/Sections.tsx'));
const helpers = read(join(FRONTEND_SRC, 'components/master-data/customer-drawer/helpers.ts'));

describe('Customer Master status is editable in the drawer', () => {
  it('the drawer renders an Active / Inactive picker while editing', () => {
    assert.ok(sections.includes('label="Client status"'), 'drawer missing the Client status field');
    assert.match(sections, /<option value="Active">Active<\/option>/, 'missing Active option');
    assert.match(sections, /<option value="Inactive">Inactive<\/option>/, 'missing Inactive option');
    assert.ok(sections.includes('set("status", e.target.value)'), 'status picker must write the draft');
  });

  it('the draft carries status and submits it through the normal patch', () => {
    assert.ok(helpers.includes('"status"'), 'DRAFT_KEYS missing status');
    const fn = helpers.slice(helpers.indexOf('export function draftToPatch'));
    assert.ok(fn.includes('patch[key] = draft[key]'), 'status must ride the generic draft field loop');
  });

  it('the server allow-lists status and normalizes it to Active / Inactive', () => {
    assert.ok(store.includes("status: 'status'"), 'PATCH_COLUMNS missing status');
    assert.ok(service.includes("if ('status' in patch)"), 'sanitizePatch missing status');
    assert.ok(service.includes("s.startsWith('inactive') ? 'Inactive' : 'Active'"), 'status normalization drifted');
    assert.ok(!/MANAGER_ONLY_FIELDS = new Set\(\[[^\]]*status/.test(store), 'status must stay editable by appointed editors');
  });

  it('the save path is edit-gated and status edits never tombstone', () => {
    assert.match(route, /app\.patch\('\/api\/master-data\/customers\/:id'[\s\S]*?await requireEdit\(c\)/, 'PATCH must gate on requireEdit');
    const patch = service.slice(service.indexOf('function sanitizePatch'), service.indexOf('export interface Actor'));
    assert.ok(!patch.includes("'DELETED'"), 'sanitizePatch must never write the tombstone');
  });
});
