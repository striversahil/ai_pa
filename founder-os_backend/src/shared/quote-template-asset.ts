// shared/quote-template-asset.ts — pure upload validation for the quotation
// template builder (routes/core-quote-template-assets.ts).
export const MAX_TEMPLATE_ASSET_BYTES = 1024 * 1024;

const starts = (b: Uint8Array, sig: number[]) => sig.every((v, i) => b[i] === v);

/** Returns the canonical extension or null. Magic bytes are the truth; the
 *  browser's declared MIME is only a secondary gate at the route. */
export function detectTemplateImage(bytes: Uint8Array): 'png' | 'jpg' | 'bmp' | null {
  if (bytes.length < 8) return null;
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (starts(bytes, [0xff, 0xd8, 0xff])) return 'jpg';
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) return 'bmp';
  return null;
}

export function templateAssetKey(ext: 'png' | 'jpg' | 'bmp'): string {
  return `quote-template/${crypto.randomUUID()}.${ext}`;
}