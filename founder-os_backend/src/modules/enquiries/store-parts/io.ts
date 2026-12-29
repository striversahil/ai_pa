import { logStatementIfRow } from '../../../shared/core-log';
import { commitEnquiryInsert, enquiryLogEntry, saveFacts, type AuditActor } from '../audit';
import { enquiryTransitions } from '../transitions';
// Extracted verbatim from store.ts by scripts/refactor/split-module.mjs.
// store.ts re-exports everything public here, so existing imports keep working.
import { StaleWriteError, nextStamp, retryStale } from "../fresh-write";
import { lineMoves, moveThreadsStatement } from "../line-id";
import { changedColumns } from "./columns";
import { istDayKey, istDayBounds, encodeEnquiryCursor, nextDailyNo, ENQUIRY_CURSOR_MAX } from "../types";
import type { EnquiryStore, Enquiry, EnquiryComment } from "../types";
import { composeSearchText, normalizeVisibility } from "../parse";
import { newId, mapEnquiry, mapComment, sanitize } from "./pure";

// ── In-memory (dev / fallback) ────────────────────────────────────────────────
export class MemoryEnquiryStore implements EnquiryStore {
  enquiries: Enquiry[] = [];
  comments: EnquiryComment[] = [];
  seq = 1;
  private dailyCounters = new Map<string, number>();

  async allocateDailyNo(now: Date = new Date()): Promise<number> {
    const key = istDayKey(now);
    const next = (this.dailyCounters.get(key) ?? 0) + 1;
    this.dailyCounters.set(key, next);
    return next;
  }

  async dailyCounter(dayKey: string): Promise<number> {
    return this.dailyCounters.get(dayKey) ?? 0;
  }
  async setDailyNext(dayKey: string, next: number): Promise<void> {
    this.dailyCounters.set(dayKey, Math.max(0, Math.floor(next) - 1));
  }
  async listDayNumbers(dayKey: string) {
    return this.enquiries
      .filter((e) => e.dailyNo !== null && e.dailyNo !== undefined && istDayKey(new Date(e.createdAt)) === dayKey)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
      .map((e) => ({ id: e.id, dailyNo: Number(e.dailyNo), source: e.source, createdAt: e.createdAt }));
  }
  async setDailyNos(rows: Array<{ id: string; dailyNo: number }>): Promise<void> {
    const byId = new Map(rows.map((r) => [r.id, r.dailyNo]));
    for (const e of this.enquiries) {
      const n = byId.get(e.id);
      if (n !== undefined) e.dailyNo = n;
    }
  }

