// modules/telecalling/self-roster.ts — signed-in user → Telecaller roster id.
//
// Moved verbatim from worker/routes/automations.ts#resolveSelfTelecaller so the
// lookup is reusable outside the Hono context (viewer + workspace scopers).
// Matching (pure) lives in ./self.ts#resolveRosterMatch:
//   1. exact email, 2. loose name prefix / unique short form, 3. null.
// On a miss it falls back to the enquiry "Lead by" rule
// (enquiries/agent-match.ts#pickCreatorRow) over the roster and then the HR
// register's sales seats: the `Telecaller` view exposes `email` only (often a
// comma list) while a seat signs in with its own `loginEmail`. Without it two
// paired dialer agents (2026-12-05) resolved to no roster row, so
// /api/dialer/me/live said `agent:false` and their live call account never
// opened anywhere in Founder OS.
import { prisma } from '../../shared/prisma';
import { resolveRosterMatch } from './self';
import { pickCreatorRow } from '../enquiries/agent-match';

export async function resolveSelfTelecallerId(me: any): Promise<string | null> {
  if (!me) return null;
  const tcs = await (prisma as any).telecaller.findMany({ where: { deleted: false, active: true } });
  if (tcs.length === 0) return null;
  const hit = resolveRosterMatch(tcs as any[], me as any);
  if (hit) return String((hit as any).id);
  const email = String(me?.user?.email ?? '');
  const name = String(me?.user?.name ?? '');
  const fromRoster = pickCreatorRow(tcs as any[], email, name);
  if (fromRoster) return fromRoster;
  // Register fallback — sales seats only, so a non-sales login never becomes an agent.
  const members = await (prisma as any).humanResourcesMember
    .findMany({ where: { deleted: false, active: true } })
    .catch(() => []);
  const seats = ((members as any[]) ?? []).filter((m) => m && m.salesType && !m.deleted && m.active !== false);
  const fromSeat = pickCreatorRow(seats, email, name);
  // The Telecaller view re-uses the employee id (mig 0177), so a seat id IS a roster id.
  return fromSeat && (tcs as any[]).some((t) => String(t.id) === fromSeat) ? fromSeat : null;
}

/** Note author label: the roster name when the viewer is sales staff (the
 *  Analyzer AI attributes notes by roster name), else the login's name /
 *  e-mail. Moved from worker/routes/estimate-comments.ts (2026-12-09) so the
 *  Quotation notes label authors the same way. */
export async function rosterAuthorName(me: any): Promise<string> {
  try {
    const id = await resolveSelfTelecallerId(me);
    if (id) {
      const row: any = await (prisma as any).telecaller.findUnique({ where: { id }, select: { name: true } });
      if (row?.name) return String(row.name);
    }
  } catch { /* fall back to the login identity */ }
  return String(me?.user?.name || me?.user?.email || 'Sales');
}

/**
 * Active roster rows (not soft-deleted, HR-active), region-match input for
 * crm/enquiries/telecalling viewer gates. One home for the
 * `telecaller.findMany({ where: { deleted: false } })` copies in
 * worker/routes/*. Order + optional select pass straight through.
 */
export async function listActiveTelecallers(prisma: any, select?: Record<string, boolean>): Promise<any[]> {
  return (prisma as any).telecaller.findMany({
    where: { deleted: false, active: true },
    orderBy: { order: 'asc' },
    ...(select ? { select } : {}),
  });
}
