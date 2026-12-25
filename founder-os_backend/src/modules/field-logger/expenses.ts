// expenses.ts — Field Logger daily expenses + R2 receipts.
//
// One report per staffer per day: the phone submits (a re-submit updates the
// still-pending row), a reviewer approves or rejects with a note. Money is
// paise integers totaled on the server — the phone's total is display-only.
// Receipt bytes live in R2 (FIELD_RECEIPTS, private); D1 keeps metadata and a
// receipt is never deleted by an edit.
import { prisma } from '../../shared/prisma';
import { employeeDisplayName } from '../../shared/employee-name';
import { FieldError } from './pairing';
import { detectDistrictForMember } from './district-detect';
import { getFieldLocation } from './location';

export const EXPENSE_STATUSES = ['draft', 'pending', 'approved', 'rejected'] as const;
export const EXPENSE_HEADS = ['fares', 'hotel', 'meal'] as const;
export type ExpenseHead = (typeof EXPENSE_HEADS)[number];
export const EXPENSE_HEAD_LABELS: Record<ExpenseHead, string> = {
  fares: 'Fares', hotel: 'Hotel stay', meal: 'Outstation meal',
};

/** Server-side cap per head (₹10L): a typo'd extra zero fails loudly. */
const MAX_HEAD_PAISE = 100000000;
/** Receipts mirror the HR document locker: PDF/JPEG/PNG/WebP, 20 MB. */
const RECEIPT_MIMES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
};
const MAX_RECEIPT_BYTES = 20 * 1024 * 1024;

export interface ExpenseInput {
  day: string;
  fromPlace: string;
  toPlace: string;
  dealerName: string;
  fares?: unknown;
  localFares?: unknown;
  stationFares?: unknown;
  hotelStay?: unknown;
  outstationMeal?: unknown;
  lat?: unknown;
  lon?: unknown;
}

function rupeesToPaise(value: unknown, label: string): number {
  const num = Number(String(value ?? '').trim());
  if (!Number.isFinite(num) || num < 0) throw new FieldError(`${label} must be a non-negative amount`);
  const paise = Math.round(num * 100);
  if (paise > MAX_HEAD_PAISE) throw new FieldError(`${label} looks wrong — check the amount`);
  return paise;
}

function cleanDay(raw: unknown): string {
  const day = String(raw ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
    throw new FieldError('Pick the expense date');
  }
  if (day > new Date().toISOString().slice(0, 10)) throw new FieldError('Expenses cannot be dated in the future');
  return day;
}

function cleanText(raw: unknown, label: string, max: number): string {
  const text = String(raw ?? '').trim().slice(0, max);
  if (!text) throw new FieldError(`${label} is required`);
  return text;
}

export function expenseJson(row: any, receipts: any[] = []) {
  const faresPaise = Number(row.faresPaise ?? (Number(row.localPaise ?? 0) + Number(row.stationPaise ?? 0)));
  return {
    id: String(row.id), memberId: String(row.memberId), day: String(row.day),
    region: String(row.region ?? ''), city: String(row.city ?? ''),
    fromPlace: row.fromPlace ?? '', toPlace: row.toPlace ?? '', dealerName: row.dealerName ?? '',
    fares: faresPaise / 100,
    hotelStay: Number(row.hotelPaise ?? 0) / 100,
    outstationMeal: Number(row.mealPaise ?? 0) / 100,
    total: Number(row.totalPaise ?? 0) / 100,
    status: String(row.status ?? 'draft'),
    submittedAt: row.submittedAt ? String(row.submittedAt) : null,
    reviewedByName: row.reviewedByName ?? null,
    reviewedAt: row.reviewedAt ? String(row.reviewedAt) : null,
    reviewNote: row.reviewNote ?? null,
    receipts: receipts.map((r) => ({
      id: String(r.id), name: r.name ?? '', mime: r.mime ?? '', bytes: Number(r.bytes ?? 0),
      head: String(r.head ?? ''),
    })),
  };
}

