import { logStatement } from '../shared/core-log';
import type { MeResponse } from '../modules/auth/types';

// Only Hono's registered template is permitted here. Never log a URL, query,
// resolved path parameter, request body, header or response. Do not audit the
// observer itself: the console polls, and a read of the trail must not grow it.
export async function recordRead(db: D1Database, template: string, me: MeResponse): Promise<void> {
  if (!db?.prepare || !template?.startsWith('/api/')) return;
  if (/^\/api\/(?:ops|audit|auth|events|health|status|app-version)(?:\/|$)/.test(template)) return;
  if (template.includes('?') || template.includes('#')) return;
  try {
    await logStatement(db, {
      domain: 'api-access', eventType: 'api.read', action: 'read',
      entityType: template, entityId: '', source: 'API', actorType: 'USER',
      actorId: me.actingAs?.id || me.user.id,
    }).run();
  } catch {
    console.error('[capture] read event could not be recorded');
  }
}
