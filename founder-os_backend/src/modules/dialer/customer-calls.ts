// ── Auto dialer ↔ Customer Master: the live account + the call-log thread ────
// `liveCall`: who an agent's paired phone is dialing right now (synced with the
// live state, app 1.2.7+), resolved to a Customer Master row so the agent's
// Founder OS opens that account while they talk.
// `callThread`: every dialer / phone call to one customer — matched by the
// queue's customer id OR any of the book's numbers (primary + secondary
// contacts) — with the disposition, remarks, agent, and which contact person
// (name · designation) the dialed number belongs to.
import { displayNameForEmail } from '../../shared/employee-name';
import { loadEmployeeNameIndex } from '../../shared/employee-name-store';
import { getConfig } from './queue';
import { last10, leadContacts, type LeadContact } from './pure';

type Db = D1Database;

/** Phone states during which the agent is working one lead. */
const ACTIVE = new Set(['dialing', 'on_call', 'manual', 'disposition', 'lead_time']);
/** A phone that stopped syncing this long ago is not "on a call" any more. */
const STALE_MS = 45 * 60_000;

export interface LiveCall {
  state: string;
  customerId: string;
  mobile: string;
  name: string;
  /** Changes per dial — the browser re-opens the account for a new call only. */
  callKey: string;
  at: string;
}

export interface ThreadCall {
  id: string;
  at: string;
  number: string;
  direction: string;
  status: string;
  durationSec: number;
  disposition: string;
  dispositionLabel: string;
  connected: boolean;
  remarks: string;
  callbackAt: string | null;
  agentName: string;
  manual: boolean;
  autoSaved: boolean;
  origin: string;
  /** 'payment' when the dial was a Business-outstanding follow-up, else 'lead'. */
  purpose: string;
  contactName: string;
  designation: string;
}

async function customerByNumber(db: Db, mobile: string): Promise<{ id: string; name: string } | null> {
  const key = last10(mobile);
  if (!key) return null;
  const row: any = await db.prepare(
    `SELECT id, companyName, displayName FROM core_customer
      WHERE phonesJson LIKE ? AND (status IS NULL OR status <> 'DELETED') LIMIT 1`,
  ).bind(`%${key}%`).first().catch(() => null);
  return row?.id ? { id: String(row.id), name: String(row.companyName || row.displayName || '') } : null;
}

/**
 * Apps before 1.2.7 report only the lead's NAME as the live detail. Resolve it
 * through the agent's own dialer queue (the row they are working) so their live
 * account opens without waiting for every phone to update.
 */
async function queueLeadByName(db: Db, telecallerId: string, name: string): Promise<{ customerId: string; mobile: string } | null> {
  const n = name.trim();
  if (!n) return null;
  const row: any = await db.prepare(
    `SELECT q.customerId, q.mobile FROM DialerQueue q LEFT JOIN core_customer c ON c.id = q.customerId
      WHERE q.telecallerId = ? AND (q.name = ? OR c.companyName = ?)
      ORDER BY q.updatedAt DESC LIMIT 1`,
  ).bind(telecallerId, n, n).first().catch(() => null);
  return row ? { customerId: String(row.customerId ?? ''), mobile: String(row.mobile ?? '') } : null;
}

export async function liveCall(db: Db, telecallerId: string): Promise<LiveCall | null> {
  const row: any = await db.prepare(
    `SELECT liveState, liveDetail, liveAt, liveCustomerId, liveMobile, liveCallKey FROM DeviceRegistration
      WHERE telecallerId = ? AND status = 'active' ORDER BY COALESCE(liveAt, '') DESC LIMIT 1`,
  ).bind(telecallerId).first().catch(() => null);
  const state = String(row?.liveState ?? '');
  if (!row || !ACTIVE.has(state)) return null;
  if (Date.now() - Date.parse(String(row.liveAt ?? '')) > STALE_MS) return null;
  let mobile = String(row.liveMobile ?? '');
  let customerId = String(row.liveCustomerId ?? '');
  let name = String(row.liveDetail ?? '');
  if (!customerId && !mobile) {
    const lead = await queueLeadByName(db, telecallerId, name);
    if (lead) { customerId = lead.customerId; mobile = lead.mobile; }
  }
  if (!customerId && mobile) {
    const hit = await customerByNumber(db, mobile);
    if (hit) { customerId = hit.id; name = hit.name || name; }
  }
  if (!customerId && !mobile) return null;
  return { state, customerId, mobile, name, callKey: String(row.liveCallKey ?? '') || `${customerId}|${mobile}`, at: String(row.liveAt ?? '') };
}

