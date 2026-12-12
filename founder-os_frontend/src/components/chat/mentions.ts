"use client";

/** Pure @-mention composer helpers (mirror: BE modules/chat/mentions.ts). */

export interface MentionQuery {
  query: string;
  /** Index of the '@' in the full text. */
  start: number;
}

/**
 * Detect an in-progress @-token ending at the caret. Matches at text start
 * or after whitespace/'(' only, so emails (foo@bar) never trigger.
 */
export function findMentionQuery(text: string, caret: number): MentionQuery | null {
  const before = text.slice(0, Math.max(0, Math.min(caret, text.length)));
  const m = /(^|[\s(])@([A-Za-z0-9_.]*)$/.exec(before);
  if (!m) return null;
  return { query: m[2], start: (m.index ?? 0) + m[1].length };
}

/** Splice `@Name ` over the token and return the new caret. */
export function insertMention(text: string, caret: number, start: number, name: string): { text: string; caret: number } {
  const display = `@${name} `;
  return { text: text.slice(0, start) + display + text.slice(caret), caret: start + display.length };
}

/**
 * Drop tagged ids whose `@Name` no longer appears in the text (user edited
 * it away). Ids without a known name are kept — they can't be verified.
 */
export function pruneMentions(body: string, ids: string[], names: Map<string, string>): string[] {
  const lower = body.toLowerCase();
  return ids.filter((id) => {
    const name = names.get(id);
    if (!name) return true;
    return lower.includes(`@${name.toLowerCase()}`);
  });
}

/** Candidates matching the query (case-insensitive substring), capped. */
export function filterMentionCandidates<T extends { id: string; name: string }>(users: T[], query: string, limit = 8): T[] {
  const q = query.trim().toLowerCase();
  const list = q ? users.filter((u) => u.name.toLowerCase().includes(q)) : users;
  return list.slice(0, limit);
}
