// attachments.ts — Product Line media attachments (images, PDFs, videos,
// arbitrary files and pasted links) scoped to a product and optionally to one
// value of the product's type-selection spec.
//
// Metadata lives in D1 ProductAttachment; uploaded bytes live in the private
// R2 bucket under `product-line/`. Link rows store the normalised URL and the
// pure parser (attachment-links.ts) derives preview/download targets on read.
import { prisma } from '../../shared/prisma';
import { getD1Database } from '../../shared/prisma-d1';
import { fail, str, touched } from './write-common';
import {
  ATTACHMENT_KINDS,
  classifyAttachmentFile,
  parseAttachmentLink,
  type AttachmentKind,
  type AttachmentProvider,
} from './attachment-links';

export type AttachmentRole = 'diagram' | 'photo' | 'video' | 'other' | 'custom';
export const ATTACHMENT_ROLES: readonly AttachmentRole[] = ['diagram', 'photo', 'video', 'other', 'custom'];

export function cleanAttachmentRole(raw: unknown): AttachmentRole {
  const v = String(raw ?? '').trim().toLowerCase();
  return (ATTACHMENT_ROLES as readonly string[]).includes(v) ? (v as AttachmentRole) : 'other';
}

export function cleanAttachmentRoleLabel(raw: unknown): string {
  return String(raw ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
}

/** Normalise the role + custom label pair; a custom role without a label is Other. */
export function cleanAttachmentDisposition(rawRole: unknown, rawLabel: unknown): { role: AttachmentRole; roleLabel: string } {
  const role = cleanAttachmentRole(rawRole);
  if (role !== 'custom') return { role, roleLabel: '' };
  const roleLabel = cleanAttachmentRoleLabel(rawLabel);
  return roleLabel ? { role: 'custom', roleLabel } : { role: 'other', roleLabel: '' };
}

export interface AttachmentRow {
  id: string;
  productId: string;
  specKey: string;
  specValue: string;
  role: AttachmentRole;
  roleLabel: string;
  title: string;
  kind: AttachmentKind;
  source: 'upload' | 'link';
  fileName: string;
  mime: string;
  size: number;
  provider: AttachmentProvider | '';
  url: string;
  previewUrl: string;
  embedUrl: string;
  downloadUrl: string;
  openUrl: string;
  createdAt: string;
  createdBy: string;
}

function enumList(raw: unknown): string[] {
  if (!raw) return [];
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
  } catch {
    return String(raw).split(',').map((s) => s.trim()).filter(Boolean);
  }
}

export function attachmentOut(r: any): AttachmentRow {
  const id = String(r?.id ?? '');
  const source: 'upload' | 'link' = String(r?.source ?? 'upload') === 'link' ? 'link' : 'upload';
  const externalUrl = String(r?.externalUrl ?? '');
  let link: ReturnType<typeof parseAttachmentLink> | null = null;
  if (source === 'link' && externalUrl) {
    try { link = parseAttachmentLink(externalUrl); } catch { link = null; }
  }
  const rawKind = String(r?.kind ?? '');
  const kind: AttachmentKind = (ATTACHMENT_KINDS as readonly string[]).includes(rawKind)
    ? (rawKind as AttachmentKind)
    : (link?.kind ?? classifyAttachmentFile(r?.fileName, r?.mime));
  const fileUrl = `/api/product-line/attachments/${id}/file`;
  const title = String(r?.title ?? '').trim() || String(r?.fileName ?? '').trim() || link?.title || 'Attachment';
  const uploadPreview = kind === 'image' ? fileUrl : '';
  const disposition = cleanAttachmentDisposition(r?.role, r?.roleLabel);
  return {
    id,
    productId: String(r?.productId ?? ''),
    specKey: String(r?.specKey ?? ''),
    specValue: String(r?.specValue ?? ''),
    role: disposition.role,
    roleLabel: disposition.roleLabel,
    title,
    kind,
    source,
    fileName: String(r?.fileName ?? ''),
    mime: String(r?.mime ?? 'application/octet-stream'),
    size: Number(r?.size ?? 0) || 0,
    provider: source === 'link' ? ((link?.provider ?? String(r?.provider ?? 'generic')) as AttachmentProvider) : '',
    url: source === 'upload' ? fileUrl : externalUrl,
    previewUrl: source === 'link' ? (link?.previewUrl ?? '') : uploadPreview,
    embedUrl: source === 'link' ? (link?.embedUrl ?? '') : '',
    downloadUrl: source === 'upload' ? `${fileUrl}?download=1` : (link?.downloadUrl || externalUrl),
    openUrl: source === 'upload' ? fileUrl : (link?.openUrl || externalUrl),
    createdAt: String(r?.createdAt ?? ''),
    createdBy: String(r?.createdBy ?? ''),
  };
}

