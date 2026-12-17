// enquiry/merge.ts — list→store media preservation (single source of truth).
//
// WHY: backend list/queue payloads STRIP items[].media BYTES for size
// (`redaction.ts` stripQueueMediaUrls) — only single-row reads
// (`GET /api/enquiries/:id`) carry full media. Every dashboard hydrates a row
// on open (mergeSingle / fetchSelFull), but the NEXT background merge — the
// 60s poll, a live 'enquiries'/'data-changed' event, or a KV-cached queue
// refetch — replaces that hydrated row with the media-less list copy, and the
// open photo silently vanishes ("shows once, gone after the cache API hit").
//
// Mirror of the backend write-path guard (`modules/enquiries/update.ts`
// isStaleEmpty, :379 + reference-media :170): an item whose INCOMING media is
// EMPTY must never overwrite stored media bytes. Incoming non-empty media
// always wins (fresh upload or a real removal). Pure + framework-free so all
// three surfaces (sales tracker, procurement queue, management review) share
// one rule. Keep in sync with the backend strip.
import type { Enquiry, EnquiryItem, EnquiryMedia } from '../types';

const mediaKey = (m: EnquiryMedia): string => `${m?.type ?? 'image'}:${String(m?.url ?? '')}`;
const isLockerUrl = (m: EnquiryMedia): boolean => !String(m?.url ?? '').startsWith('data:');
const itemIdentity = (it: EnquiryItem): string =>
  `${String(it?.name ?? '').trim()}|${String(it?.qty ?? '').trim()}|${String(it?.spec ?? '').trim()}`;

/** Carry stored media over one incoming media-stripped item. Returns the
 *  incoming item unchanged when no carry is needed (referential identity).
 *  Loop attachments merge per record BY ID — media bytes only, never the
 *  record itself: status/answer/holder/text are server truth. Replacing the
 *  whole array with the stale local copy un-registers answers (a text-only
 *  answer carries no media, so the stale open loop always won). */
export function mergeItemMedia(stored: EnquiryItem | undefined, incoming: EnquiryItem): EnquiryItem {
  if (!stored) return incoming;
  const inMedia = incoming.media ?? [];
  const stMedia = stored.media ?? [];
  // Never resurrect legacy embedded data: bytes (megabytes) — only short
  // locker URLs are safe to carry (same filter the backend applies).
  const stById = new Map((stored.loops ?? []).map((l) => [String((l as any)?.id ?? ''), l]));
  let loopsChanged = false;
  const mergedLoops = (incoming.loops ?? []).map((l) => {
    const st = stById.get(String((l as any)?.id ?? ''));
    if (!st) return l;
    // Fill missing bytes from the stored twin; incoming non-empty wins.
    const fill = (cur: EnquiryMedia[] | undefined, was: EnquiryMedia[] | undefined): EnquiryMedia[] | undefined => {
      if ((cur ?? []).length > 0) return undefined;
      const w = (was ?? []).filter(isLockerUrl);
      return w.length > 0 ? w : undefined;
    };
    const m = fill(l.media, (st as any).media);
    const am = (l as any).answer ? fill((l as any).answer.media, (st as any).answer?.media) : undefined;
    if (m === undefined && am === undefined) return l;
    loopsChanged = true;
    return {
      ...l,
      ...(m !== undefined ? { media: m } : {}),
      ...((l as any).answer && am !== undefined ? { answer: { ...(l as any).answer, media: am } } : {}),
    };
  });
  const carryMedia = inMedia.length === 0 && stMedia.length > 0;
  if (!carryMedia && !loopsChanged) return incoming;
  return {
    ...incoming,
    ...(carryMedia ? { media: stMedia } : {}),
    ...(loopsChanged ? { loops: mergedLoops } : {}),
  };
}

/** Preserve stored item media on `fresh` when it arrived stripped.
 *  Items pair by (name|qty|spec) identity first — greedy, so duplicate lines
 *  match in order — then by index when the arrays align. */
export function preserveItemMedia(stored: Enquiry | null | undefined, fresh: Enquiry): Enquiry {
  const prevItems = stored?.items;
  const items = fresh?.items;
  if (!prevItems || prevItems.length === 0 || !Array.isArray(items) || items.length === 0) return fresh;
  const byId = new Map<string, EnquiryItem[]>();
  for (const it of prevItems) {
    const k = itemIdentity(it);
    const q = byId.get(k);
    if (q) q.push(it); else byId.set(k, [it]);
  }
  let changed = false;
  const merged = items.map((it, i) => {
    const q = byId.get(itemIdentity(it));
    const match = (q && q.length ? q.shift() : undefined)
      ?? (prevItems.length === items.length ? prevItems[i] : undefined);
    const out = mergeItemMedia(match, it);
    if (out !== it) changed = true;
    return out;
  });
  return changed ? { ...fresh, items: merged } : fresh;
}

const stamp = (e: Enquiry | null | undefined): number => {
  const t = Date.parse(String((e as any)?.updatedAt ?? ''));
  return Number.isFinite(t) ? t : 0;
};

/** True when `incoming` is an OLDER copy of the row already held (its
 *  updatedAt is earlier). Such a copy comes from a response that left the
 *  server before the save the screen already shows — it must never replace
 *  it (fix 2026-12-17: saves "undoing themselves" on screen). Every write
 *  bumps updatedAt server-side (store-parts/io.ts, revision.ts). */
export function isOlderCopy(held: Enquiry | null | undefined, incoming: Enquiry): boolean {
  return !!held && stamp(incoming) > 0 && stamp(incoming) < stamp(held);
}

/** Preserve hydrated media across an array merge: each `fresh` row pairs with
 *  the stored row of the same id. Used by the store's `merge` branches (polls,
 *  live events, queue refetches) so a list payload can't un-hydrate an open row
 *  — and can't roll a row back to an older copy (isOlderCopy). */
export function preserveRowsMedia(stored: Enquiry[], fresh: Enquiry[]): Enquiry[] {
  if (!Array.isArray(fresh) || fresh.length === 0 || !Array.isArray(stored) || stored.length === 0) return fresh;
  const byId = new Map(stored.map((e) => [e.id, e] as const));
  return fresh.map((row) => {
    const prev = byId.get(row.id);
    if (!prev) return row;
    if (isOlderCopy(prev, row)) return prev;
    return preserveItemMedia(prev, row);
  });
}
