// dialer-pairing-roster.test.mjs — Guard: a SALES HEAD can pair their own phone.
//
// Regression this locks (founder report 2026-12-07: "unable to pair sales-head
// phone number itself"): the pairing picker and the approve gate both read the
// `Telecaller` view, which only exposes sales seats (`salesType <> ''`). A sales
// head's HR row has NO salesType, so the Controller's picker simply had no line
// for them (Muskan Rathore / Sales4 Bui could never be chosen) and the backend
// would have refused the id anyway. The Auto Dialer is not telecaller-only: the
// sales head pushes and dials leads from their own phone.
//
// The fix is structural, so the guard pins every half of it:
//   · one directory (modules/dialer/roster.ts) lists seats AND sales heads;
//   · the approve gate accepts a sales head employee, never a random employee;
//   · the pair modal no longer reads the sales-seat-only roster payload;
//   · the board/report/call-log never print a raw employee uuid for a head;
//   · Customer push can target a head too (a paired phone with no queue is
//     still only half a destination).
//
// Run: `node --test "scripts/guards/*.test.mjs"` or `node scripts/guards/dialer-pairing-roster.test.mjs`
// Exit: 0 = invariant holds, 1 = regression.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKEND_DIR, REPO_ROOT, bundleToFile } from './_bundle.mjs';

const roster = await import(bundleToFile(join(BACKEND_DIR, 'src', 'modules', 'dialer', 'roster-pure.ts')));
const { mergeDialerPeople, isDialerSeatType, isSalesHeadTitle, dialerPersonMatches } = roster;

const read = (rel) => readFileSync(join(REPO_ROOT, rel), 'utf8');
const FE = join('founder-os_frontend', 'src');
const BE = join('founder-os_backend', 'src');

// Live shape: the roster view (seats only) + the register (a head owns no seat).
const seats = [
  { id: 'emp-raja', name: 'Raja', email: 'sales.region.1.01@gmail.com', type: 'telecaller', region: 'R1' },
  { id: 'emp-anand', name: 'Anand Sharma', email: 'millingworlddpg@gmail.com', type: 'team_lead', region: 'R2' },
  { id: 'emp-field', name: 'Amit Field', email: 'field@x.com', type: 'field_staff', region: 'R1' },
];
const heads = [{ id: 'a0cea870-88dc-4592-bf0c-3c000f94af8c', name: 'Muskan Rathore', email: 'sales4bui@gmail.com', loginEmail: 'sales4bui@gmail.com' }];

describe('dialer pairing roster: seats AND sales heads', () => {
  it('a sales head is offered even though they own no sales seat', () => {
    const people = mergeDialerPeople(seats, heads, new Map());
    const head = people.find((p) => p.id === 'a0cea870-88dc-4592-bf0c-3c000f94af8c');
    assert.ok(head, 'sales head missing from the pairing list');
    assert.equal(head.name, 'Muskan Rathore');
    assert.equal(head.type, 'sales_head');
    assert.equal(head.region, '');
  });

  it('field staff and non-dialer seat types are never pairing destinations', () => {
    const ids = mergeDialerPeople(seats, heads, new Map()).map((p) => p.id);
    assert.ok(!ids.includes('emp-field'));
    assert.ok(ids.includes('emp-raja') && ids.includes('emp-anand'));
    assert.equal(isDialerSeatType('field_staff'), false);
    assert.equal(isDialerSeatType('telecaller'), true);
    assert.equal(isDialerSeatType('team_lead'), true);
  });

  it('a head is listed once, by display name, never duplicated by the seat', () => {
    const seated = [...seats, { id: heads[0].id, name: 'Muskan Rathore', email: 'sales4bui@gmail.com', type: 'team_lead', region: 'R2' }];
    const people = mergeDialerPeople(seated, heads, new Map());
    assert.equal(people.filter((p) => p.id === heads[0].id).length, 1);
    assert.equal(people.find((p) => p.id === heads[0].id).type, 'team_lead');
    const names = people.map((p) => p.name);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b)));
  });

  it('a head covers every region, a seat only its own', () => {
    const people = mergeDialerPeople(seats, heads, new Map());
    const head = people.find((p) => p.type === 'sales_head');
    const raja = people.find((p) => p.id === 'emp-raja');
    assert.equal(dialerPersonMatches(head, 'R3'), true);
    assert.equal(dialerPersonMatches(head, ''), true);
    assert.equal(dialerPersonMatches(raja, 'R1'), true);
    assert.equal(dialerPersonMatches(raja, 'R2'), false);
  });

  it('the register title rule matches the real designation', () => {
    assert.equal(isSalesHeadTitle('Sales Head'), true);
    assert.equal(isSalesHeadTitle('  sales head  '), true);
    assert.equal(isSalesHeadTitle('Telecaller'), false);
    assert.equal(isSalesHeadTitle('HR Manager'), false);
  });
});

