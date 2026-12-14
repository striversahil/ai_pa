// vision-intake phase-2 matching: stored rows → the router's lines.
// Extracted from vision-intake-parts/io.ts so the pass order is unit-tested
// (scripts/guards/enquiry-intake-split.test.mjs) instead of only living in a
// 680-line orchestrator. Pure: no I/O, no imports.

export interface IntakeMatchLine {
  name: string;
  verbatim: string;
}

/** Unicode-aware key: Devanagari (जाली) and other scripts survive; Latin
 *  behaviour is unchanged (the old [^a-z0-9] erased non-Latin names). */
export const normPhaseName = (s: unknown): string =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

export type MatchEligibility = (storedItem: any, index: number) => boolean;

/**
 * Six passes, exact before fuzzy, each index consumed once:
 *  1. exact normalized-name equality (stored name === line name);
 *  2. longest 'stored starts with line name' (stored names often carry dims/
 *     spec suffixes the router split off — 'Lift Bend 4 118 MM Dia ...' vs
 *     'Lift Bend');
 *  3. product-gated merge: grade-like rows take the line that hit the same
 *     grade product, otherwise the line must START the stored name AND every
 *     stored token must appear in the hit product's name ('Pipe' never merges
 *     a 'Pipe Ring' line about something else);
 *  4. identical-twin reuse (two equal stored rows, one line);
 *  5. line name → stored name (position-independent key of what phase 1
 *     stored: the split's own name);
 *  6. last resort on the stored content: a line whose verbatim sits INSIDE
 *     the stored name (≥2 words, longest wins).
 *
 * `storedItems[i].name` is what phase 1 persisted (the client's own wording
 * unless the router adapted it), and `lines[i]` is the router's line, so pass
 * 5 never drifts; pass 6 covers rows stored by an older build.
 */
export function matchStoredToLines(
  storedItems: any[],
  lines: IntakeMatchLine[],
  kypItems: (string | undefined)[],
  isEligible: MatchEligibility,
  gradeHitFor: (storedItem: any) => { item: string } | null,
): number[] {
  const matchIdx: number[] = new Array(storedItems.length).fill(-1);
  const lineQueues = new Map<string, number[]>();
  const storedNameQueues = new Map<string, number[]>();
  const push = (m: Map<string, number[]>, k: string, v: number) => {
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(v);
  };
  lines.forEach((l, i) => {
    const k = normPhaseName(l?.name || l?.verbatim);
    if (k) push(lineQueues, k, i);
  });
  storedItems.forEach((it, si) => {
    const k = normPhaseName(it?.name);
    if (k) push(storedNameQueues, k, si);
  });
  const consumedKey = new Map<string, number>();
  const eligible = storedItems.map((it, si) => isEligible(it, si));

  // 1 — exact.
  storedItems.forEach((it, si) => {
    if (!eligible[si]) return;
    const k = normPhaseName(it?.name);
    const q = lineQueues.get(k);
    if (!q || !q.length) return;
    matchIdx[si] = q.shift()!;
    consumedKey.set(k, matchIdx[si]);
  });

  // 2 — stored name starts with the line name (longest line key wins).
  storedItems.forEach((it, si) => {
    if (!eligible[si] || matchIdx[si] >= 0) return;
    const sname = normPhaseName(it?.name);
    if (!sname) return;
    let bestKey = '';
    for (const k of lineQueues.keys()) {
      if (k && sname.startsWith(k + ' ') && k.length > bestKey.length) bestKey = k;
    }
    const bq = bestKey ? lineQueues.get(bestKey) : undefined;
    if (!bq || !bq.length) return;
    matchIdx[si] = bq.shift()!;
    consumedKey.set(bestKey, matchIdx[si]);
  });

  // 3 — product-gated.
  storedItems.forEach((it, si) => {
    if (!eligible[si] || matchIdx[si] >= 0) return;
    const sname = normPhaseName(it?.name);
    if (!sname) return;
    const gradeHit = gradeHitFor(it);
    const sToks = sname.split(' ').filter(Boolean);
    let bestKey = '';
    let bestLi = -1;
    for (const [k, q] of lineQueues) {
      if (!k || !q.length) continue;
      const li = q[0];
      const hitItem = li >= 0 && li < kypItems.length ? kypItems[li] : undefined;
      if (!hitItem) continue;
      if (gradeHit) {
        if (hitItem !== gradeHit.item) continue;
      } else if (k.startsWith(sname + ' ')) {
        const prodToks = new Set(normPhaseName(hitItem).split(' ').filter(Boolean));
        if (!sToks.every((t) => prodToks.has(t))) continue;
        if (k.length <= bestKey.length) continue;
      } else if (k.length >= 6 && sname.includes(k)) {
        const kToks = k.split(' ').filter(Boolean);
        if (kToks.length < 2) continue;
        const prodToks = new Set(normPhaseName(hitItem).split(' ').filter(Boolean));
        if (!kToks.every((t) => prodToks.has(t))) continue;
        if (k.length <= bestKey.length) continue;
      } else continue;
      bestKey = k;
      bestLi = li;
    }
    if (bestLi < 0) return;
    matchIdx[si] = lineQueues.get(bestKey)!.shift()!;
    consumedKey.set(bestKey, bestLi);
  });

  // 4 — twin reuse.
  storedItems.forEach((it, si) => {
    if (!eligible[si] || matchIdx[si] >= 0) return;
    const sname = normPhaseName(it?.name);
    if (sname && consumedKey.has(sname)) matchIdx[si] = consumedKey.get(sname)!;
  });

  // 5 — line name === stored name, position-independent.
  storedItems.forEach((it, si) => {
    if (!eligible[si] || matchIdx[si] >= 0) return;
    const k = normPhaseName(it?.name);
    const q = storedNameQueues.get(k);
    if (!q || !q.length) return;
    const li = q.shift()!;
    matchIdx[si] = li;
    consumedKey.set(k, li);
  });

  // 6 — last resort: the line's wording lives inside the stored name.
  const taken = new Set<number>(matchIdx.filter((li) => li >= 0));
  storedItems.forEach((it, si) => {
    if (!eligible[si] || matchIdx[si] >= 0) return;
    const stored = normPhaseName(it?.name);
    if (stored.split(' ').filter(Boolean).length < 2) return;
    let bestLi = -1;
    let bestLen = 0;
    lines.forEach((l, li) => {
      if (taken.has(li)) return;
      const v = normPhaseName(l?.verbatim);
      if (v.split(' ').filter(Boolean).length < 2) return;
      if (!` ${stored} `.includes(` ${v} `)) return;
      if (v.length <= bestLen) return;
      bestLen = v.length;
      bestLi = li;
    });
    if (bestLi < 0) return;
    matchIdx[si] = bestLi;
    taken.add(bestLi);
  });
  return matchIdx;
}
