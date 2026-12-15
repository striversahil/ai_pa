// modules/core/leads.ts — Estimate/Enquiry → core_lead dual-write + shadow (Phase 7a).
// Rules (founder 2026-11-12, §13.15/§15): common ledger, two independent axes —
//   status (unqualified|qualified) + outcome (open|won|lost|dropped).
// Every estimate-backed lead is qualified (a quote was built; draft-vs-sent
// revisited in 7c); outcome derives from live status (declined→lost,
// accepted/confirmed/invoiced→won, else open). Orphan enquiries (no matching
// estimate) are unqualified/open. Declined rows are NEVER relabelled
// unqualified. Source normalises to the enum, raw preserved. Rates: header
// total in backfill; per-line expected/quoted arrive with 7b funnels.
// This module NEVER throws: mirror failures are logged and swallowed so live
// sales behavior can never break. Dual-runtime safe: no-ops without D1.
import { prisma } from '../../shared/prisma';
import { getD1Database } from '../../shared/prisma-d1';
import { logger } from '../../shared/logger';
import { shadowHeartbeat } from './notify';

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  const g: any = globalThis as any;
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

async function writeAudit(entityId: string, operation: string, changes: Record<string, unknown>, reason: string): Promise<void> {
  try {
    const p: any = prisma as any;
    if (!p || typeof p.coreAuditEvent?.create !== 'function') return;
    await p.coreAuditEvent.create({
      data: {
        id: newId(), actorType: 'SYSTEM', actorId: null, source: 'core-lead-mirror',
        entityType: 'core_lead', entityId, operation: 'create',
        changes: JSON.stringify(changes), reason,
      },
    });
  } catch { /* audit best-effort */ }
}

/** Normalised source enum; raw preserved by the caller. Never guesses. */
export function normalizeLeadSource(enquirySource: unknown, sourceLeadRaw: unknown): string {
  const es = String(enquirySource ?? '').trim().toLowerCase();
  if (es === 'ai') return 'AI';
  if (es === 'tl') return 'TL';
  if (es === 'b2b') return 'B2B';
  if (es === 'incoming') return 'Incoming';
  if (es === 'field staff') return 'FieldStaff';
  const sl = String(sourceLeadRaw ?? '').trim().toLowerCase();
  if (/^comapny/.test(sl) || /^company/.test(sl)) return 'CompanyData';
  if (/^ai/.test(sl)) return 'AI';
  if (/^indiamart/.test(sl)) return 'IndiaMART';
  if (/^refer/.test(sl)) return 'Referral';
  if (!sl) return es ? 'Other' : 'Unmapped';
  return 'Other';
}

function outcomeForStatus(status: unknown): 'open' | 'won' | 'lost' {
  const s = String(status ?? '').trim().toLowerCase();
  if (s === 'declined') return 'lost';
  if (s === 'accepted' || s === 'confirmed' || s === 'invoiced') return 'won';
  return 'open';
}

interface LeadRow { [k: string]: any }

const LEAD_COLS = [
  'id', 'dedupKey', 'leadNo', 'captureKind',
  'customerName', 'clientCompany', 'contactName', 'contactPhone', 'contactEmail',
  'location', 'region', 'assignedAgentId',
  'sourceName', 'sourceRaw', 'sourceRef',
  'productText', 'productId', 'qtyText', 'specText',
  'expectedRateAmount', 'expectedRateUnit', 'quotedRateAmount', 'quotedRateUnit',
  'status', 'outcome',
  'qualifiedBy', 'qualifiedByRole', 'qualifiedAt', 'qualifyNote',
  'disqualifyReason', 'reasonDetail', 'lostAt', 'wonAt',
  'enquiryId', 'estimateId', 'estNumber', 'occurredAt',
];

async function upsertLeadRow(db: any, row: LeadRow): Promise<void> {
  const cols = [...LEAD_COLS, 'createdAt', 'updatedAt'];
  const q = (c: string) => `"${c}"`;
  await db.prepare(
    `INSERT OR IGNORE INTO "core_lead" (${cols.map(q).join(', ')}) VALUES (${cols.map(() => '?').join(',')})`,
  ).bind(...LEAD_COLS.map((c) => (row as any)[c] ?? null), nowIso(), nowIso()).run();
  const set = LEAD_COLS.filter((c) => c !== 'id').map((c) => `"${c}" = ?`).join(', ');
  await db.prepare(`UPDATE "core_lead" SET ${set}, "updatedAt" = ? WHERE "id" = ?`)
    .bind(...LEAD_COLS.filter((c) => c !== 'id').map((c) => (row as any)[c] ?? null), nowIso(), row.id).run();
}

/** Deterministic single enquiry per estNumber (lowest id wins). */
async function findEnquiry(db: any, estNumber: string): Promise<any | null> {
  const num = String(estNumber ?? '').trim();
  if (!num) return null;
  try {
    const res = await db.prepare(`SELECT * FROM "Enquiry" WHERE "estNumber" = ? ORDER BY "id" LIMIT 1`)
      .bind(num).all().catch(() => null);
    return ((res as any)?.results ?? [])[0] ?? null;
  } catch { return null; }
}