/** Attachment count per product — one grouped read for the catalogue badge. */
export async function attachmentCountsByProduct(): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const db = getD1Database();
  if (!db || typeof db.prepare !== 'function') return out;
  try {
    const res: any = await db.prepare(
      'SELECT productId, COUNT(*) AS n FROM ProductAttachment GROUP BY productId',
    ).all();
    for (const r of ((res?.results ?? []) as any[])) {
      out.set(String(r.productId ?? ''), Number(r.n) || 0);
    }
  } catch { /* table not migrated yet — counts stay 0 */ }
  return out;
}

export async function listProductAttachments(productId: string): Promise<AttachmentRow[]> {
  const rows: any[] = await (prisma as any).productAttachment
    .findMany({ where: { productId: String(productId) }, orderBy: [{ createdAt: 'asc' }] })
    .catch(() => []);
  return ((rows as any[]) ?? []).map(attachmentOut);
}

export async function getAttachmentRaw(id: string): Promise<any | null> {
  return (prisma as any).productAttachment.findUnique({ where: { id: String(id) } }).catch(() => null);
}

/** Validate a product + optional (type spec, choice value) scope. */
export async function assertAttachmentScope(
  productId: string,
  specKeyRaw: unknown,
  specValueRaw: unknown,
): Promise<{ productId: string; specKey: string; specValue: string }> {
  const pid = String(productId ?? '').trim();
  if (!pid) fail('productId required');
  const product = await (prisma as any).productItem.findUnique({ where: { id: pid } }).catch(() => null);
  if (!product) fail('product not found');
  const specKey = str(specKeyRaw, 200);
  const specValue = str(specValueRaw, 300);
  if (!specKey && !specValue) return { productId: pid, specKey: '', specValue: '' };
  if (!specKey || !specValue) fail('type attachment needs both the type spec and a type value');
  const typeSpecKey = String((product as any).typeSpecKey ?? '');
  if (!typeSpecKey || typeSpecKey !== specKey) {
    fail('attachment type must match the product type spec');
  }
  const guides: any[] = await (prisma as any).kypGuide
    .findMany({ where: { productId: pid }, select: { attrKey: true, enumJson: true } })
    .catch(() => []);
  const guide = ((guides as any[]) ?? []).find((g) => String(g.attrKey) === specKey);
  if (!guide) fail(`type spec "${specKey}" does not exist on this product`);
  if (!enumList(guide.enumJson).includes(specValue)) {
    fail(`"${specValue}" is not a choice of ${specKey}`);
  }
  return { productId: pid, specKey, specValue };
}

export async function createUploadAttachment(input: {
  productId: string;
  specKey?: unknown;
  specValue?: unknown;
  role?: unknown;
  roleLabel?: unknown;
  title?: unknown;
  fileName: string;
  mime: string;
  size: number;
  storageKey: string;
  createdBy: string;
}): Promise<AttachmentRow> {
  const scope = await assertAttachmentScope(input.productId, input.specKey, input.specValue);
  const kind = classifyAttachmentFile(input.fileName, input.mime);
  const disposition = cleanAttachmentDisposition(input.role, input.roleLabel);
  const row = await (prisma as any).productAttachment.create({
    data: {
      id: crypto.randomUUID(),
      productId: scope.productId,
      specKey: scope.specKey,
      specValue: scope.specValue,
      role: disposition.role,
      roleLabel: disposition.roleLabel,
      title: str(input.title, 300) || str(input.fileName, 300) || 'Attachment',
      kind,
      source: 'upload',
      fileName: str(input.fileName, 300) || 'file',
      mime: str(input.mime, 120) || 'application/octet-stream',
      size: Math.max(0, Math.floor(Number(input.size) || 0)),
      storageKey: str(input.storageKey, 500),
      externalUrl: '',
      provider: '',
      sortOrder: 0,
      createdBy: str(input.createdBy, 200),
    },
  });
  await touched(scope.productId);
  return attachmentOut(row);
}

export async function createLinkAttachment(input: {
  productId: string;
  specKey?: unknown;
  specValue?: unknown;
  role?: unknown;
  roleLabel?: unknown;
  title?: unknown;
  url: unknown;
  createdBy: string;
}): Promise<AttachmentRow> {
  const parsed = parseAttachmentLink(input.url);
  const scope = await assertAttachmentScope(input.productId, input.specKey, input.specValue);
  const disposition = cleanAttachmentDisposition(input.role, input.roleLabel);
  const row = await (prisma as any).productAttachment.create({
    data: {
      id: crypto.randomUUID(),
      productId: scope.productId,
      specKey: scope.specKey,
      specValue: scope.specValue,
      role: disposition.role,
      roleLabel: disposition.roleLabel,
      title: str(input.title, 300) || parsed.title,
      kind: parsed.kind,
      source: 'link',
      fileName: '',
      mime: '',
      size: 0,
      storageKey: '',
      externalUrl: parsed.url,
      provider: parsed.provider,
      sortOrder: 0,
      createdBy: str(input.createdBy, 200),
    },
  });
  await touched(scope.productId);
  return attachmentOut(row);
}

