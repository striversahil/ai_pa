// modules/chat/mention-notify.ts — in-app bell for @-tagged users.
//
// notifyUsers is pull-model (no push, no quiet-hours issue). Best-effort:
// resolves auth_user ids to HR employee keys via the org join (email first,
// core link fallback) and never throws into sends/edits.
import { notifyUsers } from "../core/notify";
import { employeeKeyForAuthUser, employeeKeyForEmail } from "../notifications/store";

export async function notifyMentioned(
  db: any,
  opts: {
    channelLabel: string;
    messageId: number;
    senderId: string;
    senderName: string;
    body: string;
    mentionedIds: string[];
  },
): Promise<void> {
  try {
    const ids = [...new Set(opts.mentionedIds.map(String).filter(Boolean))].filter((id) => id !== String(opts.senderId));
    if (!db || ids.length === 0) return;
    const emailRows = (await db
      .prepare(`SELECT id, email FROM auth_user WHERE id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .all()
      .catch(() => null)) as any;
    const items: Array<{ employeeId: string; title: string; body?: string; entityType?: string; entityId?: string }> = [];
    for (const row of ((emailRows?.results ?? []) as any[])) {
      const key = (await employeeKeyForEmail(db, row.email ?? "")) || (await employeeKeyForAuthUser(db, row.id));
      if (!key) continue;
      items.push({
        employeeId: key,
        title: `${opts.senderName} mentioned you in ${opts.channelLabel}`,
        body: String(opts.body || "(attachment)").slice(0, 200),
        entityType: "chat_message",
        entityId: String(opts.messageId),
      });
    }
    if (items.length) await notifyUsers(items, String(opts.senderId));
  } catch {
    /* mention notify never blocks the send */
  }
}
