// modules/ops/notify.ts — create in-app notifications AND push the live hint.
//
// The root cause of "notifications weren't arriving live" (§11.0 #1):
// `notifyUsers()` inserts core_notification rows but never broadcasts, so the
// bell only updated on the 30 s poll. This wrapper keeps the single writer
// (`modules/core/notify.ts`, locked) as the only thing that INSERTs, and adds
// the scoped `notifications` broadcast after a successful create.
import { notifyUsers, type NotifyItem } from '../core/notify';
import { broadcastToEnv } from './live';
import { employeeTag } from './identity';

export type { NotifyItem };

/**
 * Insert notifications (via core notifyUsers) then broadcast one scoped
 * `notifications` frame per recipient tag. Returns the number created.
 * Never throws: a failed insert returns 0, a failed broadcast is ignored.
 */
export async function notifyAndBroadcast(
  env: any,
  items: NotifyItem[],
  actorId?: string | null,
  opts: { waitUntil?: (p: Promise<unknown>) => void } = {},
): Promise<number> {
  const created = await notifyUsers(items, actorId);
  if (created > 0) {
    const tags = [...new Set((items ?? []).map((i) => employeeTag(String(i?.employeeId ?? ''))).filter(Boolean))];
    broadcastToEnv(env, 'notifications', { count: created }, { tags, waitUntil: opts.waitUntil });
  }
  return created;
}