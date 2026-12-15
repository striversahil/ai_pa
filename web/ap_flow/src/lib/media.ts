import { randomUUID } from "node:crypto";
import { one, q } from "./db";

// D1 rows are limited to 2 MB, so keep a little headroom for metadata.
export const MAX_MEDIA_BYTES = 1.6 * 1024 * 1024;

const ALLOWED_MEDIA = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/3gpp",
  "application/pdf",
]);

export interface StoredMedia {
  id: string;
  filename: string;
  mime: string;
  size: number;
  data: unknown;
  created_at: string;
}

export function isAllowedMediaType(mime: string): boolean {
  return ALLOWED_MEDIA.has(mime.toLowerCase());
}

export function cleanMediaFilename(value: string): string {
  const clean = value.replace(/[^a-zA-Z0-9._ ()-]/g, "_").replace(/\s+/g, " ").trim();
  return (clean || "attachment").slice(0, 140);
}

export async function saveMediaAsset(args: {
  filename: string;
  mime: string;
  bytes: ArrayBuffer;
}): Promise<StoredMedia> {
  const id = randomUUID();
  const filename = cleanMediaFilename(args.filename);
  const mime = args.mime.toLowerCase();
  await q(
    "INSERT INTO media_assets (id, filename, mime, size, data) VALUES ($1,$2,$3,$4,$5)",
    [id, filename, mime, args.bytes.byteLength, args.bytes]
  );
  const asset = await getMediaAsset(id);
  if (!asset) throw new Error("Could not save that attachment.");
  return asset;
}

export async function getMediaAsset(id: string): Promise<StoredMedia | null> {
  return one<StoredMedia>(
    "SELECT id, filename, mime, size, data, created_at FROM media_assets WHERE id = $1",
    [id]
  );
}

export function mediaBytes(data: unknown): ArrayBuffer | null {
  if (data instanceof ArrayBuffer) return data;
  if (ArrayBuffer.isView(data)) {
    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  }
  if (Array.isArray(data)) return new Uint8Array(data as number[]).buffer;
  return null;
}