function contactFor(contacts: LeadContact[], number: string): LeadContact | null {
  const key = last10(number);
  return key ? contacts.find((c) => c.phones.some((p) => last10(p) === key)) ?? null : null;
}

export async function callThread(db: Db, customerId: string): Promise<{ contacts: LeadContact[]; calls: ThreadCall[] }> {
  const id = String(customerId ?? '').trim().slice(0, 64);
  if (!id) return { contacts: [], calls: [] };
  const c: any = await db.prepare(
    `SELECT contactPerson, designation, phonesJson, secondaryContactsJson FROM core_customer WHERE id = ? LIMIT 1`,
  ).bind(id).first().catch(() => null);
  const contacts = c ? leadContacts('', c.contactPerson, c.designation, c.phonesJson, c.secondaryContactsJson) : [];
  const keys = [...new Set(contacts.flatMap((x) => x.phones.map(last10)).filter(Boolean))].slice(0, 30);
  const forms = keys.flatMap((k) => [`+91${k}`, `91${k}`, k]);
  const where = forms.length ? `d.customerId = ? OR d.numberE164 IN (${forms.map(() => '?').join(',')})` : 'd.customerId = ?';
  const res: any = await db.prepare(
    `SELECT d.id, d.attemptAt, d.numberE164, d.direction, d.status, d.durationSec, d.disposition, d.remarks,
            d.callbackAt, d.manual, d.autoSaved, d.origin, d.purpose,
            coalesce(t.name, h.name) AS agentName, coalesce(t.email, h.loginEmail, h.email) AS agentEmail
       FROM DeviceCall d
       LEFT JOIN Telecaller t ON t.id = d.telecallerId
       LEFT JOIN HumanResourcesMember h ON h.id = d.telecallerId AND coalesce(h.deleted, 0) = 0
      WHERE ${where}
      ORDER BY d.attemptAt DESC LIMIT 200`,
  ).bind(id, ...forms).all().catch(() => ({ results: [] }));
  const [cfg, employees] = await Promise.all([getConfig(db), loadEmployeeNameIndex()]);
  const calls = ((res?.results ?? []) as any[]).map((r): ThreadCall => {
    const who = contactFor(contacts, String(r.numberE164 ?? ''));
    const d = cfg.dispositions.find((x) => x.key === r.disposition);
    const talk = Number(r.durationSec ?? 0);
    return {
      id: String(r.id),
      at: String(r.attemptAt ?? ''),
      number: String(r.numberE164 ?? ''),
      direction: String(r.direction ?? ''),
      status: String(r.status ?? ''),
      durationSec: talk,
      disposition: String(r.disposition ?? ''),
      dispositionLabel: d?.label ?? (r.disposition === 'NOT_DISPOSED' ? 'Not disposed' : String(r.disposition ?? '')),
      connected: !!d?.connected || (cfg.connectedMinSec > 0 && talk >= cfg.connectedMinSec),
      remarks: String(r.remarks ?? ''),
      callbackAt: r.callbackAt ? String(r.callbackAt) : null,
      agentName: displayNameForEmail(employees, r.agentEmail, String(r.agentName ?? '')),
      manual: !!r.manual,
      autoSaved: !!r.autoSaved,
      origin: String(r.origin ?? ''),
      purpose: String(r.purpose ?? 'lead') === 'payment' ? 'payment' : 'lead',
      contactName: who?.name ?? '',
      designation: who?.designation ?? '',
    };
  });
  return { contacts, calls };
}
