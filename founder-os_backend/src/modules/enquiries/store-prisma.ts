import { StaleWriteError } from "./fresh-write";
import { PrismaClient } from "@prisma/client";
import { Enquiry, EnquiryComment, EnquiryRequirement, EnquiryStore, parseItems, parseRequirements, istDayKey, istDayBounds, normalizeVisibility } from "./store";
import { encodeEnquiryCursor, ENQUIRY_CURSOR_MAX } from "./types";

// Prisma-backed EnquiryStore for the Express / Postgres runtime. Kept in a
// separate file so the Prisma client never enters the Cloudflare Worker bundle.

function mapEnquiry(row: any): Enquiry | null {
  if (!row) return null;
  return {
    id: row.id,
    estNumber: row.estNumber ?? "",
    organizationId: String((row as any)?.organizationId ?? ""),
    dailyNo: row.dailyNo === undefined || row.dailyNo === null ? null : Number(row.dailyNo),
    source: row.source ?? "TL",
    enquiryNumber: row.enquiryNumber ?? "",
    sourceLead: row.sourceLead ?? "",
    location: row.location ?? "",
    clientCompany: row.clientCompany,
    contactName: row.contactName,
    contactEmail: row.contactEmail,
    contactPhone: row.contactPhone,
    title: row.title,
    description: row.description,
    priority: row.priority,
    status: row.status,
    rateStatus: (row as any).rateStatus ?? "",
    procurementSubmittedAt: String((row as any).procurementSubmittedAt ?? ""),
    sentRevisionAt: String((row as any).sentRevisionAt ?? ""),
    assignedAgentId: String(row.assignedAgentId ?? ""),
    fieldStaffId: String((row as any).fieldStaffId ?? ""),
    loggedByAgentId: String((row as any).loggedByAgentId ?? ""),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    imageUrls: row.imageUrls ? JSON.parse(row.imageUrls) : [],
    activities: row.activities ? JSON.parse(row.activities) : [],
    additionalRequirements: parseRequirements(row.additionalRequirements),
    items: parseItems((row as any).items ?? null),
  };
}

function mapComment(row: any): EnquiryComment | null {
  if (!row) return null;
  return {
    id: row.id,
    enquiryId: row.enquiryId,
    agentId: row.agentId,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
    parentId: row.parentId,
    imageUrl: row.imageUrl ?? undefined,
    visibility: normalizeVisibility((row as any).visibility),
  };
}

export class PrismaEnquiryStore implements EnquiryStore {
  constructor(private prisma: PrismaClient) {}