/** Change the order-sheet media slot / custom disposition of one attachment. */
export async function updateAttachmentRole(id: string, rawRole: unknown, rawLabel?: unknown): Promise<AttachmentRow> {
  const row = await (prisma as any).productAttachment.findUnique({ where: { id: String(id) } }).catch(() => null);
  if (!row) fail('attachment not found');
  const disposition = cleanAttachmentDisposition(rawRole, rawLabel);
  const updated = await (prisma as any).productAttachment.update({
    where: { id: String(id) },
    data: { role: disposition.role, roleLabel: disposition.roleLabel },
  });
  return attachmentOut(updated);
}

export async function deleteAttachmentRow(id: string): Promise<{ productId: string }> {
  const row = await getAttachmentRaw(id);
  if (!row) fail('attachment not found');
  await (prisma as any).productAttachment.delete({ where: { id: String(id) } });
  await touched(String((row as any).productId ?? ''));
  return { productId: String((row as any).productId ?? '') };
}

/** Delete every attachment row of a product; returns R2 keys for the caller to
 *  clean up (bytes live outside D1). */
export async function removeProductAttachmentRows(productId: string): Promise<string[]> {
  const pid = String(productId ?? '');
  const rows: any[] = await (prisma as any).productAttachment
    .findMany({ where: { productId: pid }, select: { storageKey: true } })
    .catch(() => []);
  const keys = ((rows as any[]) ?? []).map((r) => String(r.storageKey ?? '')).filter(Boolean);
  await (prisma as any).productAttachment.deleteMany({ where: { productId: pid } }).catch(() => null);
  return keys;
}

/** Changing the type spec is blocked while type-scoped attachments exist;
 *  a non-empty value must be a choice spec of this product. */
export async function resolveTypeSpecKey(productId: string, raw: unknown): Promise<string> {
  const pid = String(productId ?? '');
  const product = await (prisma as any).productItem.findUnique({ where: { id: pid } }).catch(() => null);
  if (!product) fail('product not found');
  const next = str(raw, 200);
  const current = String((product as any).typeSpecKey ?? '');
  if (next === current) return next;
  const rows: any[] = await (prisma as any).productAttachment
    .findMany({ where: { productId: pid }, select: { specKey: true } })
    .catch(() => []);
  if (((rows as any[]) ?? []).some((r) => String(r.specKey ?? '').trim() !== '')) {
    fail('remove type-scoped attachments before changing the type spec');
  }
  if (!next) return '';
  const guides: any[] = await (prisma as any).kypGuide
    .findMany({ where: { productId: pid }, select: { attrKey: true, enumJson: true } })
    .catch(() => []);
  const guide = ((guides as any[]) ?? []).find((g) => String(g.attrKey) === next);
  if (!guide) fail(`type spec "${next}" does not exist on this product`);
  if (!enumList(guide.enumJson).length) fail('type spec must have choices');
  return next;
}

/** Before deleting a spec: no attachments may reference it, and it must be
 *  detached from the product's type-spec setting. */
export async function assertSpecAttachmentsRemovable(productId: string, attrKey: string): Promise<void> {
  const pid = String(productId ?? '');
  const key = String(attrKey ?? '');
  if (!pid || !key) return;
  const count = Number(await (prisma as any).productAttachment
    .count({ where: { productId: pid, specKey: key } })
    .catch(() => 0)) || 0;
  if (count > 0) {
    fail(`${key} has ${count} attachment${count === 1 ? '' : 's'} — remove them before deleting this spec`);
  }
  const product = await (prisma as any).productItem.findUnique({ where: { id: pid } }).catch(() => null);
  if (product && String((product as any).typeSpecKey ?? '') === key) {
    await (prisma as any).productItem.update({ where: { id: pid }, data: { typeSpecKey: '' } });
  }
}

/** Editing a spec's choices must not orphan existing type attachments. */
export async function assertAttachmentEnumValuesKept(
  productId: string,
  attrKey: string,
  oldEnumJson: unknown,
  newEnumJson: unknown,
): Promise<void> {
  const pid = String(productId ?? '');
  const key = String(attrKey ?? '');
  if (!pid || !key) return;
  const before = enumList(oldEnumJson);
  const after = enumList(newEnumJson);
  if (before.join('|') === after.join('|')) return;
  const rows: any[] = await (prisma as any).productAttachment
    .findMany({ where: { productId: pid, specKey: key }, select: { specValue: true } })
    .catch(() => []);
  const used = [...new Set(((rows as any[]) ?? []).map((r) => String(r.specValue ?? '')).filter(Boolean))];
  const lost = used.filter((v) => !after.includes(v));
  if (lost.length) {
    fail(`cannot remove choice${lost.length === 1 ? '' : 's'} with attachments: ${lost.join(', ')}`);
  }
}