function firstNonBlank(...vals: unknown[]): string {
  for (const v of vals) {
    const s = String(v ?? '').trim();
    if (s) return s;
  }
  return '';
}

async function buildEstimateLead(db: any, estimateId: string): Promise<LeadRow | null> {
  const res = await db.prepare(`SELECT * FROM "Estimate" WHERE "estimateId" = ?`).bind(estimateId).all().catch(() => null);
  const s: any = ((res as any)?.results ?? [])[0];
  if (!s) return null;
  const e: any = await findEnquiry(db, String(s.estimateNumber ?? ''));
  const outcome = outcomeForStatus(s.status);
  return {
    id: `lead-est:${estimateId}`,
    dedupKey: `est:${estimateId}`,
    leadNo: '',
    captureKind: 'sync',
    customerName: String(s.customerName ?? ''),
    clientCompany: String(e?.clientCompany ?? ''),
    contactName: firstNonBlank(e?.contactName, s.contactName),
    contactPhone: firstNonBlank(e?.contactPhone, s.contactPhone),
    contactEmail: firstNonBlank(e?.contactEmail, s.contactEmail),
    location: firstNonBlank(e?.location, s.location),
    region: String(s.region ?? ''),
    assignedAgentId: firstNonBlank(s.assignedTelecallerId, e?.assignedAgentId),
    sourceName: normalizeLeadSource(e?.source, s.sourceLead),
    sourceRaw: firstNonBlank(s.sourceLead, e?.source),
    sourceRef: String(e?.enquiryNumber ?? ''),
    productText: String(e?.title ?? ''),
    productId: '',
    qtyText: '',
    specText: '',
    expectedRateAmount: null,
    expectedRateUnit: '',
    quotedRateAmount: Number(s.total ?? 0) || 0,
    quotedRateUnit: '',
    status: 'qualified',
    outcome,
    qualifiedBy: String(s.createdBy ?? ''),
    qualifiedByRole: '',
    qualifiedAt: String(s.date ?? ''),
    qualifyNote: '',
    disqualifyReason: 'other',
    reasonDetail: '',
    lostAt: outcome === 'lost' ? String(s.declinedAt ?? '') : '',
    wonAt: outcome === 'won' ? String(s.acceptedAt ?? '') : '',
    enquiryId: String(e?.id ?? ''),
    estimateId: String(estimateId),
    estNumber: String(s.estimateNumber ?? ''),
    occurredAt: firstNonBlank(s.declinedAt, s.acceptedAt, s.date, nowIso().slice(0, 10)),
  };
}

async function buildEnquiryLead(db: any, enquiryId: string): Promise<LeadRow | null> {
  const res = await db.prepare(`SELECT * FROM "Enquiry" WHERE "id" = ?`).bind(enquiryId).all().catch(() => null);
  const e: any = ((res as any)?.results ?? [])[0];
  if (!e) return null;
  // Linked enquiries converge via their estimate row (single row per quote).
  const num = String(e.estNumber ?? '').trim();
  if (num) {
    try {
      const sres = await db.prepare(`SELECT "estimateId" FROM "Estimate" WHERE "estimateNumber" = ? LIMIT 1`)
        .bind(num).all().catch(() => null);
      const sid = String(((sres as any)?.results ?? [])[0]?.estimateId ?? '');
      if (sid) return buildEstimateLead(db, sid);
    } catch { /* fall through to orphan shape */ }
  }
  return {
    id: `lead-enq:${enquiryId}`,
    dedupKey: `enq:${enquiryId}`,
    leadNo: '',
    captureKind: 'sync',
    customerName: firstNonBlank(e.contactName, e.clientCompany),
    clientCompany: String(e.clientCompany ?? ''),
    contactName: String(e.contactName ?? ''),
    contactPhone: String(e.contactPhone ?? ''),
    contactEmail: String(e.contactEmail ?? ''),
    location: String(e.location ?? ''),
    region: '',
    assignedAgentId: String(e.assignedAgentId ?? ''),
    sourceName: normalizeLeadSource(e.source, ''),
    sourceRaw: String(e.source ?? ''),
    sourceRef: String(e.enquiryNumber ?? ''),
    productText: String(e.title ?? ''),
    productId: '',
    qtyText: '',
    specText: '',
    expectedRateAmount: null,
    expectedRateUnit: '',
    quotedRateAmount: null,
    quotedRateUnit: '',
    status: 'unqualified',
    outcome: 'open',
    qualifiedBy: '',
    qualifiedByRole: '',
    qualifiedAt: '',
    qualifyNote: '',
    disqualifyReason: 'other',
    reasonDetail: '',
    lostAt: '',
    wonAt: '',
    enquiryId: String(enquiryId),
    estimateId: '',
    estNumber: String(e.estNumber ?? ''),
    occurredAt: String(e.createdAt ?? '').slice(0, 10) || nowIso().slice(0, 10),
  };
}

