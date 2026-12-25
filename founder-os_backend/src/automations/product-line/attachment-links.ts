// attachment-links.ts — pure link parsing + media-kind classification for
// Product Line attachments. Framework-free so both the Worker and the guard
// suite can exercise it.
//
// mirror: founder-os_frontend/src/product-line/attachment-links.ts
// (guard `product-line-attachments` runs both on the same fixtures).
export type AttachmentKind = 'image' | 'video' | 'pdf' | 'file' | 'link';
export type AttachmentProvider = 'youtube' | 'drive' | 'direct' | 'generic';

export interface ParsedAttachmentLink {
  url: string;
  provider: AttachmentProvider;
  kind: AttachmentKind;
  embedUrl: string;
  previewUrl: string;
  downloadUrl: string;
  openUrl: string;
  title: string;
}

export const MAX_ATTACHMENT_URL_LENGTH = 2000;
export const ATTACHMENT_KINDS: readonly AttachmentKind[] = ['image', 'video', 'pdf', 'file', 'link'];

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|avif|svg)$/i;
const VIDEO_EXT = /\.(mp4|webm|ogg|ogv|mov|m4v)$/i;

/** Normalise a pasted link to http(s); reject javascript:/data: and junk. */
export function cleanAttachmentUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) throw new Error('link is required');
  if (s.length > MAX_ATTACHMENT_URL_LENGTH) {
    throw new Error(`link is too long (max ${MAX_ATTACHMENT_URL_LENGTH} characters)`);
  }
  let candidate = s;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    candidate = candidate.startsWith('//') ? `https:${candidate}` : `https://${candidate}`;
  }
  let u: URL;
  try {
    u = new URL(candidate);
  } catch {
    throw new Error('Enter a valid link');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    throw new Error('Link must start with http:// or https://');
  }
  return u.toString();
}

function youtubeId(u: URL): string | null {
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const clean = (v: string | null | undefined): string | null => {
    const id = String(v ?? '').trim();
    return /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
  };
  if (host === 'youtu.be') return clean(u.pathname.split('/').filter(Boolean)[0]);
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
    if (u.pathname === '/watch') return clean(u.searchParams.get('v'));
    const m = u.pathname.match(/^\/(?:shorts|embed|live|v)\/([^/?#]+)/);
    if (m) return clean(m[1]);
  }
  return null;
}

function driveId(u: URL): string | null {
  const host = u.hostname.toLowerCase();
  if (!/^(drive|docs)\.google\.com$/.test(host) && host !== 'drive.usercontent.google.com') return null;
  const m = u.pathname.match(/\/d\/([A-Za-z0-9_-]{10,})/);
  if (m) return m[1];
  const id = u.searchParams.get('id') ?? '';
  return /^[A-Za-z0-9_-]{10,}$/.test(id) ? id : null;
}

function fileNameOf(u: URL): string {
  try {
    const seg = u.pathname.split('/').filter(Boolean).pop() ?? '';
    return decodeURIComponent(seg).slice(0, 200) || u.hostname.replace(/^www\./, '');
  } catch {
    return u.hostname.replace(/^www\./, '') || 'Link';
  }
}

/** Classify an uploaded file from its name + browser MIME. */
export function classifyAttachmentFile(fileName: unknown, mime: unknown): AttachmentKind {
  const name = String(fileName ?? '');
  const type = String(mime ?? '').toLowerCase();
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf';
  if (type.startsWith('image/') && type !== 'image/svg+xml' && !/\.svg$/i.test(name)) return 'image';
  if (IMAGE_EXT.test(name) && !/\.svg$/i.test(name)) return 'image';
  if (type.startsWith('video/') || VIDEO_EXT.test(name)) return 'video';
  return 'file';
}

/** Parse a pasted link and work out how it should preview + download. */
export function parseAttachmentLink(raw: unknown): ParsedAttachmentLink {
  const url = cleanAttachmentUrl(raw);
  const u = new URL(url);

  const yt = youtubeId(u);
  if (yt) {
    return {
      url,
      provider: 'youtube',
      kind: 'video',
      embedUrl: `https://www.youtube.com/embed/${yt}?rel=0`,
      previewUrl: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`,
      downloadUrl: '',
      openUrl: `https://www.youtube.com/watch?v=${yt}`,
      title: 'YouTube video',
    };
  }

  const drive = driveId(u);
  if (drive) {
    return {
      url,
      provider: 'drive',
      kind: 'file',
      embedUrl: `https://drive.google.com/file/d/${drive}/preview`,
      previewUrl: `https://drive.google.com/thumbnail?id=${drive}&sz=w1200`,
      downloadUrl: `https://drive.google.com/uc?export=download&id=${drive}`,
      openUrl: `https://drive.google.com/file/d/${drive}/view`,
      title: 'Google Drive file',
    };
  }

  const path = u.pathname.toLowerCase();
  let kind: AttachmentKind = 'link';
  if (IMAGE_EXT.test(path)) kind = 'image';
  else if (VIDEO_EXT.test(path)) kind = 'video';
  else if (/\.pdf$/i.test(path)) kind = 'pdf';
  const direct = kind !== 'link';
  return {
    url,
    provider: direct ? 'direct' : 'generic',
    kind,
    embedUrl: kind === 'video' ? url : '',
    previewUrl: kind === 'image' ? url : '',
    downloadUrl: direct ? url : '',
    openUrl: url,
    title: fileNameOf(u),
  };
}
