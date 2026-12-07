// ─────────────────────────────────────────────────────────────────────────────
// routes/estimate-comments.ts — Sales → Follow up comments (2026-12-07).
//
// Comments are written in-app (Zoho comments are no longer synced). Same
// audience as the Analyzer that reads them: root/admin or the `telecalling`
// scope. Logic lives in modules/estimates/follow-up.ts.
//   POST /api/estimates/:id/comments        — add one note (viewer)
//   POST /api/runner/zoho/comments/read     — comments for the AI pass (runner)
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { deps, requireSecret, notifyLive, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { resolveSelfTelecallerId } from '../../modules/telecalling/self-roster';
import { addFollowUpComment, commentsForEstimates } from '../../modules/estimates/follow-up';
import { invalidateDerivedEstimateCaches } from '../../shared/estimates-cache';

/** Author label: the roster name when the viewer is sales staff (the AI
 *  attributes notes by roster name), else the login's name / e-mail. */
async function authorFor(me: any): Promise<string> {
  try {
    const id = await resolveSelfTelecallerId(me);
    if (id) {
      const row: any = await deps().prisma.telecaller.findUnique({ where: { id }, select: { name: true } });
      if (row?.name) return String(row.name);
    }
  } catch { /* fall back to the login identity */ }
  return String(me?.user?.name || me?.user?.email || 'Sales');
}

export function registerEstimateCommentRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.post('/api/estimates/:id/comments', async (c) => {
    const viewer = await getViewer(c);
    if (!viewer.me) return c.json({ error: 'Authentication required' }, 401);
    if (!viewer.isAdmin && !viewer.has('telecalling')) return c.json({ error: 'sales access required' }, 403);
    try {
      const body = await readBody(c);
      const comment = await addFollowUpComment({ estimateId: c.req.param('id'), text: body?.text, author: await authorFor(viewer.me) });
      await invalidateDerivedEstimateCaches();
      notifyLive(c, { type: 'estimates', comment: { estimateId: comment.estimateId } });
      return c.json({ ok: true, comment });
    } catch (e) {
      return writeError(c, e, 'comment failed');
    }
  });

  app.post('/api/runner/zoho/comments/read', async (c) => {
    if (!requireSecret(c)) return c.text('Unauthorized', 401);
    const body = await readBody(c);
    return c.json({ byEstimate: await commentsForEstimates(body?.estimateIds) });
  });
}
