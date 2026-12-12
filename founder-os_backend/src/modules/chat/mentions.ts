// modules/chat/mentions.ts — @-mention helpers (pure: no io, no imports).
//
// Mentions are stored as a JSON array of auth_user ids on ChatMessage.mentions
// (same TEXT-column pattern as attachments). The body keeps the plain @Name
// text the sender typed; the id array is the source of truth so renames and
// duplicate display names can never break a highlight or misfire a notify.

export const MAX_MENTIONS = 20;

/** Parse a mentions column / payload value into clean id strings. */
export function parseMentionIds(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map((v) => String(v ?? "")).filter(Boolean);
  if (typeof raw !== "string" || !raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v ?? "")).filter(Boolean) : [];
  } catch {
    return [];
  }
}

/**
 * Keep only ids that may be tagged: channel members, never the sender, never
 * root (root is not a chat participant). Order-stable, de-duplicated, capped.
 */
export function sanitizeMentionIds(
  ids: unknown,
  opts: { memberIds: Array<string | unknown>; senderId: string; rootIds?: Set<string> | string[] },
): string[] {
  const members = new Set(opts.memberIds.map((v) => String(v ?? "")));
  const roots = new Set([...(opts.rootIds ?? [])].map((v) => String(v ?? "")));
  const sender = String(opts.senderId ?? "");
  const out: string[] = [];
  for (const id of parseMentionIds(ids)) {
    if (!id || id === sender || roots.has(id)) continue;
    if (!members.has(id)) continue;
    if (!out.includes(id)) out.push(id);
    if (out.length >= MAX_MENTIONS) break;
  }
  return out;
}

/** Ids present in `next` but not in `prev` — edits only notify fresh tags. */
export function diffMentions(prev: string[], next: string[]): string[] {
  const before = new Set(prev.map(String));
  return next.map(String).filter((id) => id && !before.has(id));
}