function headAmountPaise(row: any, head: ExpenseHead): number {
  if (head === 'fares') return Number(row.faresPaise ?? (Number(row.localPaise ?? 0) + Number(row.stationPaise ?? 0)));
  if (head === 'hotel') return Number(row.hotelPaise ?? 0);
  return Number(row.mealPaise ?? 0);
}

async function resolveExpensePlace(
  db: any, member: any, posting: { region: string; city: string } | null, input: ExpenseInput,
): Promise<{ region: string; city: string }> {
  const hasCoord = input?.lat !== undefined && input?.lat !== null && String(input.lat).trim() !== ""
    && input?.lon !== undefined && input?.lon !== null && String(input.lon).trim() !== "";
  const lat = Number(input?.lat);
  const lon = Number(input?.lon);
  let detected: Awaited<ReturnType<typeof detectDistrictForMember>> | null = null;
  if (hasCoord && Number.isFinite(lat) && Number.isFinite(lon)) {
    detected = await detectDistrictForMember(db, member, lat, lon).catch(() => null);
  }
  if (!detected?.ok) {
    const loc = await getFieldLocation(db, String(member.id)).catch(() => null);
    if (loc?.district && loc?.region) return { region: loc.region, city: loc.district };
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
      detected = await detectDistrictForMember(db, member, loc.lat, loc.lon).catch(() => null);
    }
  }
  if (detected?.ok) return { region: detected.region, city: detected.district };
  if (detected && !detected.ok && detected.reason === 'no-region') {
    throw new FieldError('No region is assigned to you — ask the Sales Controller to seat you on a region', 403);
  }
  if (posting?.region && posting?.city) return { region: posting.region, city: posting.city };
  throw new FieldError('Share your location first so the expense can be filed in your district', 400);
}

export async function submitExpense(
  db: any, member: any, posting: { region: string; city: string } | null, input: ExpenseInput,
) {
  const place = await resolveExpensePlace(db, member, posting, input);
  const day = cleanDay(input?.day);
  const faresPaise = input?.fares !== undefined && input?.fares !== null && String(input.fares) !== ''
    ? rupeesToPaise(input.fares, 'Fares')
    : rupeesToPaise(input?.localFares, 'Local fares') + rupeesToPaise(input?.stationFares, 'Station fares');
  const hotelPaise = rupeesToPaise(input?.hotelStay, 'Hotel stay');
  const mealPaise = rupeesToPaise(input?.outstationMeal, 'Outstation meal');
  const data = {
    memberId: String(member.id), day, region: place.region, city: place.city,
    fromPlace: cleanText(input?.fromPlace, 'Starting place', 200),
    toPlace: cleanText(input?.toPlace, 'Destination', 200),
    dealerName: cleanText(input?.dealerName, 'Dealer name', 200),
    localPaise: 0, stationPaise: 0, faresPaise, hotelPaise, mealPaise,
    totalPaise: faresPaise + hotelPaise + mealPaise,
    status: 'draft',
    submittedBy: employeeDisplayName(member) || String(member.id), submittedAt: new Date(),
    updatedAt: new Date(),
  };
  const existing: any = await prisma.fieldExpenseReport.findFirst({
    where: { memberId: String(member.id), day },
  }).catch(() => null);
  if (existing && !['draft', 'pending'].includes(String(existing.status))) {
    throw new FieldError(`This day is already ${existing.status} — it cannot be edited`, 409);
  }
  const row: any = existing
    ? await prisma.fieldExpenseReport.update({ where: { id: existing.id }, data })
    : await prisma.fieldExpenseReport.create({ data: { ...data, createdAt: new Date() } });
  const receipts = await prisma.fieldExpenseReceipt.findMany({ where: { expenseId: String(row.id) } }).catch(() => []);
  return { expense: expenseJson(row, receipts as any[]), created: !existing };
}