  async listEnquiries() {
    return [...this.enquiries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async listSalesQueue(quotedLimit = 100) {
    const alive = this.enquiries.filter((e) => {
      const st = String((e as any).status ?? '').toLowerCase();
      return st !== 'won' && st !== 'lost';
    });
    const isPending = (e: Enquiry) => !!String((e as any).sentRevisionAt ?? '').trim()
      || String((e as any).rateStatus ?? '') !== 'sent';
    const pending = alive.filter(isPending).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const quoted = alive
      .filter((e) => !isPending(e))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, quotedLimit);
    return { pending, quoted };
  }
  async listEnquiriesPaged(offset: number, limit: number) {
    const all = [...this.enquiries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { rows: all.slice(offset, offset + limit), total: all.length };
  }
  async listEnquiriesCursor(cursor: { createdAt: string; id: string } | null, limit: number) {
    const lim = Math.min(ENQUIRY_CURSOR_MAX, Math.max(1, Math.floor(limit)));
    const all = [...this.enquiries].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
    );
    let start = 0;
    if (cursor) {
      const i = all.findIndex(
        (e) => e.createdAt < cursor.createdAt || (e.createdAt === cursor.createdAt && e.id < cursor.id),
      );
      start = i === -1 ? all.length : i;
    }
    const slice = all.slice(start, start + lim + 1);
    const rows = slice.slice(0, lim);
    const last = rows[rows.length - 1];
    return {
      rows,
      nextCursor: slice.length > lim && last ? encodeEnquiryCursor(last.createdAt, last.id) : null,
    };
  }
  async listCommentsFor(enquiryIds: string[]) {
    const set = new Set(enquiryIds);
    return this.comments.filter((c) => set.has(c.enquiryId)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async searchEnquiries(query: string, limit: number, filters?: { agentId?: string; source?: string }) {
    const lim = Math.min(50, Math.max(1, Math.floor(limit)));
    const q = String(query ?? "").trim().toLowerCase();
    const num = /^\d{1,9}$/.test(q) ? Number(q) : null;
    const hit = (e: Enquiry) => {
      if (filters?.agentId && e.assignedAgentId !== filters.agentId) return false;
      if (filters?.source && (e.source || "TL") !== filters.source) return false;
      if (num !== null && Number((e as any)?.dailyNo) === num) return true;
      // Same identity mark as the D1 searchText column (composed on the fly
      // here — the memory store is dev-only, no write path maintains it).
      return composeSearchText(e).includes(q);
    };
    const all = [...this.enquiries]
      .filter(hit)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const slice = all.slice(0, lim + 1);
    return { rows: slice.slice(0, lim), hasMore: slice.length > lim };
  }
  async getStaffAttribution() {
    // Memory runtime has no roster — Field Staff referrals are rejected there.
    return null;
  }
  async getEnquiry(id: string) {
    return this.enquiries.find((e) => e.id === id) ?? null;
  }
  async createEnquiry(data: Omit<Enquiry, "id" | "createdAt" | "updatedAt">) {
    const now = new Date().toISOString();
    const e: Enquiry = { ...data, id: newId(), createdAt: now, updatedAt: now };
    this.enquiries.push(e);
    return e;
  }
  async updateEnquiry(id: string, updates: Partial<Omit<Enquiry, "id" | "createdAt">>, opts?: { expect?: string }) {
    const i = this.enquiries.findIndex((e) => e.id === id);
    if (i === -1) return null;
    const cur = this.enquiries[i];
    if (opts?.expect && cur.updatedAt !== opts.expect) throw new StaleWriteError();
    this.enquiries[i] = { ...cur, ...updates, updatedAt: nextStamp(cur.updatedAt) };
    return this.enquiries[i];
  }
  async listComments(enquiryId: string) {
    return this.comments.filter((c) => c.enquiryId === enquiryId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async addComment(data: Omit<EnquiryComment, "id" | "createdAt">) {
    const c: EnquiryComment = { ...data, id: newId(), createdAt: new Date().toISOString() };
    this.comments.push(c);
    return c;
  }
  async listAllComments() {
    return this.comments;
  }
}

/** Deleted enquiries stay in the table (unqualify.ts); no read here returns them. */
const LIVE = "unqualifiedAt = ''";

// ── D1 (Cloudflare Worker) ───────────────────────────────────────────────────
export class D1EnquiryStore implements EnquiryStore {
  constructor(private db: any, private actor?: AuditActor) {}

  async listEnquiries() {
    const { results } = await this.db.prepare(`SELECT * FROM Enquiry WHERE ${LIVE} ORDER BY createdAt DESC`).all();
    return ((results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[];
  }
  async listSalesQueue(quotedLimit = 100) {
    const lim = Math.min(200, Math.max(1, Math.floor(quotedLimit)));
    const base = `FROM Enquiry WHERE LOWER(COALESCE(status, '')) NOT IN ('won', 'lost') AND ${LIVE}`;
    // Same predicate as isSalesPendingEnquiry after Zoho retirement: a
    // reopened (revision) row always loops back, otherwise every rate stage
    // except sent is pending. Only these rows (typically tens) leave D1; the
    // 1,000+ quoted rows are never scanned into the response.
    const [pendingRes, quotedRes] = await Promise.all([
      this.db.prepare(
        `SELECT * ${base} AND (TRIM(COALESCE(sentRevisionAt, '')) <> '' OR COALESCE(rateStatus, '') <> 'sent') ORDER BY createdAt DESC, id DESC`,
      ).all(),
      this.db.prepare(
        `SELECT * ${base} AND TRIM(COALESCE(sentRevisionAt, '')) = '' AND rateStatus = 'sent' ORDER BY updatedAt DESC, id DESC LIMIT ?`,
      ).bind(lim).all(),
    ]);
    return {
      pending: (((pendingRes as any)?.results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[],
      quoted: (((quotedRes as any)?.results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[],
    };
  }
  async dataRevision() {
    try {
      const r: any = await this.db.prepare("SELECT rev FROM EnquiryDataRev WHERE id = 1").first();
      const n = Number(r?.rev);
      return Number.isFinite(n) ? n : null;
    } catch { return null; }
  }
  async changedEnquiryIds(rev: number, max: number) {
    try {
      const { results } = await this.db.prepare('SELECT enquiryId FROM EnquiryRowRev WHERE rev > ? LIMIT ?').bind(rev, max).all();
      return ((results || []) as any[]).map((r) => String(r.enquiryId));
    } catch { return null; }
  }
  async listEnquiriesByIds(ids: string[]) {
    const out: Enquiry[] = [];
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      const { results } = await this.db.prepare(
        `SELECT * FROM Enquiry WHERE id IN (${part.map(() => '?').join(',')}) AND ${LIVE}`,
      ).bind(...part).all();
      out.push(...(((results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[]));
    }
    return out;
  }
  async listEnquiriesPaged(offset: number, limit: number) {
    const off = Math.max(0, Math.floor(offset));
    const lim = Math.min(100, Math.max(1, Math.floor(limit)));
    const [page, count] = await Promise.all([
      this.db.prepare(`SELECT * FROM Enquiry WHERE ${LIVE} ORDER BY createdAt DESC LIMIT ? OFFSET ?`).bind(lim, off).all(),
      this.db.prepare(`SELECT COUNT(*) AS total FROM Enquiry WHERE ${LIVE}`).first(),
    ]);
    return {
      rows: (((page as any).results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[],
      total: Number((count as any)?.total ?? 0),
    };
  }
  async listEnquiriesCursor(cursor: { createdAt: string; id: string } | null, limit: number) {
    const lim = Math.min(ENQUIRY_CURSOR_MAX, Math.max(1, Math.floor(limit)));
    const take = lim + 1; // one extra row proves hasMore without a COUNT(*) scan
    const res = cursor
      ? await this.db
          .prepare(
            `SELECT * FROM Enquiry WHERE ${LIVE} AND (createdAt < ? OR (createdAt = ? AND id < ?)) ORDER BY createdAt DESC, id DESC LIMIT ?`,
          )
          .bind(cursor.createdAt, cursor.createdAt, cursor.id, take)
          .all()
      : await this.db
          .prepare(`SELECT * FROM Enquiry WHERE ${LIVE} ORDER BY createdAt DESC, id DESC LIMIT ?`)
          .bind(take)
          .all();
    const slice = (((res as any).results || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[];
    const rows = slice.slice(0, lim);
    const last = rows[rows.length - 1];
    return {
      rows,
      nextCursor: slice.length > lim && last ? encodeEnquiryCursor(last.createdAt, last.id) : null,
    };
  }
  async searchEnquiries(query: string, limit: number, filters?: { agentId?: string; source?: string }) {
    // Single tight-column sweep: `searchText` (write-maintained identity mark,
    // KBs/row) instead of the old 11-column LIKE over `items` (megabytes of
    // base64 per row) + `description`. Same exclusions Zoho enforces in COQL
    // criteria. Numeric fast path (dailyNo =) stays indexed; D1 caps LIKE
    // patterns at 50 bytes — byte-truncate upstream (routes.ts fits to 48).
    const lim = Math.min(50, Math.max(1, Math.floor(limit)));
    const q = String(query ?? "").toLowerCase();
    const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const conds = [`searchText LIKE ? ESCAPE '\\'`];
    const binds: any[] = [pattern];
    if (/^\d{1,9}$/.test(q.trim())) {
      conds.push("dailyNo = ?");
      binds.push(Number(q.trim()));
    }
    const scope: string[] = [];
    if (filters?.agentId) { scope.push("assignedAgentId = ?"); binds.push(filters.agentId); }
    if (filters?.source) { scope.push("COALESCE(NULLIF(source, ''), 'TL') = ?"); binds.push(filters.source); }
    const take = lim + 1;
    const { results } = await this.db
      .prepare(
        `SELECT * FROM Enquiry WHERE ${LIVE} AND (${conds.join(" OR ")})${scope.length ? ` AND ${scope.join(" AND ")}` : ""} ORDER BY createdAt DESC, id DESC LIMIT ?`,
      )
      .bind(...binds, take)
      .all();
    const found = (((results as any) || []) as any[]).map(mapEnquiry).filter(Boolean) as Enquiry[];
    return { rows: found.slice(0, lim), hasMore: found.length > lim };
  }
  async listCommentsFor(enquiryIds: string[]) {
    if (!enquiryIds.length) return [];
    // D1 caps bound parameters at 100 per statement — chunk large sets
    // (complete-queue fetches pass 100+ ids) so the query can never blow up.
    const chunks: string[][] = [];
    for (let i = 0; i < enquiryIds.length; i += 90) chunks.push(enquiryIds.slice(i, i + 90));
    const parts = await Promise.all(chunks.map(async (chunk) => {
      const placeholders = chunk.map(() => "?").join(",");
      const { results } = await this.db.prepare(
        `SELECT * FROM EnquiryComment WHERE enquiryId IN (${placeholders}) ORDER BY createdAt ASC`,
      ).bind(...chunk).all();
      return (((results || []) as any[]).map(mapComment).filter(Boolean) as EnquiryComment[]);
    }));
    return parts.flat().sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
  async allocateDailyNo(now: Date = new Date()): Promise<number> {
    const key = `enquiry:daily:${istDayKey(now)}`;
    const at = new Date().toISOString();
    // One statement: the number is the one THIS increment produced. Reading the
    // counter back separately could hand two enquiries the same number.
    const row: any = await this.db.prepare(
      `INSERT INTO Setting(key, value, updatedAt) VALUES(?, '1', ?) ` +
      `ON CONFLICT(key) DO UPDATE SET value = CAST(Setting.value AS INTEGER) + 1, updatedAt = excluded.updatedAt RETURNING value`,
    ).bind(key, at).first();
    const n = Number(row?.value);
    if (!Number.isFinite(n) || n < 1) throw new Error("Could not allocate the daily enquiry number — nothing was saved. Please try again.");
    return Math.floor(n);
  }
  // ── Numbering control (Sales Controller) ─────────────────────────────────
  // The atomic counter above IS the knob: pointing it at next-1 makes the
  // next allocation return `next`, and the increment keeps creates race-free.
  // A rebase rewrites the day in ONE batch, then parks the counter after it.
  async dailyCounter(dayKey: string): Promise<number> {
    const row: any = await this.db
      .prepare("SELECT value FROM Setting WHERE key = ?")
      .bind("enquiry:daily:" + dayKey)
      .first();
    const n = Number(row?.value ?? 0);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  async setDailyNext(dayKey: string, next: number): Promise<void> {
    const value = String(Math.max(0, Math.floor(next) - 1));
    await this.db
      .prepare(
        "INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) " +
          "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt",
      )
      .bind("enquiry:daily:" + dayKey, value, new Date().toISOString())
      .run();
  }
  async listDayNumbers(dayKey: string) {
    const { startIso, endIso } = istDayBounds(dayKey);
    const { results } = await this.db
      .prepare(
        "SELECT id, dailyNo, source, createdAt FROM Enquiry " +
          "WHERE dailyNo IS NOT NULL AND createdAt >= ? AND createdAt < ? " +
          "ORDER BY createdAt ASC, id ASC",
      )
      .bind(startIso, endIso)
      .all();
    return ((results || []) as any[]).map((r) => ({
      id: String(r.id),
      dailyNo: Number(r.dailyNo),
      source: String(r.source ?? "TL"),
      createdAt: String(r.createdAt ?? ""),
    }));
  }
  async setDailyNos(rows: Array<{ id: string; dailyNo: number }>): Promise<void> {
    if (!rows.length) return;
    const stmt = this.db.prepare("UPDATE Enquiry SET dailyNo = ? WHERE id = ?");
    await this.db.batch(rows.map((r) => stmt.bind(r.dailyNo, r.id)));
  }
  async getStaffAttribution(id: string) {
    const row: any = await this.db
      .prepare("SELECT id, name, type, region, deleted, absentSince FROM Telecaller WHERE id = ?")
      .bind(id)
      .first();
    if (!row) return null;
    return {
      id: String(row.id),
      name: String(row.name ?? ''),
      region: String(row.region ?? ''),
      type: String(row.type ?? 'telecaller'),
      deleted: !!Number(row.deleted ?? 0),
      absentSince: row.absentSince ? String(row.absentSince) : null,
    };
  }
  async getEnquiry(id: string) {
    const row = await this.db.prepare(`SELECT * FROM Enquiry WHERE id = ? AND ${LIVE}`).bind(id).first();
    return mapEnquiry(row);
  }
  async createEnquiry(data: Omit<Enquiry, "id" | "createdAt" | "updatedAt">) {
    const now = new Date().toISOString();
    const e: Enquiry = sanitize({ ...data, id: newId(), createdAt: now, updatedAt: now });
    const insert = this.db
      .prepare(
        "INSERT INTO Enquiry (id, estNumber, organizationId, dailyNo, source, enquiryNumber, sourceLead, location, clientCompany, contactName, contactEmail, contactPhone, title, description, priority, status, rateStatus, procurementSubmittedAt, sentRevisionAt, assignedAgentId, fieldStaffId, loggedByAgentId, createdAt, updatedAt, imageUrls, activities, additionalRequirements, items, searchText) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      )
      .bind(
        e.id, e.estNumber, (e as any).organizationId ?? "", e.dailyNo, e.source, e.enquiryNumber, e.sourceLead, e.location, e.clientCompany, e.contactName, e.contactEmail, e.contactPhone, e.title, e.description,
        e.priority, e.status, e.rateStatus, e.procurementSubmittedAt, (e as any).sentRevisionAt ?? "", e.assignedAgentId,
        (e as any).fieldStaffId ?? "", (e as any).loggedByAgentId ?? "", e.createdAt, e.updatedAt,
        JSON.stringify(e.imageUrls ?? []), JSON.stringify(e.activities ?? []), JSON.stringify(e.additionalRequirements ?? []), JSON.stringify(e.items ?? []), (e as any).searchText ?? "",
      );
    if (!this.actor) await insert.run();
    else await commitEnquiryInsert(this.db, insert, {
      ...enquiryLogEntry({ ...this.actor, enquiryId: e.id, enquiryNumber: e.enquiryNumber, eventType: "enquiry.created", source: 'API' }),
      changes: saveFacts(null, e),
    });
    return e;
  }
  async updateEnquiry(id: string, updates: Partial<Omit<Enquiry, "id" | "createdAt">>, opts?: { expect?: string }) {
    return retryStale(async () => {
      const existing = await this.getEnquiry(id);
      if (!existing) return null;
      if (opts?.expect && existing.updatedAt !== opts.expect) throw new StaleWriteError();
      const merged: Enquiry = sanitize({ ...existing, ...updates, updatedAt: nextStamp(existing.updatedAt) });
      const { cols, binds } = changedColumns(merged, updates);
      const write = this.db
        .prepare(`UPDATE Enquiry SET ${cols.map((c) => `${c}=?`).join(", ")} WHERE id=? AND updatedAt=? AND unqualifiedAt=''`)
        .bind(...binds, id, existing.updatedAt);
      const threads = updates.items
        ? moveThreadsStatement(this.db, id, lineMoves(existing.items ?? [], merged.items ?? []), merged.updatedAt)
        : null;
      // One transaction: a line and the queries raised on it move together.
      const logs = this.actor ? enquiryTransitions(existing, merged).map(eventType =>
        logStatementIfRow(this.db, {
          ...enquiryLogEntry({ ...this.actor, enquiryId: id, enquiryNumber: merged.enquiryNumber, eventType, source: 'API' }),
          changes: saveFacts(existing, merged),
        }, { table: 'Enquiry', id, liveEnquiry: { version: existing.updatedAt } })) : [];
      const res: any = threads || logs.length
        ? (await this.db.batch([...logs, write, ...(threads ? [threads] : [])]))[logs.length]
        : await write.run();
      if (!(Number(res?.meta?.changes ?? 0) > 0)) throw new StaleWriteError();
      return merged;
    }, !!opts?.expect);
  }
  async listComments(enquiryId: string) {
    const { results } = await this.db.prepare("SELECT * FROM EnquiryComment WHERE enquiryId = ? ORDER BY createdAt ASC").bind(enquiryId).all();
    return ((results || []) as any[]).map(mapComment).filter(Boolean) as EnquiryComment[];
  }
  async addComment(data: Omit<EnquiryComment, "id" | "createdAt">) {
    const c: EnquiryComment = { ...data, visibility: normalizeVisibility((data as any)?.visibility), id: newId(), createdAt: new Date().toISOString() };
    const insert = this.db
      .prepare("INSERT INTO EnquiryComment (id, enquiryId, agentId, content, createdAt, parentId, imageUrl, visibility) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .bind(c.id, c.enquiryId, c.agentId, c.content, c.createdAt, c.parentId, c.imageUrl ?? null, c.visibility ?? 'sales');
    if (!this.actor) await insert.run();
    else await commitEnquiryInsert(this.db, insert, {
      ...enquiryLogEntry({ ...this.actor, enquiryId: c.enquiryId,  eventType: "enquiry.comment_added", source: 'API' }),
      changes: {commentId: c.id},
    });
    return c;
  }
  async listAllComments() {
    const { results } = await this.db.prepare("SELECT * FROM EnquiryComment ORDER BY createdAt ASC").all();
    return ((results || []) as any[]).map(mapComment).filter(Boolean) as EnquiryComment[];
  }
}