/** Mirror estimate-backed leads (creates, edits, status transitions, re-homes). */
export async function mirrorLeadsForEstimates(estimateIds: string[]): Promise<void> {
  try {
    const db = getD1Database();
    const ids = [...new Set((estimateIds ?? []).map((s) => String(s ?? '')).filter(Boolean))];
    if (!db || !ids.length) return;
    for (const id of ids) {
      try {
        const row = await buildEstimateLead(db, id);
        if (!row) continue;
        await upsertLeadRow(db, row);
      } catch { /* per-row best-effort */ }
    }
    await writeAudit(ids[0], 'lead-mirror', { ids: ids.length }, 'lead-dual-write: projected estimate leads');
  } catch (e: any) {
    try {
      logger.warn({ err: e?.message }, 'mirrorLeadsForEstimates failed (non-blocking)');
    } catch { /* never throw */ }
  }
}

/** Mirror enquiry leads (orphans insert; linked converge via their estimate). */
export async function mirrorLeadsForEnquiries(enquiryIds: string[]): Promise<void> {
  try {
    const db = getD1Database();
    const ids = [...new Set((enquiryIds ?? []).map((s) => String(s ?? '')).filter(Boolean))];
    if (!db || !ids.length) return;
    for (const id of ids) {
      try {
        const row = await buildEnquiryLead(db, id);
        if (!row) continue;
        await upsertLeadRow(db, row);
        if (String(row.id ?? '').startsWith('lead-est:')) {
          // Converged via its estimate row — the ai_intake reject (if any) retires.
          await db.prepare(`DELETE FROM "core_lead" WHERE "id" = ?`).bind(`lead-ai:${id}`).run().catch(() => null);
          // The Lead Engine capture row follows the same estimate link.
          const sid = String((row as any).estimateId ?? '');
          if (sid) {
            await db.prepare(`UPDATE "core_lead" SET "estimateId" = ?, "estNumber" = ?, "updatedAt" = ? WHERE "enquiryId" = ? AND "stage" <> ''`)
              .bind(sid, String((row as any).estNumber ?? ''), nowIso(), String(id)).run().catch(() => null);
          }
        } else {
          // Orphan edit: keep the qualified capture row's facts in step.
          await db.prepare(
            `UPDATE "core_lead" SET "clientCompany" = ?, "contactName" = ?, "contactPhone" = ?, "contactEmail" = ?, "location" = ?, "productText" = ?, "sourceRef" = ?, "updatedAt" = ? WHERE "enquiryId" = ? AND "stage" = 'qualified'`,
          ).bind(
            String((row as any).clientCompany ?? ''), String((row as any).contactName ?? ''),
            String((row as any).contactPhone ?? ''), String((row as any).contactEmail ?? ''),
            String((row as any).location ?? ''), String((row as any).productText ?? ''),
            String((row as any).sourceRef ?? ''), nowIso(), String(id),
          ).run().catch(() => null);
        }
      } catch { /* per-row best-effort */ }
    }
    await writeAudit(ids[0], 'lead-mirror', { ids: ids.length }, 'lead-dual-write: projected enquiry leads');
  } catch (e: any) {
    try {
      logger.warn({ err: e?.message }, 'mirrorLeadsForEnquiries failed (non-blocking)');
    } catch { /* never throw */ }
  }
}

// ── Phase 7a: lead shadow (counts only, log-only) ────────────────────────────
// Served values NEVER change — the daily-enquiry report + leaderboard keep
// reading Estimate/Enquiry. Three comparisons, one log:
//   A. estimates: live Estimate count vs est-origin core rows.
//   B. declines: live declined vs core qualified/lost.
//   C. orphans: live quoteless enquiries vs core enq-origin unqualified rows.
// Quiet runs leave a heartbeat (zero DIFFs ≠ never ran).

let lastLeadShadowAt = 0;