/** Validate mandatory proofs per non-zero head and move draft → pending. */
export async function finalizeExpense(db: any, expenseId: string, member: any) {
  const row: any = await prisma.fieldExpenseReport.findFirst({ where: { id: String(expenseId) } })
    .catch(() => null);
  if (!row) throw new FieldError('Expense not found', 404);
  if (String(row.memberId) !== String(member.id)) throw new FieldError('Not your expense', 403);
  if (row.status === 'approved' || row.status === 'rejected') {
    throw new FieldError(`This expense is already ${row.status}`, 409);
  }
  const receipts: any[] = await prisma.fieldExpenseReceipt.findMany({ where: { expenseId: String(row.id) } })
    .catch(() => []);
  const missing = EXPENSE_HEADS.filter((head) => {
    if (headAmountPaise(row, head) <= 0) return false;
    return !receipts.some((r) => String(r.head ?? '') === head);
  });
  if (missing.length > 0) {
    throw new FieldError(`Proof required for: ${missing.map((h) => EXPENSE_HEAD_LABELS[h]).join(', ')}`, 400);
  }
  const now = new Date();
  const updated: any = await prisma.fieldExpenseReport.update({
    where: { id: String(row.id) },
    data: { status: 'pending', submittedAt: now, updatedAt: now },
  });
  return expenseJson(updated, receipts);
}

export async function listExpenses(filters: {
  memberId?: string; region?: string; status?: string; from?: string; to?: string; page?: number; limit?: number;
}) {
  const where: Record<string, unknown> = {};
  if (filters.memberId) where.memberId = filters.memberId;
  if (filters.region) where.region = filters.region.toUpperCase();
  if (filters.status && (EXPENSE_STATUSES as readonly string[]).includes(filters.status)) where.status = filters.status;
  if (filters.from || filters.to) {
    where.day = {
      ...(filters.from ? { gte: filters.from } : {}),
      ...(filters.to ? { lte: filters.to } : {}),
    };
  }
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 20));
  const [rows, total] = await Promise.all([
    prisma.fieldExpenseReport.findMany({
      where, orderBy: { day: 'desc' }, skip: (page - 1) * limit, take: limit,
    }).catch(() => []),
    prisma.fieldExpenseReport.count({ where }).catch(() => 0),
  ]) as [any[], number];
  const ids = rows.map((r) => String(r.id));
  const receipts = ids.length
    ? await prisma.fieldExpenseReceipt.findMany({ where: { expenseId: { in: ids } } }).catch(() => [])
    : [];
  const byExpense = new Map<string, any[]>();
  for (const r of receipts as any[]) {
    const list = byExpense.get(String(r.expenseId)) ?? [];
    list.push(r);
    byExpense.set(String(r.expenseId), list);
  }
  return { rows: rows.map((r) => expenseJson(r, byExpense.get(String(r.id)) ?? [])), total, page, limit };
}

export async function reviewExpense(id: string, action: 'approve' | 'reject', actor: { id: string; name: string }, note?: string) {
  const row: any = await prisma.fieldExpenseReport.findFirst({ where: { id: String(id) } });
  if (!row) throw new FieldError('Expense not found', 404);
  if (row.status !== 'pending') throw new FieldError(`This expense is already ${row.status}`, 409);
  if (action === 'reject' && !String(note ?? '').trim()) {
    throw new FieldError('A reject needs a note the staffer can see');
  }
  const now = new Date();
  const updated: any = await prisma.fieldExpenseReport.update({
    where: { id: String(id) },
    data: {
      status: action === 'approve' ? 'approved' : 'rejected',
      reviewedBy: actor.id, reviewedByName: actor.name, reviewedAt: now,
      reviewNote: String(note ?? '').trim().slice(0, 1000) || null, updatedAt: now,
    },
  });
  const receipts = await prisma.fieldExpenseReceipt.findMany({ where: { expenseId: String(id) } }).catch(() => []);
  return expenseJson(updated, receipts as any[]);
}

