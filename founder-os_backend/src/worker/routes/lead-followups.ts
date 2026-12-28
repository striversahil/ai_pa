// ─────────────────────────────────────────────────────────────────────────────
// routes/lead-followups.ts — Quick Capture follow-up thread API.
// Shared sales desk access; follow-ups are per capture lead and mirror into
// the linked enquiry's sales comment thread once qualified.
//   GET  /api/leads/capture/:id/followups
//   POST /api/leads/capture/:id/followups
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { enquirySend, notifyLive, LiveEvent, type Bindings } from '../context';
import { readBody } from '../http';
import { getViewerMe } from '../viewer';
import { canUseCaptureDesk } from '../../modules/lead-followups/access';
import { addLeadFollowup, getCaptureLeadRef, listFollowups } from '../../modules/lead-followups/service';

export function registerLeadFollowupRoutes(app: Hono<{ Bindings: Bindings }>): void {
  const viewer = async (c: any) => {
    const me = await getViewerMe(c);
    if (!me) return { me: null as any, error: c.json({ error: 'Authentication required' }, 401) };
    if (!canUseCaptureDesk(me)) return { me: null as any, error: c.json({ error: 'sales access required' }, 403) };
    return { me, error: null as any };
  };

  app.get('/api/leads/capture/:id/followups', async (c) => {
    try {
      const v = await viewer(c);
      if (v.error) return v.error;
      const lead = await getCaptureLeadRef(c.env.DB, c.req.param('id') ?? '');
      if (!lead || !lead.stage) return c.json({ error: 'lead not found' }, 404);
      return c.json({ followups: await listFollowups(c.env.DB, lead.id) });
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'follow-ups unavailable' }, 500);
    }
  });

  app.post('/api/leads/capture/:id/followups', async (c) => {
    try {
      const v = await viewer(c);
      if (v.error) return v.error;
      const lead = await getCaptureLeadRef(c.env.DB, c.req.param('id') ?? '');
      if (!lead || !lead.stage) return c.json({ error: 'lead not found' }, 404);
      const actor = {
        id: String(v.me.user?.id ?? v.me.user?.email ?? ''),
        name: String(v.me.user?.name ?? v.me.user?.email ?? 'agent'),
      };
      const out = await addLeadFollowup(c.env.DB, lead, await readBody(c), actor);
      if (!out.ok) return c.json({ error: out.error }, 400);
      notifyLive(c, { type: LiveEvent.Leads, action: 'followup', id: lead.id });
      const mirrored = out.result.mirroredCommentIds;
      if (out.result.enquiryId && mirrored.length) {
        enquirySend(c, { live: { type: LiveEvent.Enquiries, extra: { action: 'comment', enquiryId: out.result.enquiryId, id: mirrored[0] } } });
      }
      return c.json({ ok: true, followup: out.result.followup, mirrored: mirrored.length }, 201);
    } catch (e: any) {
      return c.json({ error: e?.message ?? 'follow-up failed' }, 500);
    }
  });
}