function hashSig(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export async function shadowCompareLeads(): Promise<void> {
  try {
    const now = Date.now();
    if (now - lastLeadShadowAt < 5 * 60 * 1000) return;
    lastLeadShadowAt = now;
    const db = getD1Database();
    if (!db) return;
    const q = async (sql: string, ...params: any[]): Promise<any[]> => {
      try {
        const r: any = await db.prepare(sql).bind(...params).all();
        return r?.results ?? [];
      } catch { return []; }
    };
    const liveEst = Number((await q(`SELECT COUNT(*) AS "n" FROM "Estimate"`))[0]?.n ?? 0);
    const liveDeclined = Number((await q(
      `SELECT COUNT(*) AS "n" FROM "Estimate" WHERE LOWER(TRIM("status")) = 'declined'`))[0]?.n ?? 0);
    const liveOrphan = Number((await q(
      `SELECT COUNT(*) AS "n" FROM "Enquiry" e WHERE NOT EXISTS (SELECT 1 FROM "Estimate" s WHERE s."estimateNumber" = e."estNumber")`))[0]?.n ?? 0);
    const coreEst = Number((await q(
      `SELECT COUNT(*) AS "n" FROM "core_lead" WHERE "dedupKey" LIKE 'est:%'`))[0]?.n ?? 0);
    const coreLost = Number((await q(
      `SELECT COUNT(*) AS "n" FROM "core_lead" WHERE "status" = 'qualified' AND "outcome" = 'lost'`))[0]?.n ?? 0);
    const coreOrphan = Number((await q(
      `SELECT COUNT(*) AS "n" FROM "core_lead" WHERE "dedupKey" LIKE 'enq:%'`))[0]?.n ?? 0);
    const diffs: string[] = [];
    if (liveEst !== coreEst) diffs.push(`estimates live=${liveEst} core=${coreEst}`);
    if (liveDeclined !== coreLost) diffs.push(`declined live=${liveDeclined} core=${coreLost}`);
    if (liveOrphan !== coreOrphan) diffs.push(`orphans live=${liveOrphan} core=${coreOrphan}`);
    if (!diffs.length) { await shadowHeartbeat('lead-shadow'); return; }
    const sig = hashSig(JSON.stringify(diffs));
    const recent: any[] = await q(
      `SELECT "detail" FROM "core_system_job" WHERE "key" = 'lead-shadow' ORDER BY "startedAt" DESC LIMIT 5`);
    for (const j of recent) {
      try {
        if (JSON.parse(String((j as any)?.detail ?? '{}')).sig === sig) return;
      } catch { /* keep looking */ }
    }
    await db.prepare(
      `INSERT INTO "core_system_job" ("id", "key", "status", "startedAt", "finishedAt", "detail") VALUES (?, 'lead-shadow', 'DIFF', ?, ?, ?)`,
    ).bind(newId(), nowIso(), nowIso(), JSON.stringify({
      sig, diffs,
      live: { estimates: liveEst, declined: liveDeclined, orphans: liveOrphan },
      core: { estimates: coreEst, lost: coreLost, orphans: coreOrphan },
    })).run();
  } catch (e: any) {
    try {
      logger.warn({ err: e?.message }, 'shadowCompareLeads failed (non-blocking)');
    } catch { /* never throw */ }
  }
}

// ── Phase 7b: AI-intake reject (all lines Uncategorized, ≥1 line) ───────────
// captureKind='ai_intake', status unqualified, outcome open, reason
// out_of_scope. Idempotent on dedupKey `ai:<enquiryId>`. If the enquiry later
// links to an estimate, the estimate row (`lead-est:`) owns it and this row
// is removed by mirrorLeadsForEnquiries. Never throws.
export async function mirrorAiIntakeReject(enquiryId: string, verbatims: string[]): Promise<void> {
  try {
    const db = getD1Database();
    const eid = String(enquiryId ?? '');
    if (!db || !eid) return;
    const eres: any = await db.prepare(`SELECT * FROM "Enquiry" WHERE "id" = ?`).bind(eid).all().catch(() => null);
    const e: any = ((eres as any)?.results ?? [])[0];
    if (!e) return;
    const num = String(e.estNumber ?? '').trim();
    if (num) {
      try {
        const sres: any = await db.prepare(`SELECT "estimateId" FROM "Estimate" WHERE "estimateNumber" = ? LIMIT 1`).bind(num).all().catch(() => null);
        if (((sres as any)?.results ?? [])[0]?.estimateId) {
          await db.prepare(`DELETE FROM "core_lead" WHERE "id" = ?`).bind(`lead-ai:${eid}`).run().catch(() => null);
          return;
        }
      } catch { /* fall through to insert */ }
    }
    const texts = (verbatims ?? []).map((v) => String(v ?? '').trim()).filter(Boolean);
    if (!texts.length) return; // empty text stays out — human triage via Enquiries
    const now = nowIso();
    const id = `lead-ai:${eid}`;
    await db.prepare(
      `INSERT OR IGNORE INTO "core_lead" ("id", "dedupKey", "leadNo", "captureKind", "customerName", "clientCompany", "contactName", "contactPhone", "contactEmail", "location", "region", "assignedAgentId", "sourceName", "sourceRaw", "sourceRef", "productText", "productId", "qtyText", "specText", "expectedRateAmount", "expectedRateUnit", "quotedRateAmount", "quotedRateUnit", "status", "outcome", "qualifiedBy", "qualifiedByRole", "qualifiedAt", "qualifyNote", "disqualifyReason", "reasonDetail", "lostAt", "wonAt", "enquiryId", "estimateId", "estNumber", "occurredAt", "createdAt", "updatedAt") VALUES (?, ?, '', 'ai_intake', ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, '', '', '', NULL, '', NULL, '', 'unqualified', 'open', '', '', '', '', 'out_of_scope', '', '', '', ?, '', ?, ?, ?, ?)`,
    ).bind(id, `ai:${eid}`,
      firstNonBlank(e.contactName, e.clientCompany), String(e.clientCompany ?? ''),
      String(e.contactName ?? ''), String(e.contactPhone ?? ''), String(e.contactEmail ?? ''),
      String(e.location ?? ''), String(e.assignedAgentId ?? ''),
      normalizeLeadSource(e.source, ''), String(e.source ?? ''), String(e.enquiryNumber ?? ''),
      texts.join(' ‖ ').slice(0, 500),
      eid, num, now.slice(0, 10), now, now).run();
    await db.prepare(`UPDATE "core_lead" SET "productText" = ?, "updatedAt" = ? WHERE "id" = ?`)
      .bind(texts.join(' ‖ ').slice(0, 500), now, id).run();
    await writeAudit(id, 'lead-mirror', { kind: 'ai_intake_reject' }, 'lead-dual-write: all-Uncategorized intake');
  } catch (e: any) {
    try {
      logger.warn({ err: e?.message }, 'mirrorAiIntakeReject failed (non-blocking)');
    } catch { /* never throw */ }
  }
}

// ── Phase 7c: qualification gate (server-enforced) ──────────────────────────
// qualifyLead: unqualified → qualified (outcome untouched). dropLead: open →
// dropped + reason. Callers enforce requireLeadQualifier first; region scoping
// for TLs is enforced HERE (defence in depth — never trust the route alone).

export interface LeadActor {
  name: string;
  role: string;
  regions: string[] | null; // null = all-power (root/MIS/sales-head)
}

function istDay(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch { return new Date().toISOString().slice(0, 10); }
}

export const LEAD_DROP_REASONS = new Set([
  'no_response', 'wrong_number', 'price_too_high', 'no_budget', 'not_genuine',
  'out_of_scope', 'duplicate', 'competitor_won', 'client_cancelled', 'other',
]);

async function loadLeadRow(db: any, id: string): Promise<any | null> {
  try {
    const r: any = await db.prepare(`SELECT * FROM "core_lead" WHERE "id" = ?`).bind(String(id)).all();
    return (r?.results ?? [])[0] ?? null;
  } catch { return null; }
}

export async function qualifyLead(id: string, actor: LeadActor, note: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = getD1Database();
    if (!db) return { ok: false, error: 'unavailable' };
    const row = await loadLeadRow(db, id);
    if (!row) return { ok: false, error: 'no such lead' };
    if (String(row.status ?? '') !== 'unqualified') return { ok: false, error: 'already qualified' };
    if (actor.regions) {
      const lr = String(row.region ?? '');
      if (!lr || !actor.regions.includes(lr)) return { ok: false, error: 'outside your regions' };
    }
    const now = nowIso();
    await db.prepare(
      `UPDATE "core_lead" SET "status" = 'qualified', "qualifiedBy" = ?, "qualifiedByRole" = ?, "qualifiedAt" = ?, "qualifyNote" = ?, "updatedAt" = ? WHERE "id" = ?`,
    ).bind(String(actor.name ?? ''), String(actor.role ?? ''), istDay(), String(note ?? '').slice(0, 500), now, String(id)).run();
    await writeAudit(String(id), 'lead-qualify', { by: actor.name, role: actor.role }, 'lead-gate: TL/head qualified the lead — quotation unlocked');
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'qualify failed' };
  }
}

