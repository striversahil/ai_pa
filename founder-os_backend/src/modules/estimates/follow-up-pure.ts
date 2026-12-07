// ─────────────────────────────────────────────────────────────────────────────
// modules/estimates/follow-up-pure.ts — pure half of the in-app follow-up
// comments (Sales → Follow up, 2026-12-07). No I/O; guard
// `estimate-follow-up` bundles this file directly.
//
// Row shape mirrors a Zoho comment so every existing reader keeps working:
//   commentId     `app-<14-digit epoch ms>-<rand>` — sorts after Zoho's numeric
//                 ids and chronologically among themselves (the payload orders
//                 by commentId desc, so the newest app note reads "latest").
//   dateFormatted "DD/MM/YYYY hh:mm AM" in IST — the format sync-core
//                 `commentTsMs` and the Analyzer's age chip parse.
//   dateDescription 'follow-up' — marks the source (Zoho wrote "x ago" here).
// ─────────────────────────────────────────────────────────────────────────────

export const MAX_COMMENT_CHARS = 2000;
export const APP_COMMENT_PREFIX = 'app-';
export const APP_COMMENT_SOURCE = 'follow-up';

export interface CommentRow {
  commentId: string;
  estimateId: string;
  description: string;
  commentedBy: string;
  date: string;
  dateDescription: string;
  dateFormatted: string | null;
}

/** Runner-facing shape: the Zoho comment fields sync-core reads. */
export interface RunnerComment {
  comment_id: string;
  description: string;
  commented_by: string;
  date: string;
  date_description: string;
  date_formatted: string | null;
  comment_type: 'internal';
}

export function httpError(message: string, status: number): Error {
  return Object.assign(new Error(message), { status });
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** IST wall clock as { day: 'YYYY-MM-DD', stamp: 'DD/MM/YYYY hh:mm AM' }. */
export function istStamp(now: Date): { day: string; stamp: string } {
  const ist = new Date(now.getTime() + 5.5 * 60 * 60 * 1000);
  const y = ist.getUTCFullYear();
  const m = pad(ist.getUTCMonth() + 1);
  const d = pad(ist.getUTCDate());
  const h24 = ist.getUTCHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const ampm = h24 < 12 ? 'AM' : 'PM';
  return { day: `${y}-${m}-${d}`, stamp: `${d}/${m}/${y} ${pad(h12)}:${pad(ist.getUTCMinutes())} ${ampm}` };
}

/** Clean + validate the typed note. Throws 400 on empty / too long. */
export function cleanCommentText(raw: unknown): string {
  const text = String(raw ?? '').replace(/\r\n/g, '\n').trim();
  if (!text) throw httpError('comment text required', 400);
  if (text.length > MAX_COMMENT_CHARS) throw httpError(`comment is longer than ${MAX_COMMENT_CHARS} characters`, 400);
  return text;
}

/** Build one app comment row (clock + rand injected). */
export function buildAppComment(input: {
  estimateId: string; text: string; author: string; now: Date; rand: string;
}): CommentRow {
  const { day, stamp } = istStamp(input.now);
  return {
    commentId: `${APP_COMMENT_PREFIX}${pad(input.now.getTime(), 14)}-${input.rand}`,
    estimateId: input.estimateId,
    description: input.text,
    commentedBy: input.author.trim() || 'Sales',
    date: day,
    dateDescription: APP_COMMENT_SOURCE,
    dateFormatted: stamp,
  };
}

/** D1 row → the Zoho comment shape the runner's sync-core expects. */
export function toRunnerComment(row: CommentRow): RunnerComment {
  return {
    comment_id: String(row.commentId),
    description: String(row.description ?? ''),
    commented_by: String(row.commentedBy ?? ''),
    date: String(row.date ?? ''),
    date_description: String(row.dateDescription ?? ''),
    date_formatted: row.dateFormatted ?? null,
    // Every stored row is an internal note; system lines are still dropped by
    // sync-core's phrase filter (isSystemGeneratedComment).
    comment_type: 'internal',
  };
}
