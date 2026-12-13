// ─────────────────────────────────────────────────────────────────────────────
// modules/estimates/follow-up.ts — in-app follow-up comments on estimates
// (Sales → Follow up tab, 2026-12-07). I/O half; pure rules live in
// follow-up-pure.ts (re-exported here).
//
// Comments are now written HERE, not in Zoho. They land in the same `Comment`
// table the Zoho sync used to fill, so the Analyzer timeline (/api/estimates)
// and the AI pass (scripts/zoho-sent-runner.js, which reads them back through
// POST /api/runner/zoho/comments/read) pick them up with no second store.
// ─────────────────────────────────────────────────────────────────────────────
import { prisma } from '../../shared/prisma';
import {
  buildAppComment, cleanCommentText, httpError, toRunnerComment,
  type CommentRow, type RunnerComment,
} from './follow-up-pure';
import { logEstimateFollowUp } from './audit';

export * from './follow-up-pure';

/** Save one follow-up note on an existing estimate. 404 when unknown. */
export async function addFollowUpComment(input: {
  estimateId: string; text: unknown; author: string;
}): Promise<CommentRow> {
  const text = cleanCommentText(input.text);
  const estimateId = String(input.estimateId ?? '').trim();
  const est = await prisma.estimate.findUnique({ where: { estimateId }, select: { estimateId: true } });
  if (!est) throw httpError('estimate not found', 404);
  const row = buildAppComment({
    estimateId, text, author: input.author, now: new Date(),
    rand: Math.random().toString(36).slice(2, 8),
  });
  await prisma.comment.create({ data: row });
  // The Comment row is the prose store; the audit trail records the fact (who
  // noted what on which estimate). Best-effort, never blocks the save.
  await logEstimateFollowUp({
    estimateId, author: String(input.author ?? ''), text, createdAt: String(row.dateFormatted ?? row.date ?? new Date().toISOString()),
  }).catch(() => {});
  return row;
}

/** Every stored comment for the given estimates, keyed by estimate (runner read). */
export async function commentsForEstimates(ids: unknown): Promise<Record<string, RunnerComment[]>> {
  const list = [...new Set((Array.isArray(ids) ? ids : []).map((v) => String(v ?? '').trim()).filter(Boolean))];
  const out: Record<string, RunnerComment[]> = {};
  for (const id of list) out[id] = [];
  for (let i = 0; i < list.length; i += 80) {
    const rows = await prisma.comment.findMany({ where: { estimateId: { in: list.slice(i, i + 80) } } });
    for (const r of rows as CommentRow[]) (out[r.estimateId] ||= []).push(toRunnerComment(r));
  }
  return out;
}