function receiptKey(memberId: string, day: string, expenseId: string, ext: string): string {
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(16).padStart(2, '0')).join('');
  const safe = String(memberId).replace(/[^A-Za-z0-9_-]/g, '_');
  return `receipts/${day.slice(0, 7)}/${safe}/${expenseId}-${rand}.${ext}`;
}

/** One receipt upload: raw bytes, content-type validated, ≤20 MB. */
export async function uploadReceipt(
  r2: { put(k: string, v: ArrayBuffer, o?: unknown): Promise<unknown> } | undefined | null,
  expenseId: string, member: any, file: { name: string; mime: string; bytes: ArrayBuffer }, rawHead?: unknown,
) {
  if (!r2) throw new FieldError('Receipt storage is not configured', 501);
  const head = String(rawHead ?? '').trim().toLowerCase();
  if (!(EXPENSE_HEADS as readonly string[]).includes(head)) {
    throw new FieldError('Pick the expense head this proof belongs to (fares, hotel or meal)');
  }
  const row: any = await prisma.fieldExpenseReport.findFirst({ where: { id: String(expenseId) } });
  if (!row) throw new FieldError('Expense not found', 404);
  if (String(row.memberId) !== String(member.id)) throw new FieldError('Not your expense', 403);
  if (!['draft', 'pending'].includes(String(row.status))) {
    throw new FieldError(`This expense is already ${row.status}`, 409);
  }
  const ext = RECEIPT_MIMES[String(file.mime ?? '').toLowerCase().split(';')[0].trim()];
  if (!ext) throw new FieldError('Receipts must be PDF, JPEG, PNG or WebP');
  if (!file.bytes || file.bytes.byteLength === 0) throw new FieldError('Empty file');
  if (file.bytes.byteLength > MAX_RECEIPT_BYTES) throw new FieldError('Receipt is larger than 20 MB', 413);
  const key = receiptKey(String(member.id), String(row.day), String(row.id), ext);
  await r2.put(key, file.bytes, {
    httpMetadata: { contentType: String(file.mime).split(';')[0].trim() },
    customMetadata: { expenseId: String(row.id), memberId: String(member.id), head },
  });
  const saved: any = await prisma.fieldExpenseReceipt.create({
    data: {
      expenseId: String(row.id), head, r2Key: key,
      name: String(file.name ?? 'receipt').slice(0, 200),
      mime: String(file.mime).split(';')[0].trim(),
      bytes: file.bytes.byteLength, uploadedBy: String(member.id), createdAt: new Date(),
    },
  });
  return { id: String(saved.id), name: saved.name, mime: saved.mime, bytes: saved.bytes, head };
}

export async function readReceipt(
  r2: { get(k: string): Promise<{ body: unknown; httpMetadata?: { contentType?: string } } | null> } | undefined | null,
  id: string, viewer: { memberId?: string; regions?: string[]; manageAll?: boolean },
) {
  const row: any = await prisma.fieldExpenseReceipt.findFirst({ where: { id: String(id) } }).catch(() => null);
  if (!row) throw new FieldError('Receipt not found', 404);
  const expense: any = await prisma.fieldExpenseReport.findFirst({ where: { id: String(row.expenseId) } }).catch(() => null);
  if (!expense) throw new FieldError('Receipt not found', 404);
  const own = viewer.memberId && String(expense.memberId) === String(viewer.memberId);
  const managed = viewer.manageAll || (viewer.regions ?? []).includes(String(expense.region ?? '').toUpperCase());
  if (!own && !managed) throw new FieldError('Not your region', 403);
  if (!r2) throw new FieldError('Receipt storage is not configured', 501);
  const obj: any = await r2.get(String(row.r2Key));
  if (!obj) throw new FieldError('Receipt bytes are gone', 410);
  return { bytes: obj.body, mime: obj.httpMetadata?.contentType || row.mime, name: row.name };
}
