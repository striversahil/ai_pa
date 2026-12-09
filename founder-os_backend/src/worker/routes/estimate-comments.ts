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
import { requireSecret, notifyLive, type Bindings } from '../context';
import { getViewer } from '../viewer';
import { readBody, writeError } from '../http';
import { rosterAuthorName as authorFor } from '../../modules/telecalling/self-roster';
import { addFollowUpComment, commentsForEstimates } from '../../modules/estimates/follow-up';
import { invalidateDerivedEstimateCaches } from '../../shared/estimates-cache';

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
