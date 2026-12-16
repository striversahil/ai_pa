// HR hiring kit persistence: positions (job titles) with any number of job
// description, SOP and questionnaire PDFs, plus one video walkthrough link.
// Metadata lives in D1; PDF bytes are stored by the route layer in CHAT_FILES
// KV and referenced by `kvKey`.
// Mirrors the frontend helpers in founder-os_frontend/src/hr/hiring-positions.ts.
import { prisma } from "../../shared/prisma";
import { HrError } from "./errors";
import {
  cleanHiringDocContent, cleanImportNames, cleanPositionName, cleanVideoUrl, hiringDocIsEmpty,
  isHiringDocKind, positionNameKey,
  type HiringDocKind,
} from "./hiring-positions-parse";

function docKind(value: unknown): HiringDocKind {
  return value === "sop" ? "sop" : value === "questionnaire" ? "questionnaire" : "jd";
}

export function positionDocJson(row: any) {
  if (!row) return null;
  return {
    id: String(row.id),
    kind: docKind(row.kind),
    title: String(row.title || row.fileName || ""),
    fileName: String(row.fileName ?? ""),
    mime: String(row.mime ?? "application/pdf"),
    size: Number(row.size) || 0,
    uploadedBy: String(row.uploadedBy ?? ""),
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    url: "/api/human-resources/position-docs/" + String(row.id) + "/file",
  };
}

/** One editable markdown document (null when never written or cleared). */
export function hiringDocJson(row: any) {
  if (!row) return null;
  return {
    id: String(row.id),
    kind: docKind(row.kind),
    content: String(row.content ?? ""),
    updatedBy: String(row.updatedBy ?? ""),
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
  };
}

export function hiringPositionJson(row: any, legacyDocs: any[], markdownDocs: any[]) {
  const slots: Record<HiringDocKind, any[]> = { jd: [], sop: [], questionnaire: [] };
  for (const doc of legacyDocs ?? []) {
    slots[docKind(doc?.kind)].push(positionDocJson(doc));
  }
  const newestFirst = (a: any, b: any) =>
    String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))
    || String(b.id).localeCompare(String(a.id));
  slots.jd.sort(newestFirst);
  slots.sop.sort(newestFirst);
  slots.questionnaire.sort(newestFirst);
  // Exactly one markdown document per kind (null = not written yet).
  const markdown: Record<HiringDocKind, any | null> = { jd: null, sop: null, questionnaire: null };
  for (const doc of markdownDocs ?? []) {
    const kind = docKind(doc?.kind);
    const current = markdown[kind];
    if (!current || String(doc.updatedAt ?? "") > String(current.updatedAt ?? "")) {
      markdown[kind] = hiringDocJson(doc);
    }
  }
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    videoUrl: row.videoUrl ? String(row.videoUrl) : null,
    createdAt: row.createdAt ?? null,
    updatedAt: row.updatedAt ?? null,
    docs: markdown,
    legacyPdfs: slots,
  };
}

async function positionRow(id: string) {
  const row: any = await (prisma as any).humanResourcesHiringPosition.findUnique({ where: { id } });
  if (!row) throw new HrError("position not found", 404);
  return row;
}

async function docsForPositions(positionIds: string[]) {
  const empty = { legacy: new Map<string, any[]>(), markdown: new Map<string, any[]>() };
  if (positionIds.length === 0) return empty;
  const [legacy, markdown] = await Promise.all([
    (prisma as any).humanResourcesPositionDoc.findMany({
      where: { positionId: { in: positionIds } },
    }),
    (prisma as any).humanResourcesHiringDoc.findMany({
      where: { positionId: { in: positionIds } },
    }).catch(() => []),
  ]);
  const grouped = new Map<string, any[]>();
  for (const row of (legacy ?? []) as any[]) {
    const key = String(row.positionId);
    const list = grouped.get(key) ?? [];
    list.push(row);
    grouped.set(key, list);
  }
  const mdGrouped = new Map<string, any[]>();
  for (const row of (markdown ?? []) as any[]) {
    const key = String(row.positionId);
    const list = mdGrouped.get(key) ?? [];
    list.push(row);
    mdGrouped.set(key, list);
  }
  return { legacy: grouped, markdown: mdGrouped };
}

function positionPayload(row: any, grouped: { legacy: Map<string, any[]>; markdown: Map<string, any[]> }) {
  const id = String(row.id);
  return hiringPositionJson(row, grouped.legacy.get(id) ?? [], grouped.markdown.get(id) ?? []);
}

export async function listHiringPositions() {
  const rows: any[] = await (prisma as any).humanResourcesHiringPosition.findMany({
    orderBy: { name: "asc" },
  });
  const grouped = await docsForPositions(rows.map((row) => String(row.id)));
  return rows.map((row) => positionPayload(row, grouped));
}

export async function getHiringPosition(id: string) {
  const row = await positionRow(id);
  const grouped = await docsForPositions([String(row.id)]);
  return positionPayload(row, grouped);
}

export async function createHiringPosition(input: Record<string, any>, actor: string | null) {
  const name = cleanPositionName(input?.name);
  const nameKey = positionNameKey(name);
  const existing: any = await (prisma as any).humanResourcesHiringPosition.findFirst({ where: { nameKey } });
  if (existing) throw new HrError("A position with this name already exists", 409);
  const row: any = await (prisma as any).humanResourcesHiringPosition.create({
    data: { name, nameKey, createdBy: actor ?? "" },
  });
  return positionPayload(row, { legacy: new Map(), markdown: new Map() });
}