export async function dropLead(id: string, actor: LeadActor, reason: string, detail: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = getD1Database();
    if (!db) return { ok: false, error: 'unavailable' };
    const row = await loadLeadRow(db, id);
    if (!row) return { ok: false, error: 'no such lead' };
    if (String(row.outcome ?? '') !== 'open') return { ok: false, error: 'already closed' };
    const r = String(reason ?? 'other');
    if (!LEAD_DROP_REASONS.has(r)) return { ok: false, error: 'bad reason' };
    if (actor.regions) {
      const lr = String(row.region ?? '');
      if (!lr || !actor.regions.includes(lr)) return { ok: false, error: 'outside your regions' };
    }
    const now = nowIso();
    await db.prepare(
      `UPDATE "core_lead" SET "outcome" = 'dropped', "disqualifyReason" = ?, "reasonDetail" = ?, "updatedAt" = ? WHERE "id" = ?`,
    ).bind(r, String(detail ?? '').slice(0, 500), now, String(id)).run();
    await writeAudit(String(id), 'lead-drop', { by: actor.name, reason: r }, 'lead-gate: lead dropped with reason');
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'drop failed' };
  }
}

// ── Phase 8: Lead Engine capture pipeline (2026-12-15, mig 0238) ───────────
// The Sales "Lead Engine" tab owns the starting point of every enquiry.
// Rows with stage '' are the legacy sync mirror (untouched); stage
// new|qualified|unqualified rows are the capture pipeline:
//   new        manual entry (or any raw capture), unqualified/open
//   qualified  an enquiry exists for it (created from it, linked to it, or
//              auto-captured at enquiry creation) — read-only here
//   unqualified agent-marked with a mandatory remark — terminal, never reopens
// Nothing here throws: route handlers map {ok, error} to status codes.

export const CAPTURE_STAGES = new Set(['new', 'qualified', 'unqualified']);

function istDayStr(d = new Date()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
  } catch { return d.toISOString().slice(0, 10); }
}

/** Daily series LEAD-YYMMDD-NN on Setting `lead:daily:<IST day>` (same
 *  atomic INSERT…ON CONFLICT increment as the enquiry daily counter). */
