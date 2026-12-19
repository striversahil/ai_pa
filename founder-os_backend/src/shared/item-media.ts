// item-media.ts — the ONE item-attachment shape + parser shared by the
// enquiry, quotation and dispatch domains. An item's media are the client's
// photos / videos / PDFs; they travel Lead Engine → Quote → Sales Order.
export interface ItemMedia {
  type: 'image' | 'video' | 'pdf';
  url: string;
  name?: string;
}

export const MAX_ITEM_MEDIA_URL_CHARS = 15_000_000;
export const MAX_ITEM_MEDIA_COUNT = 10;

/** Keep only valid media entries (non-empty URL, capped count). */
export function parseItemMedia(raw: unknown): ItemMedia[] {
  if (!Array.isArray(raw)) return [];
  const shaped: ItemMedia[] = raw.map((m: any) => ({
    type: (m?.type === 'video' ? 'video' : m?.type === 'pdf' ? 'pdf' : 'image') as ItemMedia['type'],
    url: String(m?.url ?? ''),
    name: m?.name ? String(m.name).slice(0, 200) : undefined,
  }));
  return shaped
    .filter((m) => m.url.length > 0 && m.url.length <= MAX_ITEM_MEDIA_URL_CHARS)
    .slice(0, MAX_ITEM_MEDIA_COUNT);
}
