// modules/dialer/roster.ts — who a dialer phone may be paired to, by id (D1).
//
// The Auto Dialer is NOT telecaller-only: the sales head runs their own phone
// to push and dial leads, so they must be pairable exactly like an agent. The
// /api/telecallers roster is the Telecaller VIEW over sales seats (mig 0177),
// and a sales head owns no sales seat — their row carries email/name only — so
// the view can never name them and the Controller offered no line for them
// (report 2026-12-07: "unable to pair sales-head phone number itself").
//
// One rule for every read that needs a person's NAME or REGION by id, so the
// live board, hourly report, call log, device list and pairing never disagree:
//   1. the sales seats that run a dialer (telecaller / team lead),
//   2. then the HR register — any employee row with that id (a sales head),
//      because id = roster id (mig 0177 re-pointed every history table).
// Lookup happens by id, never by listing the register: it is read on every
// board poll and the register is thousands of rows.
import { displayNameForEmail } from '../../shared/employee-name';
import { loadEmployeeNameIndex } from '../../shared/employee-name-store';
import type { DialerPerson } from './types';
import { isSalesHeadTitle, mergeDialerPeople } from './roster-pure';

export {
  DIALER_SEAT_TYPES, SALES_HEAD_TITLE_RE, isDialerSeatType, isSalesHeadTitle,
  dialerPersonMatches, mergeDialerPeople,
} from './roster-pure';

type Db = D1Database;

/** Every active Sales Head (a pairing destination with no sales seat). */
const HEADS_SQL =
  `SELECT id, name, email, loginEmail, characterName, useCharacterName, displayNameMode, designation FROM HumanResourcesMember
    WHERE coalesce(deleted, 0) = 0 AND coalesce(active, 1) = 1
      AND lower(trim(coalesce(designation, ''))) LIKE '%sales head%'`;

export async function listDialerPeople(db: Db): Promise<DialerPerson[]> {
  const [roster, heads, index] = await Promise.all([
    db.prepare('SELECT id, name, email, type, region FROM Telecaller WHERE coalesce(active, 1) = 1 ORDER BY name')
      .all().catch(() => ({ results: [] })),
    db.prepare(HEADS_SQL).all().catch(() => ({ results: [] })),
    loadEmployeeNameIndex().catch(() => new Map()),
  ]);
  return mergeDialerPeople((roster as any)?.results ?? [], (heads as any)?.results ?? [], index);
}

export interface DialerPersonQuery {
  personById: (id: string) => Promise<DialerPerson | null>;
  listPeople: () => Promise<DialerPerson[]>;
}

/** Resolve ONE id to a person; the seat view answers seats, the register the rest. */
export function dialerPersonDirectory(db: Db): DialerPersonQuery {
  const cache = new Map<string, DialerPerson | null>();
  return {
    listPeople: () => listDialerPeople(db),
    personById: async (rawId) => {
      const id = String(rawId ?? '').trim();
      if (!id) return null;
      if (cache.has(id)) return cache.get(id) as DialerPerson | null;
      let person: DialerPerson | null = null;
      const seat: any = await db.prepare('SELECT id, name, email, type, region FROM Telecaller WHERE id = ? LIMIT 1')
        .bind(id).first().catch(() => null);
      if (seat) {
        person = { id: String(seat.id), name: String(seat.name ?? ''), region: String(seat.region ?? ''), type: String(seat.type ?? '') };
      } else {
        const emp: any = await db.prepare(
          'SELECT id, name, email, loginEmail, designation FROM HumanResourcesMember WHERE id = ? AND coalesce(deleted, 0) = 0 LIMIT 1',
        ).bind(id).first().catch(() => null);
        if (emp) {
          const index = await loadEmployeeNameIndex().catch(() => new Map());
          person = {
            id: String(emp.id),
            name: displayNameForEmail(index, emp.loginEmail || emp.email, String(emp.name ?? '')),
            region: '',
            // A sales head (no seat) signs in and dials like an agent; any other
            // employee id only resolves so history never prints a raw uuid.
            type: isSalesHeadTitle(String(emp.designation ?? '')) ? 'sales_head' : 'employee',
          };
        }
      }
      cache.set(id, person);
      return person;
    },
  };
}