export async function allocateLeadNo(db: any, now = new Date()): Promise<string> {
  const day = istDayStr(now);
  const key = `lead:daily:${day}`;
  const at = new Date().toISOString();
  await db.prepare(
    `INSERT INTO Setting(key, value, updatedAt) VALUES(?, '1', ?) ` +
    `ON CONFLICT(key) DO UPDATE SET value = CAST(Setting.value AS INTEGER) + 1, updatedAt = excluded.updatedAt`,
  ).bind(key, at).run();
  const row: any = await db.prepare(`SELECT value FROM Setting WHERE key = ?`).bind(key).first().catch(() => null);
  const n = Math.max(1, Number(row?.value ?? 1) || 1);
  return `LEAD-${day.slice(2).replace(/-/g, '')}-${String(n).padStart(2, '0')}`;
}

function captureText(v: unknown, max = 500): string {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

export interface CaptureLeadInput {
  clientCompany?: unknown; contactName?: unknown; contactPhone?: unknown;
  contactEmail?: unknown; location?: unknown; productText?: unknown;
  qtyText?: unknown; specText?: unknown; expectedRateAmount?: unknown;
  sourceName?: unknown; sourceRaw?: unknown; assignedAgentId?: unknown; note?: unknown;
  /** The exact unstructured lead language (the Quick Capture intake). */
  rawText?: unknown;
}

/** First non-blank line — the readable label for a raw-text lead. */
function rawHeadline(raw: string, max = 120): string {
  const line = String(raw ?? '').split('\n').map((l) => l.trim()).find((l) => l) ?? '';
  return line.slice(0, max);
}

/** Manual entry → stage 'new'. Source + the exact raw language are required;
 *  nothing is structured out of it. */
export async function createCaptureLead(db: any, input: CaptureLeadInput, actor: LeadActor): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const raw = String(input.rawText ?? '').replace(/\r\n/g, '\n').trim().slice(0, 2000);
    if (!raw) return { ok: false, error: 'write the lead as it came in' };
    const source = captureText(input.sourceName, 60);
    if (!source) return { ok: false, error: 'source is required' };
    const company = captureText(input.clientCompany, 200);
    const contact = captureText(input.contactName, 120);
    const product = captureText(input.productText, 500) || raw.slice(0, 500);
    const now = nowIso();
    const id = `lead-cap:${newId()}`;
    const leadNo = await allocateLeadNo(db, new Date());
    const exp = input.expectedRateAmount === null || input.expectedRateAmount === undefined || input.expectedRateAmount === ''
      ? null : Number(input.expectedRateAmount);
    const label = rawHeadline(raw);
    await db.prepare(
      `INSERT INTO "core_lead" (${LEAD_COLS.map((c) => `"${c}"`).join(', ')}, "createdAt", "updatedAt") VALUES (${LEAD_COLS.map(() => '?').join(',')}, ?, ?)`,
    ).bind(
      id, `cap:${id.slice(9)}`, leadNo, 'manual',
      contact || company || label, company, contact,
      captureText(input.contactPhone, 40), captureText(input.contactEmail, 160),
      captureText(input.location, 200), '', String(input.assignedAgentId ?? ''),
      source, captureText(input.sourceRaw, 200) || source, '',
      product, '', captureText(input.qtyText, 120), captureText(input.specText, 2000),
      Number.isFinite(exp as number) ? exp : null, '', null, '',
      'unqualified', 'open', '', '', '', captureText(input.note, 500),
      'other', '', '', '', '', '', '',
      istDayStr(), now, now, 'new', raw,
    ).run().catch(async (e: any) => {
      // leadNo race (same NN twice): retry once with a fresh number.
      if (!String(e?.message ?? '').includes('ux_core_lead_no')) throw e;
      const retryNo = await allocateLeadNo(db, new Date());
      await db.prepare(
        `INSERT INTO "core_lead" (${LEAD_COLS.map((c) => `"${c}"`).join(', ')}, "createdAt", "updatedAt") VALUES (${LEAD_COLS.map(() => '?').join(',')}, ?, ?)`,
      ).bind(
        id, `cap:${id.slice(9)}`, retryNo, 'manual',
        contact || company || label, company, contact,
        captureText(input.contactPhone, 40), captureText(input.contactEmail, 160),
        captureText(input.location, 200), '', String(input.assignedAgentId ?? ''),
        source, captureText(input.sourceRaw, 200) || source, '',
        product, '', captureText(input.qtyText, 120), captureText(input.specText, 2000),
        Number.isFinite(exp as number) ? exp : null, '', null, '',
        'unqualified', 'open', '', '', '', captureText(input.note, 500),
        'other', '', '', '', '', '', '',
        istDayStr(), now, now, 'new', raw,
      ).run();
    });
    await writeAudit(id, 'lead-capture', { by: actor.name, leadNo }, 'lead-engine: manual lead captured');
    return { ok: true, id };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'capture failed' };
  }
}

