// dm-leads/service.ts — Digital Marketing lead capture + live lead dashboard.
//
// Lead Capture (manual, marketing/B2B source mandatory) writes a Sales Quick
// Capture lead through the locked core's createCaptureLead(), then tags it in
// hlp_dm_lead(origin='manual'). ap_flow leads arrive via modules/ap-flow and
// are tagged origin='ap_flow'.
//
// The dashboard reads those tagged capture rows live: same period window as the
// Sales leaderboard (resolvePeriod), stage counts + per-lead Enquiry number
// (qualified) or agent remark (unqualified). No task-log dependency.
import { getD1Database } from '../../shared/prisma-d1';
import { createCaptureLead, unqualifyCaptureLead, type LeadActor } from '../core/leads';
import { withUnqualifiedStage } from '../enquiries/unqualify';
import { resolvePeriod } from '../../automations/telecalling/service-parts/pure';
import { kolkataDayString } from '../../shared/ist-time';
import { resolveSalesHeadId } from './sales-head';
import {
  deleteDmLeadOrigin,
  enquiryLabelsByIds,
  getDigitalLeadSummary,
  getDmLeadOrigin,
  listDmLeadsInRange,
  recordDmLeadOrigin,
  type DigitalLeadSummary,
} from './store';
import { deleteLeadAttribution, getLeadAttributions } from './attribution-store';
import type { LeadAttribution } from './attribution-pure';
import { isDmCaptureSource, DM_CAPTURE_SOURCES } from './sources';

/** Saved on the Quick Capture row when Digital Marketing deletes an unattended
 *  lead from its dashboard. The capture row is closed, never hard-deleted. */
export const DM_DELETE_REMARK = 'Deleted from Digital Marketing dashboard';

export interface DmCaptureInput {
  sourceName?: unknown;
  rawText?: unknown;
  clientCompany?: unknown;
  contactName?: unknown;
  contactPhone?: unknown;
  contactEmail?: unknown;
  location?: unknown;
  productText?: unknown;
}

export async function createDigitalLeadCapture(
  db: any,
  input: DmCaptureInput,
  actor: LeadActor,
): Promise<{ ok: boolean; id?: string; error?: string; digitalLead?: DigitalLeadSummary | null }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const source = String(input?.sourceName ?? '').trim();
    if (!source) return { ok: false, error: 'source is required' };
    if (!isDmCaptureSource(source)) {
      return { ok: false, error: `source must be one of: ${DM_CAPTURE_SOURCES.join(', ')}` };
    }
    const raw = String(input?.rawText ?? '').trim();
    if (!raw) return { ok: false, error: 'write the lead as it came in' };
    const salesHeadId = await resolveSalesHeadId(db);
    const created = await createCaptureLead(db, {
      sourceName: source,
      sourceRaw: source,
      rawText: raw,
      clientCompany: input?.clientCompany,
      contactName: input?.contactName,
      contactPhone: input?.contactPhone,
      contactEmail: input?.contactEmail,
      location: input?.location,
      productText: input?.productText,
      assignedAgentId: salesHeadId,
    }, actor);
    if (!created.ok || !created.id) return { ok: false, error: created.error ?? 'capture failed' };
    await recordDmLeadOrigin(db, { leadId: created.id, origin: 'manual' });
    const digitalLead = await getDigitalLeadSummary(db, created.id);
    return { ok: true, id: created.id, digitalLead };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'capture failed' };
  }
}

/** Delete an UNATTENDED (stage new) digital lead from the DM dashboard.
 *  Closes the Quick Capture row through locked core unqualify (saved remark,
 *  terminal, audited) and removes its DM tag so it leaves the dashboard. */
export async function deleteDigitalLead(
  db: any,
  leadId: string,
  actor: LeadActor,
): Promise<{ ok: boolean; error?: string; notFound?: boolean }> {
  try {
    if (!db) return { ok: false, error: 'unavailable' };
    const id = String(leadId ?? '').trim();
    if (!id) return { ok: false, error: 'lead is required' };
    const tag = await getDmLeadOrigin(db, id);
    if (!tag) return { ok: false, error: 'Digital lead not found', notFound: true };
    const closed = await unqualifyCaptureLead(db, id, DM_DELETE_REMARK, actor);
    if (!closed.ok) return { ok: false, error: closed.error ?? 'delete failed' };
    await deleteDmLeadOrigin(db, id);
    await deleteLeadAttribution(db, id);
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? 'delete failed' };
  }
}

export interface DmLeadRow {
  id: string;
  leadNo: string;
  stage: string;
  sourceName: string;
  contactName: string;
  clientCompany: string;
  contactPhone: string;
  rawText: string;
  occurredAt: string;
  createdAt: string;
  qualifiedAt: string;
  enquiryId: string;
  enquiryNumber: string;
  estNumber: string;
  reason: string;
  unqualifiedBy: string;
  attribution?: LeadAttribution | null;
}

export async function getDigitalMarketingLeadDashboard(
  dbArg: any,
  query: Record<string, any> = {},
): Promise<any> {
  const db = dbArg ?? getD1Database();
  const today = kolkataDayString();
  const q = { ...(query ?? {}) };
  if (!q.from && !q.to && !q.period) q.period = 'week';
  const win = resolvePeriod(q, today) ?? resolvePeriod({ period: 'week' }, today)!;
  let rows: any[] = await listDmLeadsInRange(db, win.from, win.to);
  rows = await withUnqualifiedStage(db, rows);

  const qualifiedIds = rows
    .filter((r) => String(r?.stage ?? '') === 'qualified' && String(r?.enquiryId ?? ''))
    .map((r) => String(r.enquiryId));
  const labels = await enquiryLabelsByIds(db, qualifiedIds);
  const attributions = await getLeadAttributions(db, rows.map((r) => String(r?.id ?? '')));

  const out: DmLeadRow[] = rows.map((r) => {
    const stage = String(r?.stage ?? '');
    const enquiryId = String(r?.enquiryId ?? '');
    const e = labels.get(enquiryId);
    return {
      id: String(r?.id ?? ''),
      leadNo: String(r?.leadNo ?? ''),
      stage,
      sourceName: String(r?.sourceName ?? ''),
      contactName: String(r?.contactName ?? ''),
      clientCompany: String(r?.clientCompany ?? ''),
      contactPhone: String(r?.contactPhone ?? ''),
      rawText: String(r?.rawText ?? '').slice(0, 2000),
      occurredAt: String(r?.occurredAt ?? ''),
      createdAt: String(r?.createdAt ?? ''),
      qualifiedAt: String(r?.qualifiedAt ?? ''),
      enquiryId: stage === 'qualified' ? enquiryId : '',
      enquiryNumber: stage === 'qualified'
        ? String(e?.enquiryNumber || e?.title || r?.estNumber || '').trim()
        : '',
      estNumber: String(r?.estNumber ?? ''),
      reason: stage === 'unqualified' ? String(r?.reasonDetail ?? '') : '',
      unqualifiedBy: String(r?.unqualifiedBy ?? ''),
      attribution: attributions.get(String(r?.id ?? '')) ?? null,
    };
  });

  const counts = {
    total: out.length,
    new: out.filter((r) => r.stage === 'new').length,
    qualified: out.filter((r) => r.stage === 'qualified').length,
    unqualified: out.filter((r) => r.stage === 'unqualified').length,
  };

  return {
    meta: {
      from: win.from,
      to: win.to,
      label: win.label,
      kind: win.kind,
      clamped: !!win.clamped,
      today,
      generatedAt: new Date().toISOString(),
    },
    counts,
    rows: out,
  };
}
