// routes/lms.ts — Sales Academy (LMS): curriculum reader, progress, answers,
// leaderboard and root-only JSON import. Worker-only.
import type { Hono } from 'hono';
import { adminScopeError, notifyLive, type Bindings } from '../context';
import { readBody, writeError } from '../http';
import { validateCourse } from '../../modules/lms/validate';
import { inspectCourse, diffAgainstActive, publishCourse, rollbackVersion } from '../../modules/lms/import';
import { bulkAddModules, bulkDeleteModules, exportActiveCourse, getModuleSource, updateModule } from '../../modules/lms/modules';
import { listVersions, getActiveVersion } from '../../modules/lms/store';
import {
  actorOf, getCardForUser, getLeaderboard, getModuleQuizForUser, getOutline,
  getProgressReport, markCardProgress, submitAnswer,
} from '../../modules/lms/service';
import { requireLmsRoot, requireSalesRead } from './sales-read-access';

const MAX_IMPORT_BYTES = 3_000_000;

function lmsError(c: any, e: unknown) {
  const errs = (e as any)?.errors;
  if (Array.isArray(errs)) return c.json({ error: (e as any)?.message ?? 'Invalid input', errors: errs }, ((e as any)?.status ?? 400) as any);
  try { return adminScopeError(c, e); } catch { return writeError(c, e, 'LMS request failed'); }
}

export function registerLmsRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/lms/outline', async (c) => {
    try {
      const me = await requireSalesRead(c);
      return c.json(await getOutline(c.env.DB, me.user.id));
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/progress', async (c) => {
    try {
      const me = await requireSalesRead(c);
      return c.json(await getProgressReport(c.env.DB, me.user.id));
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/cards/:cardId', async (c) => {
    try {
      const me = await requireSalesRead(c);
      return c.json(await getCardForUser(c.env.DB, c.req.param('cardId'), me.user.id));
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/modules/:moduleId/quiz', async (c) => {
    try {
      const me = await requireSalesRead(c);
      return c.json(await getModuleQuizForUser(c.env.DB, c.req.param('moduleId'), me.user.id));
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/cards/:cardId/progress', async (c) => {
    try {
      const me = await requireSalesRead(c);
      const body = await readBody<any>(c);
      const out = await markCardProgress(c.env.DB, c.req.param('cardId'), me.user.id, String(body?.status ?? ''), actorOf(me));
      notifyLive(c, { type: 'lms', action: 'progress', cardId: out.cardId });
      return c.json(out);
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/questions/:questionId/answer', async (c) => {
    try {
      const me = await requireSalesRead(c);
      const body = await readBody<any>(c);
      const out = await submitAnswer(c.env.DB, c.req.param('questionId'), me.user.id, body?.answer, actorOf(me));
      notifyLive(c, { type: 'lms', action: 'answer', questionId: out.questionId });
      return c.json(out);
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/export', async (c) => {
    try {
      await requireLmsRoot(c);
      return c.json(await exportActiveCourse(c.env.DB));
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/modules/:moduleId/source', async (c) => {
    try {
      await requireLmsRoot(c);
      return c.json(await getModuleSource(c.env.DB, c.req.param('moduleId')));
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/modules/:moduleId/update', async (c) => {
    try {
      const me = await requireLmsRoot(c);
      const body = await readBody<any>(c);
      const raw = body?.module !== undefined ? body.module : body;
      const out = await updateModule(c.env.DB, c.req.param('moduleId'), raw, actorOf(me), String(body?.sectionId ?? ''));
      notifyLive(c, { type: 'lms', action: 'module-edited', versionId: out.id });
      return c.json({ ok: true, ...out });
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/leaderboard', async (c) => {
    try {
      const me = await requireSalesRead(c);
      return c.json(await getLeaderboard(c.env.DB, me.user.id, String(c.req.query('section') ?? '')));
    } catch (e) { return lmsError(c, e); }
  });

  app.get('/api/lms/versions', async (c) => {
    try {
      await requireLmsRoot(c);
      const [versions, active] = await Promise.all([listVersions(c.env.DB), getActiveVersion(c.env.DB)]);
      return c.json({ versions, activeId: active?.id ?? '' });
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/import', async (c) => {
    try {
      const me = await requireLmsRoot(c);
      const length = Number(c.req.header('content-length') || 0);
      if (length > MAX_IMPORT_BYTES) return c.json({ error: 'LMS JSON is larger than the 3 MB import limit' }, 413);
      const body = await readBody<any>(c);
      const raw = body?.course !== undefined ? body.course : body;
      const checked = validateCourse(raw);
      if (!checked.ok) return c.json({ error: 'Invalid LMS JSON', errors: checked.errors }, 400);
      const actor = actorOf(me);
      if (c.req.query('dryRun') === '1') {
        const [diff, inspected] = await Promise.all([
          diffAgainstActive(c.env.DB, checked.course), Promise.resolve(inspectCourse(checked.course)),
        ]);
        return c.json({ valid: true, ...inspected, diff });
      }
      const published = await publishCourse(c.env.DB, checked.course, actor);
      notifyLive(c, { type: 'lms', action: 'published', versionId: published.id });
      return c.json({ ok: true, ...published });
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/modules/bulk-add', async (c) => {
    try {
      const me = await requireLmsRoot(c);
      const body = await readBody<any>(c);
      const out = await bulkAddModules(c.env.DB, String(body?.sectionId ?? ''), body?.modules, actorOf(me));
      notifyLive(c, { type: 'lms', action: 'modules-added', versionId: out.id });
      return c.json({ ok: true, ...out });
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/modules/bulk-delete', async (c) => {
    try {
      const me = await requireLmsRoot(c);
      const body = await readBody<any>(c);
      const out = await bulkDeleteModules(c.env.DB, body?.moduleIds, actorOf(me));
      notifyLive(c, { type: 'lms', action: 'modules-deleted', versionId: out.id });
      return c.json({ ok: true, ...out });
    } catch (e) { return lmsError(c, e); }
  });

  app.post('/api/lms/versions/:versionId/activate', async (c) => {
    try {
      const me = await requireLmsRoot(c);
      const out = await rollbackVersion(c.env.DB, c.req.param('versionId'), actorOf(me));
      notifyLive(c, { type: 'lms', action: 'rollback', versionId: out.id });
      return c.json({ ok: true, ...out });
    } catch (e) { return lmsError(c, e); }
  });
}