/** Edit a New lead. Qualified/unqualified rows are read-only here. */
export async function updateCaptureLead(db: any, id: string, patch: CaptureLeadInput): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const row = await loadLeadRow(db, id);
    if (!row || !CAPTURE_STAGES.has(String(row.stage ?? ''))) return { ok: false, error: 'no such lead' };
    if (String(row.stage ?? '') !== 'new') return { ok: false, error: 'only New leads can be edited' };
    const sets: string[] = [];
    const vals: any[] = [];
    const put = (col: string, v: unknown, max = 500) => {
      if (v !== undefined) { sets.push(`"${col}" = ?`); vals.push(captureText(v, max)); }
    };
    if (patch.rawText !== undefined) {
      const raw = String(patch.rawText ?? '').replace(/\r\n/g, '\n').trim().slice(0, 2000);
      if (!raw) return { ok: false, error: 'write the lead as it came in' };
      sets.push('"rawText" = ?'); vals.push(raw);
      sets.push('"productText" = ?'); vals.push(raw.slice(0, 500));
      sets.push('"customerName" = ?'); vals.push(rawHeadline(raw));
    }
    put('clientCompany', patch.clientCompany, 200);
    put('contactName', patch.contactName, 120);
    put('contactPhone', patch.contactPhone, 40);
    put('contactEmail', patch.contactEmail, 160);
    put('location', patch.location, 200);
    put('productText', patch.productText, 500);
    put('qtyText', patch.qtyText, 120);
    put('specText', patch.specText, 2000);
    put('sourceName', patch.sourceName, 60);
    put('sourceRaw', patch.sourceRaw, 200);
    if (patch.expectedRateAmount !== undefined) {
      const exp = patch.expectedRateAmount === null || patch.expectedRateAmount === ''
        ? null : Number(patch.expectedRateAmount);
      sets.push('"expectedRateAmount" = ?');
      vals.push(Number.isFinite(exp as number) ? exp : null);
    }
    if (patch.assignedAgentId !== undefined) { sets.push('"assignedAgentId" = ?'); vals.push(String(patch.assignedAgentId ?? '')); }
    if (!sets.length) return { ok: true };
    sets.push('"updatedAt" = ?');
    vals.push(nowIso());
    await db.prepare(`UPDATE "core_lead" SET ${sets.join(', ')} WHERE "id" = ?`).bind(...vals, String(id)).run();
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'update failed' };
  }
}

/** New → Qualified by linking an existing enquiry. */
export async function linkCaptureLead(db: any, id: string, enquiryId: string, actor: LeadActor): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const row = await loadLeadRow(db, id);
    if (!row || !CAPTURE_STAGES.has(String(row.stage ?? ''))) return { ok: false, error: 'no such lead' };
    if (String(row.stage ?? '') !== 'new') return { ok: false, error: 'only New leads can be linked' };
    const eid = String(enquiryId ?? '').trim();
    if (!eid) return { ok: false, error: 'enquiry is required' };
    const e: any = await db.prepare(`SELECT * FROM "Enquiry" WHERE "id" = ?`).bind(eid).first().catch(() => null);
    if (!e) return { ok: false, error: 'no such enquiry' };
    const now = nowIso();
    await db.prepare(
      `UPDATE "core_lead" SET "stage" = 'qualified', "status" = 'qualified', "enquiryId" = ?, "estNumber" = ?, "qualifiedBy" = ?, "qualifiedByRole" = ?, "qualifiedAt" = ?, "updatedAt" = ? WHERE "id" = ?`,
    ).bind(eid, String(e.estNumber ?? ''), String(actor.name ?? ''), String(actor.role ?? ''), istDayStr(), now, String(id)).run();
    await writeAudit(String(id), 'lead-qualify', { by: actor.name, enquiryId: eid }, 'lead-engine: lead linked to enquiry');
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'link failed' };
  }
}

/** New → Unqualified. The remark is mandatory and the move is terminal. */
export const CAPTURE_UNQUALIFY_MIN_REMARK = 8;

export async function unqualifyCaptureLead(db: any, id: string, remark: string, actor: LeadActor): Promise<{ ok: boolean; error?: string }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const row = await loadLeadRow(db, id);
    if (!row || !CAPTURE_STAGES.has(String(row.stage ?? ''))) return { ok: false, error: 'no such lead' };
    if (String(row.stage ?? '') !== 'new') return { ok: false, error: 'only New leads can be marked unqualified' };
    const note = String(remark ?? '').trim();
    if (note.length < CAPTURE_UNQUALIFY_MIN_REMARK) {
      return { ok: false, error: `write why this lead is not worked (at least ${CAPTURE_UNQUALIFY_MIN_REMARK} characters)` };
    }
    const now = nowIso();
    await db.prepare(
      `UPDATE "core_lead" SET "stage" = 'unqualified', "outcome" = 'dropped', "disqualifyReason" = 'not_worked', "reasonDetail" = ?, "updatedAt" = ? WHERE "id" = ?`,
    ).bind(note.slice(0, 500), now, String(id)).run();
    await writeAudit(String(id), 'lead-drop', { by: actor.name, reason: 'not_worked' }, 'lead-engine: lead marked unqualified');
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'unqualify failed' };
  }
}