/** Seeds positions from the employee roster (one click in the UI). Skips
 *  anything that already exists (case/space/punctuation-insensitive). */
export async function importHiringPositions(values: unknown, actor: string | null) {
  const names = cleanImportNames(values);
  const existing: any[] = await (prisma as any).humanResourcesHiringPosition.findMany({});
  const taken = new Set(existing.map((row) => String(row.nameKey)));
  let created = 0;
  let skipped = 0;
  for (const name of names) {
    const nameKey = positionNameKey(name);
    if (taken.has(nameKey)) { skipped += 1; continue; }
    await (prisma as any).humanResourcesHiringPosition.create({
      data: { name, nameKey, createdBy: actor ?? "" },
    });
    taken.add(nameKey);
    created += 1;
  }
  return { created, skipped, positions: await listHiringPositions() };
}

/** Renames a position and/or saves (or clears) its video walkthrough link. */
export async function updateHiringPosition(id: string, input: Record<string, any>) {
  const current = await positionRow(id);
  const data: Record<string, any> = {};
  const hasName = Object.prototype.hasOwnProperty.call(input ?? {}, "name");
  const hasVideo = Object.prototype.hasOwnProperty.call(input ?? {}, "videoUrl");
  if (!hasName && !hasVideo) throw new HrError("Nothing to update");
  if (hasName) {
    const name = cleanPositionName(input.name);
    const nameKey = positionNameKey(name);
    if (nameKey !== current.nameKey) {
      const clash: any = await (prisma as any).humanResourcesHiringPosition.findFirst({ where: { nameKey } });
      if (clash && String(clash.id) !== String(id)) {
        throw new HrError("A position with this name already exists", 409);
      }
    }
    data.name = name;
    data.nameKey = nameKey;
  }
  if (hasVideo) data.videoUrl = cleanVideoUrl(input.videoUrl);
  const row: any = await (prisma as any).humanResourcesHiringPosition.update({
    where: { id }, data,
  });
  const grouped = await docsForPositions([String(id)]);
  return positionPayload(row, grouped);
}

/** Removes the position, its legacy PDF rows and its markdown documents.
 *  Returns the KV keys so the route can delete the PDF bytes (D1 stays the
 *  source of truth). */
export async function deleteHiringPosition(id: string) {
  const row = await positionRow(id);
  const docs: any[] = await (prisma as any).humanResourcesPositionDoc.findMany({
    where: { positionId: String(row.id) },
  });
  await (prisma as any).humanResourcesPositionDoc.deleteMany({ where: { positionId: String(row.id) } });
  await (prisma as any).humanResourcesHiringDoc.deleteMany({ where: { positionId: String(row.id) } }).catch(() => null);
  await (prisma as any).humanResourcesHiringPosition.delete({ where: { id: String(row.id) } });
  return { kvKeys: docs.map((doc) => String(doc.kvKey ?? "")).filter(Boolean) };
}

export async function getPositionDoc(id: string) {
  return (prisma as any).humanResourcesPositionDoc.findUnique({ where: { id } }) as Promise<any | null>;
}

/** Saves the single editable markdown document for (position, kind).
 *  Empty content clears the document (the row is removed, returns null). */
export async function saveHiringDoc(
  positionId: string,
  kind: unknown,
  content: unknown,
  updatedBy: string | null,
) {
  if (!isHiringDocKind(kind)) throw new HrError("kind must be 'jd', 'sop' or 'questionnaire'");
  const position = await positionRow(String(positionId));
  const body = cleanHiringDocContent(content);
  const existing: any = await (prisma as any).humanResourcesHiringDoc.findFirst({
    where: { positionId: String(position.id), kind },
  }).catch(() => null);
  if (hiringDocIsEmpty(body)) {
    if (existing) {
      await (prisma as any).humanResourcesHiringDoc.delete({ where: { id: String(existing.id) } });
    }
    return null;
  }
  if (existing) {
    const row: any = await (prisma as any).humanResourcesHiringDoc.update({
      where: { id: String(existing.id) },
      data: { content: body, updatedBy: String(updatedBy ?? "").slice(0, 200) },
    });
    return hiringDocJson(row);
  }
  const row: any = await (prisma as any).humanResourcesHiringDoc.create({
    data: {
      positionId: String(position.id),
      kind,
      content: body,
      updatedBy: String(updatedBy ?? "").slice(0, 200),
    },
  });
  return hiringDocJson(row);
}

/** Adds another JD / SOP / questionnaire PDF to a position (a role can hold many). */
export async function createPositionDoc(input: {
  positionId: string;
  kind: HiringDocKind;
  title: string;
  fileName: string;
  mime: string;
  size: number;
  kvKey: string;
  uploadedBy: string;
}) {
  const position = await positionRow(input.positionId);
  const row: any = await (prisma as any).humanResourcesPositionDoc.create({
    data: {
      positionId: String(position.id),
      kind: input.kind,
      title: input.title,
      fileName: input.fileName,
      mime: input.mime,
      size: input.size,
      kvKey: input.kvKey,
      uploadedBy: input.uploadedBy,
    },
  });
  return positionDocJson(row);
}

/** Removes one document (by id). Returns its KV key so the route can drop the
 *  PDF bytes. */
export async function deletePositionDoc(id: string) {
  const current: any = await getPositionDoc(id);
  if (!current) throw new HrError("document not found", 404);
  await (prisma as any).humanResourcesPositionDoc.delete({ where: { id: String(current.id) } });
  return { kvKey: String(current.kvKey ?? "") || null };
}
