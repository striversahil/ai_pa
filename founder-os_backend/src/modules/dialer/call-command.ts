// dialer/call-command.ts — one-shot call requests from Quotes to a paired phone.
// A command is valid for 2 minutes, supersedes older pending commands for the
// same agent, and is delivered once before the phone acknowledges it.
type Db = D1Database;

export interface CallCommandView {
  id: string;
  phone: string;
  name: string;
  customerId: string;
  quoteId: string;
  createdAt: string;
}

const COMMAND_TTL_MS = 2 * 60_000;

function phoneDigits(raw: unknown): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d : '';
}

function firstCustomerPhone(raw: unknown): string {
  try {
    const list = JSON.parse(String(raw ?? '[]'));
    if (Array.isArray(list)) {
      for (const item of list) {
        const phone = typeof item === 'string' ? item : item?.phone ?? item?.number ?? item?.value ?? '';
        if (phoneDigits(phone)) return String(phone).trim();
      }
    }
  } catch { /* malformed JSON — no phone */ }
  return '';
}

export class CallCommandError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function queueQuoteCall(
  db: Db, telecallerId: string, quoteId: string, now = Date.now(),
): Promise<{ command: CallCommandView; device: string }> {
  const id = String(quoteId ?? '').trim();
  if (!id) throw new CallCommandError('quoteId required', 400);
  const quote: any = await db.prepare(
    `SELECT id, clientName, contactPhone, customerId, status FROM core_quote WHERE id = ? LIMIT 1`,
  ).bind(id).first().catch(() => null);
  if (!quote) throw new CallCommandError('quotation not found', 404);
  let phone = String(quote.contactPhone ?? '').trim();
  let digits = phoneDigits(phone);
  if (!digits && quote.customerId) {
    const cust: any = await db.prepare(`SELECT phonesJson FROM core_customer WHERE id = ? LIMIT 1`)
      .bind(String(quote.customerId)).first().catch(() => null);
    const fallback = firstCustomerPhone(cust?.phonesJson);
    if (fallback) { phone = fallback; digits = phoneDigits(phone); }
  }
  if (!digits) throw new CallCommandError('Client has no callable phone number', 400);
  const device: any = await db.prepare(
    `SELECT id, deviceId, label FROM DeviceRegistration WHERE telecallerId = ? AND status = 'active' LIMIT 1`,
  ).bind(telecallerId).first().catch(() => null);
  if (!device) throw new CallCommandError('Pair your Auto Dialer phone first', 409);
  const nowIso = new Date(now).toISOString();
  const commandId = crypto.randomUUID();
  await db.batch([
    db.prepare(`UPDATE DialerCallCommand SET status='expired', updatedAt=? WHERE telecallerId=? AND status IN ('pending','delivered')`)
      .bind(nowIso, telecallerId),
    db.prepare(
      `INSERT INTO DialerCallCommand(id, telecallerId, deviceId, phone, name, customerId, quoteId, status, createdAt, updatedAt)
       VALUES(?,?,?,?,?,?,?,'pending',?,?)`,
    ).bind(commandId, telecallerId, String(device.deviceId ?? ''), phone, String(quote.clientName ?? ''),
      String(quote.customerId ?? ''), id, nowIso, nowIso),
  ]);
  return {
    command: {
      id: commandId, phone, name: String(quote.clientName ?? ''), customerId: String(quote.customerId ?? ''),
      quoteId: id, createdAt: nowIso,
    },
    device: String(device.label ?? device.deviceId ?? 'Auto Dialer phone'),
  };
}

export async function pullCallCommand(db: Db, telecallerId: string, now = Date.now()): Promise<CallCommandView | null> {
  const nowIso = new Date(now).toISOString();
  const cutoff = new Date(now - COMMAND_TTL_MS).toISOString();
  await db.prepare(
    `UPDATE DialerCallCommand SET status='expired', updatedAt=?
      WHERE telecallerId=? AND status IN ('pending','delivered') AND createdAt < ?`,
  ).bind(nowIso, telecallerId, cutoff).run().catch(() => null);
  const row: any = await db.prepare(
    `SELECT id, phone, name, customerId, quoteId, createdAt FROM DialerCallCommand
      WHERE telecallerId = ? AND status = 'pending' ORDER BY createdAt DESC LIMIT 1`,
  ).bind(telecallerId).first().catch(() => null);
  if (!row) return null;
  await db.prepare(
    `UPDATE DialerCallCommand SET status='delivered', deliveredAt=?, updatedAt=? WHERE id=? AND status='pending'`,
  ).bind(nowIso, nowIso, String(row.id)).run().catch(() => null);
  return {
    id: String(row.id), phone: String(row.phone ?? ''), name: String(row.name ?? ''),
    customerId: String(row.customerId ?? ''), quoteId: String(row.quoteId ?? ''), createdAt: String(row.createdAt ?? ''),
  };
}

export async function ackCallCommand(
  db: Db, telecallerId: string, id: string, ok: boolean, now = Date.now(),
): Promise<boolean> {
  const commandId = String(id ?? '').trim();
  if (!commandId) return false;
  const res: any = await db.prepare(
    `UPDATE DialerCallCommand SET status=?, consumedAt=?, updatedAt=?
      WHERE id=? AND telecallerId=? AND status IN ('pending','delivered')`,
  ).bind(ok ? 'consumed' : 'failed', new Date(now).toISOString(), new Date(now).toISOString(), commandId, telecallerId).run();
  return Number(res?.meta?.changes ?? 0) > 0;
}
