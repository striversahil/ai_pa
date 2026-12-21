// item-meta.ts — pure parsers for server-owned AI classification metadata
// (inferred products + explicit keep-unclassified mark).
export function parseClassificationMark(raw: unknown): 'unclassified' | undefined {
  return raw === 'unclassified' ? 'unclassified' : undefined;
}

export function parseAiInferredProducts(raw: unknown): { id: string; name: string; category: string }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: { id: string; name: string; category: string }[] = [];
  for (const r of raw) {
    const id = String((r as any)?.id ?? '').trim().slice(0, 120);
    const name = String((r as any)?.name ?? '').trim().slice(0, 200);
    const category = String((r as any)?.category ?? '').trim().slice(0, 120);
    if (!id || !name) continue;
    if (out.some((x) => x.id === id)) continue;
    out.push({ id, name, category });
    if (out.length >= 5) break;
  }
  return out.length ? out : undefined;
}