describe('the approve gate accepts a sales head, not a bystander', () => {
  const store = read(join(BE, 'modules', 'device-calls', 'store.ts'));
  it('findActiveAgent falls back to the HR register', () => {
    const fn = store.slice(store.indexOf('export async function findActiveAgent'));
    assert.match(fn.slice(0, 900), /HumanResourcesMember/);
  });
  it('the fallback is a sales head and skips deleted/inactive people', () => {
    const fn = store.slice(store.indexOf('export async function findActiveAgent'));
    const body = fn.slice(0, 900);
    assert.match(body, /sales head/);
    assert.match(body, /deleted/);
    assert.match(body, /active/);
  });
  it('the pairing name lookup also survives a manager id', () => {
    const fn = store.slice(store.indexOf('export async function findAgentName'));
    assert.match(fn.slice(0, 600), /HumanResourcesMember/);
  });
});

describe('one directory feeds every name a head appears under', () => {
  const report = read(join(BE, 'modules', 'dialer', 'report.ts'));
  const calls = read(join(BE, 'modules', 'dialer', 'customer-calls.ts'));
  it('the live board and report read names from the directory, never a Telecaller join', () => {
    assert.match(report, /dialerPersonDirectory/);
    assert.ok(!/JOIN Telecaller/.test(report), 'a head-left-join Telecaller names their phone as a uuid');
  });
  it('the customer call thread falls back to the register name', () => {
    assert.match(calls, /coalesce\(t\.name, h\.name\)/);
  });
});

describe('the Controller picker no longer reads the sales-seat-only payload', () => {
  const section = read(join(FE, 'components', 'telecalling', 'auto-dialer', 'AutoDialerSection.tsx'));
  const panel = read(join(FE, 'components', 'SalesControllerPanel.tsx'));
  const api = read(join(FE, 'telecalling', 'dialer.ts'));
  it('the pair modal is fed by /api/dialer/pair-agents', () => {
    assert.match(api, /pairAgents:\s*\(\)\s*=>\s*call<\{ agents: PairAgent\[\] \}>\("\/api\/dialer\/pair-agents"\)/);
    assert.match(section, /dialerApi\.pairAgents/);
  });
  it('the seat-only rosterRows prop is gone from the dialer section', () => {
    assert.ok(!/rosterRows/.test(section), 'AutoDialerSection still lists /api/telecallers rows');
    assert.match(panel, /<AutoDialerSection \/>/);
  });
  it('the picker labels a sales head so the operator knows it is a manager', () => {
    const pair = read(join(FE, 'components', 'telecalling', 'auto-dialer', 'PairRequests.tsx'));
    assert.match(pair, /sales_head/);
  });
});

describe('a sales head is a Customer-push destination, not just a phone', () => {
  const rosterStore = read(join(BE, 'modules', 'customer-push', 'store-parts', 'roster.ts'));
  const service = read(join(BE, 'modules', 'customer-push', 'service.ts'));
  const fe = read(join(FE, 'telecalling', 'customer-push.ts'));
  it('the push roster lists heads from the register', () => {
    assert.match(rosterStore, /listDialerSalesHeads/);
    assert.match(rosterStore, /designation[^\n]*sales head/);
  });
  it('states + selection offer and accept a head as a full copy', () => {
    assert.match(service, /listDialerSalesHeads\(\)/);
    assert.match(service, /salesHeads/);
    assert.match(service, /teamLeads, \.\.\.salesHeads/);
  });
  it('the option labels the head instead of calling them a TL', () => {
    assert.match(fe, /salesHeads: CampaignAgent\[\]/);
    assert.match(fe, /tl\.kind === "sales_head" \? "Sales Head" : "TL"/);
  });
});

describe('a manager who pairs their own phone is the agent on it', () => {
  const route = read(join(BE, 'worker', 'routes', 'dialer.ts'));
  const pairing = read(join(BE, 'modules', 'dialer', 'pairing.ts'));
  it('the self resolver falls back to the paired sales head', () => {
    const fn = route.slice(route.indexOf('async function selfTelecaller'));
    assert.match(fn.slice(0, 900), /resolvePairedManagerId/);
  });
  it('only a head with an ACTIVE phone resolves to themselves', () => {
    const fn = pairing.slice(pairing.indexOf('export async function resolvePairedManagerId'));
    assert.match(fn.slice(0, 1200), /DeviceRegistration/);
    assert.match(fn.slice(0, 1200), /sales head/);
  });
});
