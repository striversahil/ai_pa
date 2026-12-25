// ─────────────────────────────────────────────────────────────────────────────
// routes/auth.ts — Google OAuth + user/role/scope admin API.
// ─────────────────────────────────────────────────────────────────────────────
import type { Hono } from 'hono';
import { authStore, publicOrigin, isSecure, AuthRoutes, type Bindings } from '../context';
import { readBody } from '../http';
import { getViewerMe } from '../viewer';
import { resolveEmployeeAccess } from '../../modules/auth/employee-access';

const setCookies = (c: any, v?: string | string[]) => {
  for (const one of v ? [v].flat() : []) c.header('Set-Cookie', one, { append: true });
};

export function registerAuthRoutes(app: Hono<{ Bindings: Bindings }>): void {
  app.get('/api/auth/google', async (c) => {
    const r = await AuthRoutes.authLogin(c.env, publicOrigin(c), c.req.header('cookie') ?? null, isSecure(c));
    setCookies(c, r.setCookie);
    if (r.redirect) return c.redirect(r.redirect);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/auth/google/callback', async (c) => {
    const r = await AuthRoutes.authCallback(c.env, authStore(c), c.req.query('code') ?? null, publicOrigin(c), isSecure(c),
      c.req.query('state') ?? null, c.req.header('cookie') ?? null);
    setCookies(c, r.setCookie);
    if (r.redirect) return c.redirect(r.redirect);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/auth/me', async (c) => {
    // Resolved through the viewer (not the raw session) so a root "view as"
    // overlay returns the TARGET's identity + `actingAs` here too — the frontend
    // rebuilds its whole sidebar/permissions from this one payload.
    const me = await getViewerMe(c);
    if (!me) return c.json({ error: 'Not authenticated' }, 401);
    if (!me.isRoot) {
      const access = await resolveEmployeeAccess(me, (c.env as any)?.DB).catch(() => ({ status: 'unlinked' as const }));
      if (access.status === 'inactive') {
        return c.json({ error: 'Your employee account is inactive in HR. Contact HR to reactivate it.', code: 'EMPLOYEE_INACTIVE' }, 403);
      }
    }
    return c.json(me);
  });
  app.post('/api/auth/logout', async (c) => {
    const r = await AuthRoutes.authLogout(authStore(c), c.req.header('cookie') ?? null, isSecure(c));
    setCookies(c, r.setCookie);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/auth/users', async (c) => {
    const r = await AuthRoutes.authListUsers(authStore(c), c.req.header('cookie') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/auth/users/:id', async (c) => {
    // Worker-only (Express is frozen — no mirror).
    const r = await AuthRoutes.authDeleteUser(authStore(c), c.req.header('cookie') ?? null, c.req.param('id') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/auth/scopes', async (c) => {
    const r = await AuthRoutes.authListScopes(authStore(c), c.req.header('cookie') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.post('/api/auth/scopes', async (c) => {
    const r = await AuthRoutes.authCreateScope(authStore(c), c.req.header('cookie') ?? null, await readBody(c));
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/auth/scopes/:key', async (c) => {
    const r = await AuthRoutes.authDeleteScope(authStore(c), c.req.header('cookie') ?? null, c.req.param('key') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.put('/api/auth/users/:id/scopes', async (c) => {
    const body = await readBody(c);
    const r = await AuthRoutes.authSetUserScopes(authStore(c), c.req.header('cookie') ?? null, c.req.param('id') ?? null, body.keys || []);
    return c.json(r.body, r.status as any);
  });
  app.get('/api/auth/roles', async (c) => {
    const r = await AuthRoutes.authListRoles(authStore(c), c.req.header('cookie') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.post('/api/auth/roles', async (c) => {
    const r = await AuthRoutes.authCreateRole(authStore(c), c.req.header('cookie') ?? null, await readBody(c));
    return c.json(r.body, r.status as any);
  });
  app.delete('/api/auth/roles/:key', async (c) => {
    const r = await AuthRoutes.authDeleteRole(authStore(c), c.req.header('cookie') ?? null, c.req.param('key') ?? null);
    return c.json(r.body, r.status as any);
  });
  app.put('/api/auth/roles/:key', async (c) => {
    // Worker-only (Express is frozen — no mirror). Root-only: rename/re-scope
    // a role and set its ONE chart position (Users & Permissions mapping).
    const r = await AuthRoutes.authUpdateRole(authStore(c), c.req.header('cookie') ?? null, c.req.param('key') ?? null, await readBody(c));
    return c.json(r.body, r.status as any);
  });
  app.put('/api/auth/users/:id/roles', async (c) => {
    const body = await readBody(c);
    const r = await AuthRoutes.authSetUserRoles(authStore(c), c.req.header('cookie') ?? null, c.req.param('id') ?? null, body.keys || []);
    return c.json(r.body, r.status as any);
  });
  app.put('/api/auth/users/:id/profile', async (c) => {
    // Worker-only (Express is frozen — no mirror). Display-name override:
    // display only, never access. Position is HR-owned (PUT /api/org/people/:id).
    const body = await readBody(c);
    const r = await AuthRoutes.authSetUserProfile(authStore(c), c.req.header('cookie') ?? null, c.req.param('id') ?? null, body ?? {});
    return c.json(r.body, r.status as any);
  });
}