  async listEnquiries() {
    const rows = await this.prisma.enquiry.findMany({ orderBy: { createdAt: "desc" } });
    return rows.map(mapEnquiry).filter(Boolean) as Enquiry[];
  }
  async listSalesQueue(quotedLimit = 100) {
    const rows = await this.prisma.enquiry.findMany({ orderBy: { createdAt: "desc" } });
    const mapped = rows.map(mapEnquiry).filter(Boolean) as Enquiry[];
    const alive = mapped.filter((e) => {
      const st = String((e as any).status ?? "").toLowerCase();
      return st !== "won" && st !== "lost";
    });
    const isPending = (e: Enquiry) => !!String((e as any).sentRevisionAt ?? "").trim()
      || String((e as any).rateStatus ?? "") !== "sent";
    return {
      pending: alive.filter(isPending),
      quoted: alive.filter((e) => !isPending(e))
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, quotedLimit),
    };
  }
  async listEnquiriesPaged(offset: number, limit: number) {
    const off = Math.max(0, Math.floor(offset));
    const lim = Math.min(100, Math.max(1, Math.floor(limit)));
    const [rows, total] = await Promise.all([
      this.prisma.enquiry.findMany({ orderBy: { createdAt: "desc" }, skip: off, take: lim }),
      this.prisma.enquiry.count(),
    ]);
    return { rows: rows.map(mapEnquiry).filter(Boolean) as Enquiry[], total };
  }
  async listEnquiriesCursor(cursor: { createdAt: string; id: string } | null, limit: number) {
    const lim = Math.min(ENQUIRY_CURSOR_MAX, Math.max(1, Math.floor(limit)));
    const rows = await this.prisma.enquiry.findMany({
      ...(cursor
        ? {
            where: {
              OR: [
                { createdAt: { lt: cursor.createdAt } },
                { createdAt: cursor.createdAt, id: { lt: cursor.id } },
              ],
            },
          }
        : {}),
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: lim + 1,
    });
    const slice = rows.map(mapEnquiry).filter(Boolean) as Enquiry[];
    const kept = slice.slice(0, lim);
    const last = kept[kept.length - 1];
    return {
      rows: kept,
      nextCursor: slice.length > lim && last ? encodeEnquiryCursor(last.createdAt, last.id) : null,
    };
  }
  async searchEnquiries(query: string, limit: number, filters?: { agentId?: string; source?: string }) {
    const lim = Math.min(50, Math.max(1, Math.floor(limit)));
    const q = String(query ?? "");
    // Tight-column search (same rule as the D1 store): the write-maintained
    // searchText identity mark, never the items blob. Numeric fast path stays.
    const ors: any[] = [{ searchText: { contains: q, mode: "insensitive" as const } }];
    if (/^\d{1,9}$/.test(q.trim())) ors.push({ dailyNo: Number(q.trim()) });
    const where: any = { OR: ors };
    if (filters?.agentId) where.assignedAgentId = filters.agentId;
    if (filters?.source) {
      where.AND = [{ OR: filters.source === "TL" ? [{ source: "TL" }, { source: "" }] : [{ source: filters.source }] }];
    }
    const rows = await this.prisma.enquiry.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: lim + 1,
    });
    const slice = rows.map(mapEnquiry).filter(Boolean) as Enquiry[];
    return { rows: slice.slice(0, lim), hasMore: slice.length > lim };
  }
  async listCommentsFor(enquiryIds: string[]) {
    if (!enquiryIds.length) return [];
    const rows = await this.prisma.enquiryComment.findMany({
      where: { enquiryId: { in: enquiryIds } },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(mapComment).filter(Boolean) as EnquiryComment[];
  }
  async getStaffAttribution(id: string) {
    const row: any = await this.prisma.telecaller.findUnique({ where: { id } }).catch(() => null);
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      region: String(row.region ?? ''),
      type: String(row.type ?? 'telecaller'),
      deleted: !!row.deleted,
      absentSince: row.absentSince ? new Date(row.absentSince).toISOString() : null,
    };
  }
  async getEnquiry(id: string) {
    const row = await this.prisma.enquiry.findUnique({ where: { id } });
    return mapEnquiry(row);
  }
  async allocateDailyNo(now: Date = new Date()): Promise<number> {
    // Atomic-ish counter on the Setting row (Express is the alt runtime — a
    // single Node process, so a few retries close the concurrent-create race
    // that the old max+1 scan always lost).
    const key = `enquiry:daily:${istDayKey(now)}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      const cur = await (this.prisma as any).setting.findUnique({ where: { key } }).catch(() => null);
      const next = Number(cur?.value ?? 0) + 1;
      try {
        if (cur) {
          const updated = await (this.prisma as any).setting.updateMany({
            where: { key, value: String(cur.value) },
            data: { value: String(next) },
          });
          if (updated?.count === 1) return next;
        } else {
          await (this.prisma as any).setting.create({ data: { key, value: '1' } });
          return 1;
        }
      } catch { /* lost race — retry */ }
    }
    const rows = await this.prisma.enquiry.findMany({ orderBy: { createdAt: 'desc' }, take: 200 });
    const mapped = rows.map(mapEnquiry).filter(Boolean) as Enquiry[];
    let max = 0;
    const today = istDayKey(now);
    for (const e of mapped) {
      if (!e.createdAt) continue;
      const dt = new Date(e.createdAt);
      if (Number.isNaN(dt.getTime()) || istDayKey(dt) !== today) continue;
      const n = Number((e as any).dailyNo ?? 0);
      if (Number.isFinite(n) && n > max) max = n;
    }
    return max + 1;
  }
  // ── Numbering control (Sales Controller; Worker/D1 is the live runtime) ──
  async dailyCounter(dayKey: string): Promise<number> {
    const row: any = await (this.prisma as any).setting
      .findUnique({ where: { key: "enquiry:daily:" + dayKey } })
      .catch(() => null);
    const n = Number(row?.value ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  async setDailyNext(dayKey: string, next: number): Promise<void> {
    const key = "enquiry:daily:" + dayKey;
    const value = String(Math.max(0, Math.floor(next) - 1));
    await (this.prisma as any).setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  }
  async listDayNumbers(dayKey: string) {
    const { startIso, endIso } = istDayBounds(dayKey);
    const rows = await this.prisma.enquiry.findMany({
      where: { dailyNo: { not: null }, createdAt: { gte: new Date(startIso), lt: new Date(endIso) } },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, dailyNo: true, source: true, createdAt: true },
    });
    return rows.map((r: any) => ({
      id: String(r.id),
      dailyNo: Number(r.dailyNo),
      source: String(r.source ?? "TL"),
      createdAt: new Date(r.createdAt).toISOString(),
    }));
  }
  async setDailyNos(rows: Array<{ id: string; dailyNo: number }>): Promise<void> {
    for (const r of rows) await this.prisma.enquiry.update({ where: { id: r.id }, data: { dailyNo: r.dailyNo } });
  }
  async createEnquiry(data) {
    const { composeSearchText } = await import('./parse');
    const row = await this.prisma.enquiry.create({
      data: {
        ...data,
        searchText: composeSearchText(data),
        imageUrls: JSON.stringify(data.imageUrls ?? []),
        activities: JSON.stringify(data.activities ?? []),
        additionalRequirements: JSON.stringify(data.additionalRequirements ?? []),
        items: JSON.stringify((data as any).items ?? []),
      },
    });
    return mapEnquiry(row)!;
  }
  async updateEnquiry(id, updates, opts) {
    const { composeSearchText } = await import('./parse');
    if (opts?.expect && (await this.getEnquiry(id))?.updatedAt !== opts.expect) throw new StaleWriteError();
    const data: any = { ...updates, updatedAt: new Date() };
    if (data.imageUrls) data.imageUrls = JSON.stringify(data.imageUrls);
    if (data.activities) data.activities = JSON.stringify(data.activities);
    if (data.additionalRequirements) data.additionalRequirements = JSON.stringify(data.additionalRequirements);
    if ((data as any).items) data.items = JSON.stringify((data as any).items);
    // Recompose the identity mark from the merged row (one indexed PK read,
    // alt runtime only) so item renames/vendor quotes stay searchable.
    try {
      const existing: any = await (this.prisma as any).enquiry.findUnique({ where: { id } }).catch(() => null);
      if (existing) {
        const mergedItems = (data as any).items !== undefined ? JSON.parse((data as any).items) : JSON.parse(existing.items ?? '[]');
        data.searchText = composeSearchText({ ...existing, ...updates, items: mergedItems });
      }
    } catch { /* search mark stays stale until next write — never fails a save */ }
    const row = await this.prisma.enquiry.update({ where: { id }, data }).catch(() => null);
    return row ? mapEnquiry(row) : null;
  }
  async listComments(enquiryId: string) {
    const rows = await this.prisma.enquiryComment.findMany({
      where: { enquiryId },
      orderBy: { createdAt: "asc" },
    });
    return rows.map(mapComment).filter(Boolean) as EnquiryComment[];
  }
  async addComment(data) {
    const row = await this.prisma.enquiryComment.create({
      data: { ...data, visibility: normalizeVisibility((data as any)?.visibility), createdAt: new Date() } as any,
    });
    return mapComment(row)!;
  }
  async listAllComments() {
    const rows = await this.prisma.enquiryComment.findMany({ orderBy: { createdAt: "asc" } });
    return rows.map(mapComment).filter(Boolean) as EnquiryComment[];
  }
}