/** The capture row for one enquiry (Management Review disclosure). */
export async function captureLeadForEnquiry(db: any, enquiryId: string): Promise<any | null> {
  try {
    if (!db) return null;
    const r: any = await db.prepare(
      `SELECT * FROM "core_lead" WHERE "enquiryId" = ? AND "stage" <> '' ORDER BY CASE "stage" WHEN 'qualified' THEN 0 ELSE 1 END LIMIT 1`,
    ).bind(String(enquiryId ?? '')).first().catch(() => null);
    return r ?? null;
  } catch { return null; }
}

/** Every new enquiry gets its own qualified capture row (exact description
 *  as rawText). Idempotent on dedupKey `cap:<enquiryId>`. */
export async function captureLeadForNewEnquiry(db: any, enquiryId: string): Promise<void> {
  try {
    if (!db) return;
    const eid = String(enquiryId ?? '').trim();
    if (!eid) return;
    const e: any = await db.prepare(`SELECT * FROM "Enquiry" WHERE "id" = ?`).bind(eid).first().catch(() => null);
    if (!e) return;
    const now = nowIso();
    const id = `lead-cap:${eid}`;
    const leadNo = await allocateLeadNo(db, new Date());
    await db.prepare(
      `INSERT OR IGNORE INTO "core_lead" (${LEAD_COLS.map((c) => `"${c}"`).join(', ')}, "createdAt", "updatedAt") VALUES (${LEAD_COLS.map(() => '?').join(',')}, ?, ?)`,
    ).bind(
      id, `cap:${eid}`, leadNo, 'enquiry',
      firstNonBlank(e.contactName, e.clientCompany), String(e.clientCompany ?? ''),
      String(e.contactName ?? ''), String(e.contactPhone ?? ''), String(e.contactEmail ?? ''),
      String(e.location ?? ''), '', String(e.assignedAgentId ?? ''),
      normalizeLeadSource(e.source, ''), String(e.source ?? ''), String(e.enquiryNumber ?? ''),
      String(e.title ?? ''), '', '', '',
      null, '', null, '',
      'qualified', 'open', '', '', istDayStr(), '',
      'other', '', '', '', eid, '', String(e.estNumber ?? ''),
      istDayStr(), now, now, 'qualified', String(e.description ?? '').slice(0, 2000),
    ).run();
  } catch (e: any) {
    try { logger.warn({ err: e?.message }, 'captureLeadForNewEnquiry failed (non-blocking)'); } catch { /* never throw */ }
  }
}

/** Lead Engine list: stage filter + server search over the readable fields.
 *  Scope filtering (own/region/head) happens in the route, like the legacy
 *  lead endpoints. rawText is never listed — by-enquiry only. */
export async function listCaptureLeads(db: any, opts: { stage?: string; q?: string; limit?: number }): Promise<any[]> {
  try {
    if (!db) return [];
    const stage = String(opts?.stage ?? '').trim().toLowerCase();
    const q = String(opts?.q ?? '').trim().toLowerCase();
    const conds = [`"stage" <> ''`];
    const binds: any[] = [];
    if (stage && stage !== 'all' && CAPTURE_STAGES.has(stage)) { conds.push(`"stage" = ?`); binds.push(stage); }
    if (q) {
      conds.push(`(LOWER("leadNo") LIKE ? OR LOWER("clientCompany") LIKE ? OR LOWER("contactName") LIKE ? OR LOWER("contactPhone") LIKE ? OR LOWER("productText") LIKE ? OR LOWER("rawText") LIKE ? OR LOWER("sourceRef") LIKE ?)`);
      const like = `%${q.slice(0, 80)}%`;
      binds.push(like, like, like, like, like, like, like);
    }
    const res: any = await db.prepare(
      `SELECT * FROM "core_lead" WHERE ${conds.join(' AND ')} ORDER BY "occurredAt" DESC, "createdAt" DESC LIMIT ?`,
    ).bind(...binds, Math.min(2000, Math.max(1, Number(opts?.limit ?? 500) || 500))).all().catch(() => null);
    return ((res as any)?.results ?? []) as any[];
  } catch { return []; }
}

export async function captureCounts(db: any): Promise<{ all: number; new: number; qualified: number; unqualified: number }> {
  const out = { all: 0, new: 0, qualified: 0, unqualified: 0 };
  try {
    if (!db) return out;
    const res: any = await db.prepare(`SELECT "stage" AS s, COUNT(*) AS n FROM "core_lead" WHERE "stage" <> '' GROUP BY "stage"`).all().catch(() => null);
    for (const r of ((res as any)?.results ?? []) as any[]) {
      const n = Number(r?.n ?? 0) || 0;
      const s = String(r?.s ?? '');
      if (s === 'new') out.new = n;
      else if (s === 'qualified') out.qualified = n;
      else if (s === 'unqualified') out.unqualified = n;
      out.all += n;
    }
  } catch { /* best-effort counts */ }
  return out;
}
