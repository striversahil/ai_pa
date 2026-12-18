// ─────────────────────────────────────────────────────────────────────────────
// worker/workspace-data.ts — Hono adapter for modules/workspaces/service.
//
// One handler body for both
//   GET /api/session/workspaces/:slug/data   (routes/session.ts — canonical)
//   GET /api/automations/:slug/data          (routes/automations.ts — deprecated alias)
// so the two paths can never drift.
// ─────────────────────────────────────────────────────────────────────────────
import { deps, getEntryOrReload } from './context';
import { getViewerMe } from './viewer';
import { getWorkspaceData } from '../modules/workspaces/service';
import { workspaceResolvers } from '../modules/workspaces/resolvers';

export async function serveWorkspaceData(c: any, rawSlug: string): Promise<Response> {
  const { AutomationEngine } = deps();
  const t0 = Date.now();
  const timing: Record<string, number> = {};
  const result = await getWorkspaceData({
    rawSlug,
    query: { ...c.req.query() },
    engine: {
      isLoaded: (slug) => !!AutomationEngine.get(slug),
      reload: (slug) => getEntryOrReload(slug),
      getData: (slug, query) => AutomationEngine.getData(slug, query, (p) => {
        try { c.executionCtx.waitUntil(p); } catch { void p.catch(() => undefined); }
      }),
    },
    resolvers: workspaceResolvers(() => getViewerMe(c)),
    timing,
  });
  const res = c.json(result.body as any, result.status as any);
  try {
    const prev = res.headers.get('Server-Timing');
    const parts = [
      prev,
      `workspace;dur=${Date.now() - t0}`,
      timing.load !== undefined ? `load;dur=${timing.load}` : '',
      timing.scope !== undefined ? `scope;dur=${timing.scope}` : '',
      timing.data !== undefined ? `data;dur=${timing.data}` : '',
    ].filter(Boolean).join(', ');
    res.headers.set('Server-Timing', parts);
  } catch { /* immutable response */ }
  return res;
}
