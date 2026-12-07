// modules/dialer/roster-pure.ts — pairing roster rules (no DB import).
//
// Kept separate from roster.ts so the rule has a DB-free guard
// (scripts/guards/dialer-pairing-roster.test.mjs): the roster module also
// imports the employee-name store (Prisma) and cannot be bundled in tests.
//
// The Auto Dialer is NOT telecaller-only: the sales head runs their own phone
// to push and dial leads, so they must be pairable exactly like an agent. The
// /api/telecallers roster is the Telecaller VIEW over sales seats (mig 0177),
// and a sales head owns no sales seat — their row carries email/name only — so
// the view can never name them and the Controller offered no line for them
// (report 2026-12-07: "unable to pair sales-head phone number itself").
import { displayNameForEmail, type EmployeeNameFields } from '../../shared/employee-name';
import type { DialerPerson } from './types';

/** The only sales seats that run a dialer phone (field staff never do). */
export const DIALER_SEAT_TYPES = ['telecaller', 'team_lead'] as const;

/** A register title that owns no sales seat but still works a phone. */
export const SALES_HEAD_TITLE_RE = /\bsales\s*head\b/i;

export function isSalesHeadTitle(title: string): boolean {
  return SALES_HEAD_TITLE_RE.test(String(title ?? ''));
}

/** Phone seats = the roster rows of a dialer type. */
export function isDialerSeatType(type: string): boolean {
  return (DIALER_SEAT_TYPES as readonly string[]).includes(String(type ?? ''));
}

// A sales head is offered for EVERY region: they own the desk, not a region,
// and a region pick must never decide whether their phone can be paired.
export function dialerPersonMatches(person: DialerPerson, region: string): boolean {
  const want = String(region ?? '').trim();
  if (!want || person.type === 'sales_head') return true;
  return person.region === want;
}

/**
 * Pairing destinations: dialer seats, then every active Sales Head. A head
 * carries no seat, so the register query supplies them; a head who ALSO holds
 * a seat is already listed above and must not appear twice. Pure so the list
 * rule is guarded without a DB.
 */
export function mergeDialerPeople(
  rosterRows: any[], headRows: any[], index: Map<string, EmployeeNameFields>,
): DialerPerson[] {
  const people: DialerPerson[] = [];
  const seen = new Set<string>();
  for (const r of (Array.isArray(rosterRows) ? rosterRows : [])) {
    const type = String(r?.type ?? '');
    if (!isDialerSeatType(type)) continue;
    const person: DialerPerson = {
      id: String(r.id),
      name: displayNameForEmail(index, r.email, String(r.name ?? '')),
      region: String(r.region ?? ''),
      type,
    };
    people.push(person);
    seen.add(person.id);
  }
  for (const e of (Array.isArray(headRows) ? headRows : [])) {
    const id = String(e?.id ?? '');
    if (!id || seen.has(id)) continue; // a seated head already appears above
    people.push({
      id,
      name: displayNameForEmail(index, e.loginEmail || e.email, String(e.name ?? '')),
      region: '',
      type: 'sales_head',
    });
    seen.add(id);
  }
  people.sort((a, b) => a.name.localeCompare(b.name));
  return people;
}
