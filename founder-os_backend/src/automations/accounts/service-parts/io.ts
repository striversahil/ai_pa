// Extracted verbatim from service.ts by scripts/refactor/split-module.mjs.
// service.ts re-exports everything public here, so existing imports keep working.
import { prisma } from "../../../shared/prisma";
import { SEED_TASKS } from "../seed-tasks";
import { logger } from "../../../shared/logger";
import { cacheDel, cacheGet, cacheSet, cached } from "../../../shared/cache";
import { mirrorRosterRow } from "../../../modules/core/sync";
import { isDueOn, slotsFor, slotKey, SLOT_MAIN, SLOT_SENIOR, SLOT_JUNIOR, normName, LANE_SLOTS, addDays, istDateStr, DATA_CACHE_PREFIX, DUES_SIG_KEY, DUE_SYNC_TTL_MS, UNSCHEDULED_RULES, parseRule, windowGraceStart, toAttachmentJson, missStreak, summarizePayments, DATA_TTL_MS, ISO_DAY, diffDays, fmtMins, normId, cleanTemplateInput, toPaymentAttachment, toPaymentRow, mondayOf } from "./pure";
import type { LaneScope, PaymentAttachment, PaymentDueRow } from "./types";
import { getThreadsForDashboard, materialiseMisses, MAINTENANCE_LOOKBACK_DAYS } from "../thread-io";
import { logAccounts } from "../audit";

export async function ensureSeedTemplates(): Promise<void> {
  try {
    const count = await prisma.accountsTaskTemplate.count();
    if (count > 0) return;
    for (const t of SEED_TASKS) {
      await (prisma as any).accountsTaskTemplate.create({ data: { ...(t as any) } });
    }
    logger.info({ n: SEED_TASKS.length }, 'accounts: seeded follow-up templates');
  } catch (e: any) {
    logger.warn({ err: e?.message }, 'accounts: seed failed (best-effort)');
  }
}

/** Ensure one log row per due template for `dateStr` (idempotent). */
export async function ensureInstances(dateStr: string): Promise<number> {
  await ensureSeedTemplates();
  await splitSharedMains();
  const templates = await prisma.accountsTaskTemplate.findMany({ where: { active: true } });
  const due = templates.filter((t: any) => isDueOn(t, dateStr));
  if (due.length === 0) return 0;
  const wanted = new Map<string, { t: any; slot: string }>();
  for (const t of due as any[]) {
    for (const slot of slotsFor(t)) wanted.set(slotKey((t as any).id, slot), { t, slot });
  }
  const existing = await prisma.accountsTaskLog.findMany({
    where: { dueDate: dateStr, templateId: { in: due.map((t: any) => t.id) } },
    select: { templateId: true, slot: true },
  });
  const have = new Set((existing as any[]).map((r) => slotKey(r.templateId, r.slot)));
  const missing = [...wanted.entries()].filter(([k]) => !have.has(k));
  if (missing.length === 0) return 0;
  // One batched INSERT + one re-read (2 round trips total). Unique
  // (templateId, dueDate, slot) keeps concurrent rollovers idempotent — on
  // conflict the batch throws and we fall back to idempotent per-row creates.
  try {
    const rows = await (prisma as any).accountsTaskLog.createManyAndReturn({
      data: missing.map(([, { t, slot }]) => ({ templateId: String(t.id), dueDate: dateStr, slot, status: 'pending' })),
    });
    return Array.isArray(rows) ? rows.length : missing.length;
  } catch {
    const results = await Promise.all(missing.map(async ([, { t, slot }]) => {
      try {
        await prisma.accountsTaskLog.create({ data: { templateId: t.id, dueDate: dateStr, slot, status: 'pending' } });
        return 1;
      } catch { return 0; /* unique race — ignore */ }
    }));
    return results.reduce<number>((a, b) => a + b, 0);
  }
}

/**
 * One-time-per-row backfill for the shared-slot change (migration 0042):
 * shared templates whose instance is still the legacy slot='main' get one
 * copy per lane and the main row is removed (its proof files are duplicated
 * onto the copies — metadata only, bytes shared via the same KV key).
 * A Done stays done ONLY in the lane of whoever did it (roster-matched via
 * accountantId, else doneBy-name); the other lane restarts as pending with a
 * clean slate. Idempotent — no-ops when no shared mains remain.
 */
export async function splitSharedMains(): Promise<number> {
  const mains = await (prisma as any).accountsTaskLog.findMany({
    where: { slot: SLOT_MAIN },
    include: { template: true },
  }).catch(() => []);
  const shared = (mains as any[]).filter((l) => !!l?.template?.isShared);
  if (!shared.length) return 0;
  const roster = (await prisma.accountant.findMany({ where: { deleted: false } }).catch(() => [])) as any[];
  const laneOf = (accId: unknown, doneBy: unknown): string | null => {
    if (accId) {
      const r = roster.find((x) => String(x.id) === String(accId));
      if (r && (String(r.role) === SLOT_SENIOR || String(r.role) === SLOT_JUNIOR)) return String(r.role);
    }
    const n = normName(doneBy);
    if (n && n.length >= 3) {
      const hits = roster.filter((x) => {
        const rn = normName(x.name);
        return rn && (rn === n || rn.startsWith(n) || n.startsWith(rn));
      });
      if (hits.length === 1) return String(hits[0].role);
    }
    return null;
  };
  let split = 0;
  for (const m of shared) {
    const wasDone = String(m.status) === 'done';
    const doneLane = wasDone ? (laneOf(m.accountantId, m.doneBy) ?? SLOT_SENIOR) : null;
    const base = {
      templateId: String(m.templateId),
      dueDate: String(m.dueDate),
      remark: m.remark ?? null,
      timeSpentMin: m.timeSpentMin ?? null,
      updatedBy: m.updatedBy ?? null,
    };
    const copies: any[] = [];
    for (const slot of LANE_SLOTS) {
      const keep = !wasDone || slot === doneLane;
      const row: any = await (prisma as any).accountsTaskLog.create({
        data: {
          ...base,
          slot,
          status: keep ? String(m.status) : 'pending',
          remark: keep ? base.remark : null,
          doneBy: keep ? (m.doneBy ?? null) : null,
          timeSpentMin: keep ? base.timeSpentMin : null,
          accountantId: keep ? (m.accountantId ?? null) : null,
        },
      }).catch(() => null);
      if (!row) break;
      copies.push(row);
    }
    if (copies.length !== LANE_SLOTS.length) continue; // race — leave main for next pass
    const files = await (prisma as any).accountsTaskAttachment.findMany({
      where: { logId: String(m.id) },
    }).catch(() => []);
    for (const target of copies) {
      // Proof belongs to the lane that earned it; open rows share it (same
      // work-in-progress evidence for both lanes).
      if (wasDone && String((target as any).slot) !== doneLane) continue;
      for (const f of files as any[]) {
        await (prisma as any).accountsTaskAttachment.create({
          data: {
            logId: String((target as any).id),
            fileName: f.fileName, mime: f.mime, size: f.size,
            kvKey: f.kvKey, uploadedBy: f.uploadedBy,
          },
        }).catch(() => {});
      }
    }
    await (prisma as any).accountsTaskLog.delete({ where: { id: String(m.id) } }).catch(() => {});
    await (prisma as any).accountsTaskAttachment.deleteMany({ where: { logId: String(m.id) } }).catch(() => {});
    split++;
  }
  if (split) await invalidateAccountsCache();
  return split;
}

/** No-op since the per-day model: past unresolved rows are NOT rewritten.
 *  They stay pending/inprogress on their own day and read as "not done" in
 *  the Incomplete tab. Legacy `overdue` rows (materialised before this
 *  change) are still treated as incomplete at serve time. Kept for the
 *  rollover call-site compat. */
export async function flagOverdue(_todayStr: string): Promise<number> {
  return 0;
}

/**
 * Carryover: unresolved (pending/overdue/inprogress) instances of the given
 * templates from BEFORE `dateStr` (lookback window). The today-only taskbar
 * would otherwise hide a missed window day behind today's fresh instance —
 * this map lets today's row wear a "missed 15th" badge and count as overdue.
 */
export async function getCarriedOverdue(
  templateIds: string[], dateStr: string, lookbackDays = 120,
): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!templateIds.length) return out;
  const from = addDays(dateStr, -lookbackDays);
  const rows = await (prisma as any).accountsTaskLog.findMany({
    where: {
      templateId: { in: templateIds },
      dueDate: { gte: from, lt: dateStr },
      status: { in: ['pending', 'overdue', 'inprogress', 'not_done'] },
    },
    select: { templateId: true, dueDate: true, slot: true },
    orderBy: { dueDate: 'asc' },
    take: 2000,
  }).catch(() => []);
  for (const r of rows as any[]) {
    const k = slotKey(r.templateId, r.slot);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(String(r.dueDate));
  }
  return out;
}

export async function runDailyRollover(): Promise<{ date: string; created: number; overdue: number }> {
  const today = istDateStr();
  const created = await ensureInstances(today);
  const overdue = await flagOverdue(today);
  await invalidateAccountsCache();
  await syncDueReceiptMirror(today).catch(() => null); // day rollover re-mirrors (reads never do)
  return { date: today, created, overdue };
}

export async function invalidateAccountsCache(): Promise<void> {
  try { await cacheDel(DATA_CACHE_PREFIX.slice(0, -1)); } catch { /* best-effort */ }
  try {
    const { cacheDelPrefix } = await import('../../../shared/cache');
    await cacheDelPrefix(DATA_CACHE_PREFIX);
  } catch { /* older cache module without prefix del */ }
}

export async function computeDashboard(
  dateStr: string,
  scope: { scope: LaneScope | null; isAdmin: boolean } | null = null,
) {
  // Phase-0 perf probe: wall-clock cost of one full compute, read live from
  // `meta.computeMs` (cold = off-date cache key, warm = repeat fetch).
  const t0 = Date.now();
  const ph: Record<string, number> = {};
  let pt = Date.now();
  const mark = (k: string): void => { const n = Date.now(); ph[k] = (ph[k] ?? 0) + (n - pt); pt = n; };
  /** Phase-1: self-contained timing for parallel sections (no shared cursor). */
  const timed = async <T>(k: string, fn: () => Promise<T>): Promise<T> => {
    const s = Date.now();
    try {
      return await fn();
    } finally {
      ph[k] = Date.now() - s;
    }
  };
  await ensureInstances(dateStr);
  mark('ensure');
  const [roster, allTemplates, logs] = await Promise.all([
    prisma.accountant.findMany({ where: { deleted: false }, orderBy: { order: 'asc' } }),
    prisma.accountsTaskTemplate.findMany({ where: { active: true }, orderBy: { order: 'asc' } }),
    prisma.accountsTaskLog.findMany({
      where: { dueDate: dateStr },
      include: { template: true, accountant: true },
    }),
  ]);
  // Payment dues (kind='payment') live in the Payment dues tab, never in the
  // task lanes — filter them here; getPaymentDues() serves them separately.
  const templates = (allTemplates as any[]).filter((t) => String(t.kind || 'task') !== 'payment');
  // Repair missed days on READ as well (bounded 14-day lookback, one SELECT +
  // one UPDATE-many). The 02:30 UTC cron is the primary writer, but a cron
  // hiccup must never let a due day disappear from the thread. Called
  // directly (not runThreadMaintenance) so we don't invalidate the cache
  // entry this very compute is filling.
  if (templates.length) {
    await materialiseMisses(templates, addDays(dateStr, -MAINTENANCE_LOOKBACK_DAYS), dateStr).catch(() => 0);
  }
  const logIds = (logs as any[]).map((l) => String(l.id)).filter(Boolean);
  const attachments = logIds.length
    ? await (prisma as any).accountsTaskAttachment.findMany({
      where: { logId: { in: logIds } },
      orderBy: { createdAt: 'asc' },
    }).catch(() => [])
    : [];
  mark('mainReads');
  const bySlot = new Map((logs as any[]).map((l) => [slotKey(l.templateId, l.slot), l]));
  const active = (templates as any[]).filter((t) => !UNSCHEDULED_RULES.has(String(parseRule(t)?.type ?? t.ruleType ?? '')));
  // Lane enforcement: non-root viewers only receive their own lane (their role
  // plus shared). Shared templates are visible in BOTH lanes regardless of
  // ownerRole — each lane gets its own slot copy (see slotsFor). Admins, and
  // logged-out callers where the auth gate is off (local/dev), receive
  // everything. Logged-in non-roster viewers receive nothing but the team board.
  const laneRole = scope && !scope.isAdmin ? (scope.scope?.selfRole ?? null) : null;
  const laneEnforced = !!scope && !scope.isAdmin;
  const inLane = (t: any) => !laneEnforced || (laneRole !== null && (t.ownerRole === 'either' || t.ownerRole === laneRole || !!t.isShared));
  // A shared template in the wrong lane renders nothing: lane viewers only
  // ever see their own slot copy (a senior must never see/touch the junior
  // copy, and vice versa — that was the shared-Done bug).
  const inSlot = (t: any, slot: string) => !laneEnforced || !(t as any).isShared || slot === laneRole;
  const dueTemplates = active.filter((t) => inLane(t) && isDueOn(t, dateStr));
  const carried = await timed('carried', () => getCarriedOverdue(dueTemplates.map((t) => String(t.id)), dateStr));
  // Range grace: while a window is still open, earlier unresolved days inside
  // the same window are grace (plain pending, no red) — strip them from the
  // carryover so neither today's card nor the Incomplete tray counts them.
  const graceByTemplate = new Map<string, string>();
  for (const t of dueTemplates as any[]) {
    const g = windowGraceStart(t, dateStr);
    if (g) graceByTemplate.set(String(t.id), g);
  }
  const carriedEffective = new Map<string, string[]>();
  for (const [k, v] of carried) {
    // Carryover keys are per (template :: slot); grace windows are per template.
    const g = graceByTemplate.get(String(k).split('::')[0]);
    const kept = g ? v.filter((dd) => dd < g) : v;
    if (kept.length) carriedEffective.set(k, kept);
  }
  const filesByLog = new Map<string, any[]>();
  for (const f of attachments as any[]) {
    const k = String(f.logId);
    if (!filesByLog.has(k)) filesByLog.set(k, []);
    filesByLog.get(k)!.push(toAttachmentJson(f));
  }
  // Include due-but-not-yet-instantiated templates defensively.
  // Repeat rule: EVERY due template gets its own fresh entry each day even
  // when an older instance of the same task is still not done — the missed
  // row stays in the Incomplete tab with its own days-missed count, and today
  // always shows as a new entry (never suppressed by the backlog).
  // Day-1 rule: a fresh entry is simply done / not-done — it reads incomplete
  // only after its own day has passed (dueDate < today). Past misses live in
  // the Incomplete tab, never on today's card.
  const toItem = (t: any, log: any, slot: string) => {
      const status = log?.status ?? 'pending';
      const missed = carriedEffective.get(slotKey(t.id, (t as any).isShared ? slot : SLOT_MAIN)) ?? [];
      const pastDue = String(dateStr) < istDateStr();
      const isOverdueRow = status === 'overdue' || status === 'not_done' || ((status === 'pending' || status === 'inprogress') && pastDue);
      return {
        templateId: t.id,
        title: t.title,
        description: t.description,
        frequency: t.frequency,
        ownerRole: t.ownerRole,
        dueDay: t.dueDay,
        dueMonth: t.dueMonth,
        ruleType: t.ruleType ?? parseRule(t)?.type ?? null,
        dueLabel: t.rawText ?? null,
        isShared: !!t.isShared,
        slot,
        employeeRaw: t.employeeRaw ?? null,
        logId: log?.id ?? null,
        status,
        remark: log?.remark ?? null,
        doneBy: log?.doneBy ?? null,
        timeSpentMin: log?.timeSpentMin ?? null,
        accountantId: log?.accountantId ?? null,
        accountantName: log?.accountant?.name ?? null,
        updatedAt: log?.updatedAt ?? null,
        attachments: log ? (filesByLog.get(String(log.id)) ?? []) : [],
        // Missed earlier window days (carryover) + stale legacy rows.
        missed,
        overdue: isOverdueRow,
        incomplete: isOverdueRow,
        // Consecutive-miss count is filled by the streak pass below (needs the
        // tray's unresolved-day sets, fetched after this loop).
        daysOverdue: 0,
        daysIncomplete: 0,
      };
    };
  const items = dueTemplates
    .flatMap((t) => {
      // Shared templates render once per lane, each bound to its own slot
      // copy — a Done in one lane can never flip the other lane's card.
      const slots = (t as any).isShared ? [...LANE_SLOTS] : [SLOT_MAIN];
      return slots
        .filter((slot) => inSlot(t, slot))
        .map((slot) => toItem(t, bySlot.get(slotKey((t as any).id, slot)), slot));
    });
  const OPEN = new Set(['pending', 'inprogress', 'overdue', 'not_done']);
  const overdueCount = items.filter((i) => i.overdue && i.status !== 'done' && i.status !== 'skipped').length;
  const openCount = items.filter((i) => OPEN.has(i.status)).length;
  const inProgressCount = items.filter((i) => i.status === 'inprogress').length;
  const doneCount = items.filter((i) => i.status === 'done').length;
  // Shared items carry their lane in `slot`: each lane lists only its own
  // copy. Ordinary 'either' tasks stay single-row (first Done wins for all).
  const split = (role: string) => items.filter((i) => (i as any).isShared
    ? (i as any).slot === role
    : (i.ownerRole === role || i.ownerRole === 'either'));
  // Frequency breakdown for TODAY — lets the dashboard show daily / weekly / monthly / quarterly / yearly completion vs incomplete.
  const FREQ_ORDER = ['daily', 'weekly', 'monthly', 'quarterly', 'yearly'] as const;
  const freqStats = FREQ_ORDER.map((freq) => {
    const group = items.filter((i) => i.frequency === freq);
    const total = group.length;
    const done = group.filter((i) => i.status === 'done').length;
    const overdue = group.filter((i) => (i.overdue || i.status === 'not_done') && i.status !== 'done' && i.status !== 'skipped').length;
    const inprogress = group.filter((i) => i.status === 'inprogress').length;
    const pending = group.filter((i) => i.status === 'pending' || i.status === 'overdue').length;
    const completionPct = total > 0 ? Math.round((done / total) * 100) : 100;
    return { frequency: freq, total, done, pending, inprogress, overdue, incomplete: overdue, completionPct };
  });
  // Reference tasks with no fixed date (variable_per_item / to_be_decided):
  // always visible, never auto-instantiated, never overdue.
  const unscheduled = (templates as any[])
    .filter((t) => inLane(t) && UNSCHEDULED_RULES.has(String(parseRule(t)?.type ?? t.ruleType ?? '')))
    .map((t) => ({
      templateId: t.id,
      title: t.title,
      description: t.description,
      frequency: t.frequency,
      ownerRole: t.ownerRole,
      ruleType: t.ruleType ?? parseRule(t)?.type ?? null,
      note: (() => { try { return JSON.parse(String(t.ruleJson || '{}')).note ?? null; } catch { return null; } })(),
      dueLabel: t.rawText ?? null,
      isShared: !!t.isShared,
      employeeRaw: t.employeeRaw ?? null,
    }));
  // Incomplete tray: EVERY unresolved instance BEFORE today (same 120-day window
  // as carryover, capped at 500). Each repeat shows as its own row — a daily
  // missed 3 days in a row lists 3 rows, each with its own days-missed age.
  // The today-only taskbar would otherwise hide a missed daily/weekly until
  // its next due date — this list stays visible until each row is done, and
  // honours the same lane scoping as items. Per-day model: rows are never
  // rewritten to `overdue`; legacy `overdue` rows are included as not-done.
  // Phase-1: tray + history + team + dues + payHistory are mutually
  // independent (all read from the snapshots above) — one Promise.all instead
  // of five sequential awaits. The dispatch-cash ledger moved to the CRM
  // dispatch floor (2026-11-26), so it no longer rides this payload.
  const trayP = timed('tray', async () => {
  const overdueLogs = await (prisma as any).accountsTaskLog.findMany({
    where: {
      dueDate: { gte: addDays(dateStr, -120), lt: dateStr },
      status: { in: ['pending', 'overdue', 'inprogress', 'not_done'] },
    },
    include: { template: true, accountant: true },
    orderBy: { dueDate: 'asc' },
    take: 500,
  }).catch(() => []);
  const overdueIds = (overdueLogs as any[]).map((l: any) => String(l.id)).filter(Boolean);
  const overdueFiles = overdueIds.length
    ? await (prisma as any).accountsTaskAttachment.findMany({
      where: { logId: { in: overdueIds } },
      orderBy: { createdAt: 'asc' },
    }).catch(() => [])
    : [];
  const overdueFilesByLog = new Map<string, any[]>();
  for (const f of overdueFiles as any[]) {
    const k = String(f.logId);
    if (!overdueFilesByLog.has(k)) overdueFilesByLog.set(k, []);
    overdueFilesByLog.get(k)!.push(f);
  }
  const overdueLogsScoped = (overdueLogs as any[])
    .filter((log: any) => log?.template && (log.template as any).active !== false && inLane(log.template))
    // Payment dues never enter the task Incomplete tray — they live in the
    // Payment dues tab (getPaymentDues), which has its own overdue bucket.
    .filter((log: any) => String((log.template as any)?.kind || 'task') !== 'payment')
    // Range grace: unresolved rows inside a still-open window stay out of the
    // Incomplete tray until the window's last day passes.
    .filter((log: any) => {
      const g = graceByTemplate.get(String((log as any).templateId));
      return !g || String((log as any).dueDate) < g;
    })
    // Lane viewers see only their own slot copy of shared rows (same rule as
    // today's cards — prevents cross-lane Done leakage in the tray too).
    .filter((log: any) => {
      const t: any = log.template;
      if (!laneEnforced || !t?.isShared) return true;
      return String((log as any).slot ?? SLOT_MAIN) === laneRole;
    });
  // Unresolved-day sets per (template :: slot) — the input for
  // consecutive-miss streaks on both today's cards and tray rows. A miss in
  // one lane must not inflate the other lane's streak.
  const unresolvedByTemplate = new Map<string, Set<string>>();
  for (const log of overdueLogsScoped) {
    const k = slotKey((log as any).templateId, (log as any).slot);
    if (!unresolvedByTemplate.has(k)) unresolvedByTemplate.set(k, new Set());
    unresolvedByTemplate.get(k)!.add(String((log as any).dueDate).slice(0, 10));
  }
  const templateById = new Map<string, any>((templates as any[]).map((t) => [String(t.id), t]));
  // Streak pass: today's cards count the trailing run before today…
  for (const it of items as any[]) {
    const tpl = templateById.get(String(it.templateId));
    const set = unresolvedByTemplate.get(slotKey(it.templateId, (it as any).isShared ? (it as any).slot : SLOT_MAIN)) ?? new Set<string>();
    const s = tpl ? missStreak(tpl, addDays(dateStr, -1), set) : 0;
    it.daysOverdue = s;
    it.daysIncomplete = s;
  }
  const overdueList = overdueLogsScoped
    .map((log: any) => {
      const t: any = log.template;
      return {
        templateId: t.id,
        title: t.title,
        description: t.description,
        frequency: t.frequency,
        ownerRole: t.ownerRole,
        dueDay: t.dueDay,
        dueMonth: t.dueMonth,
        ruleType: t.ruleType ?? parseRule(t)?.type ?? null,
        dueLabel: t.rawText ?? null,
        isShared: !!t.isShared,
        slot: String((log as any).slot ?? SLOT_MAIN),
        employeeRaw: t.employeeRaw ?? null,
        logId: log.id,
        dueDate: String(log.dueDate),
        status: log.status,
        remark: log.remark ?? null,
        doneBy: log.doneBy ?? null,
        timeSpentMin: log.timeSpentMin ?? null,
        accountantId: log.accountantId ?? null,
        accountantName: log.accountant?.name ?? null,
        updatedAt: log.updatedAt ?? null,
        attachments: overdueFilesByLog.get(String(log.id)) ?? [],
        missed: [],
        overdue: true,
        incomplete: true,
        daysOverdue: 0, // streak pass below
        daysIncomplete: 0, // streak pass below
      };
    });
  // …and each tray row counts the trailing run ending on its own due date.
  for (const row of overdueList as any[]) {
    const tpl = templateById.get(String(row.templateId));
    const set = unresolvedByTemplate.get(slotKey(row.templateId, row.isShared ? row.slot : SLOT_MAIN)) ?? new Set<string>();
    const s = tpl ? missStreak(tpl, String(row.dueDate), set) : 0;
    row.daysOverdue = s;
    row.daysIncomplete = s;
  }
  return overdueList;
  });
  // Historical done — last 30 days BEFORE today, lane-scoped, capped.
  // Gives the Done tab's missing context and powers the new History view.
  const historyP = timed('history', async () => {
  const historyLogsRaw = await (prisma as any).accountsTaskLog.findMany({
    where: {
      dueDate: { gte: addDays(dateStr, -30), lt: dateStr },
      status: { in: ['done', 'skipped'] },
    },
    include: { template: true, accountant: true },
    orderBy: [{ dueDate: 'desc' }, { updatedAt: 'desc' }],
    take: 300,
  }).catch(() => []);
  const historyIds = (historyLogsRaw as any[]).map((l: any) => String(l.id)).filter(Boolean);
  const historyFiles = historyIds.length
    ? await (prisma as any).accountsTaskAttachment.findMany({
        where: { logId: { in: historyIds } },
        orderBy: { createdAt: 'asc' },
      }).catch(() => [])
    : [];
  const historyFilesByLog = new Map<string, any[]>();
  for (const f of historyFiles as any[]) {
    const k = String(f.logId);
    if (!historyFilesByLog.has(k)) historyFilesByLog.set(k, []);
    historyFilesByLog.get(k)!.push(toAttachmentJson(f));
  }
  const history = (historyLogsRaw as any[])
    .filter((log: any) => log?.template && (log.template as any).active !== false && inLane(log.template))
    // Payment dues never enter the task History tab — paid cycles live in the
    // Payment dues tab's Paid bucket.
    .filter((log: any) => String((log.template as any)?.kind || 'task') !== 'payment')
    .filter((log: any) => {
      const t: any = log.template;
      if (!laneEnforced || !t?.isShared) return true;
      return String((log as any).slot ?? SLOT_MAIN) === laneRole;
    })
    .map((log: any) => {
      const t: any = log.template;
      return {
        templateId: t.id,
        title: t.title,
        description: t.description,
        frequency: t.frequency,
        ownerRole: t.ownerRole,
        dueDay: t.dueDay,
        dueMonth: t.dueMonth,
        ruleType: t.ruleType ?? parseRule(t)?.type ?? null,
        dueLabel: t.rawText ?? null,
        isShared: !!t.isShared,
        slot: String((log as any).slot ?? SLOT_MAIN),
        employeeRaw: t.employeeRaw ?? null,
        logId: log.id,
        dueDate: String(log.dueDate),
        status: log.status,
        remark: log.remark ?? null,
        doneBy: log.doneBy ?? null,
        timeSpentMin: log.timeSpentMin ?? null,
        accountantId: log.accountantId ?? null,
        accountantName: log.accountant?.name ?? null,
        updatedAt: log.updatedAt ?? null,
        attachments: historyFilesByLog.get(String(log.id)) ?? [],
        missed: [],
        overdue: false,
        incomplete: false,
      };
    });
  return history;
  });
  const [overdueList, history, team, paymentDues, paymentHistory, threads] = await Promise.all([
    trayP,
    historyP,
    timed('team', () => computeTeam(dateStr, carriedEffective, { roster, todayLogs: logs })),
    timed('dues', () => getPaymentDues(dateStr)),
    timed('payHistory', () => getPaymentHistory(dateStr)),
    // Task threads (migration 0166): one row per task × lane with the window's
    // per-day counts. Expand a row → GET /api/accounts/tasks/:id/thread.
    // Same lane scoping as the per-day cards: a lane viewer receives only their
    // own copy of a shared task and never another lane's private task.
    timed('threads', async () => {
      const rows = await getThreadsForDashboard(dateStr).catch(() => [] as any[]);
      if (!laneEnforced) return rows;
      return rows
        .filter((r: any) => inLane(r))
        .map((r: any) => ({ ...r, slots: r.slots.filter((s: any) => inSlot(r, s.slot)) }))
        .filter((r: any) => r.slots.length > 0);
    }),
  ]);
  return {
    meta: {
      date: dateStr,
      today: istDateStr(),
      // Calc version tag (shown tiny in the UI header): proves which backend
      // logic produced these numbers. Bump when the dashboard math changes.
      computeV: 'thread-1',
      total: items.length,
      open: openCount,
      inProgress: inProgressCount,
      done: doneCount,
      overdue: overdueCount,
      incomplete: overdueCount,
      generatedAt: new Date().toISOString(),
      computeMs: Date.now() - t0,
      phaseMs: ph,
      isAdmin: scope?.isAdmin ?? true,
      self: scope && !scope.isAdmin && scope.scope
        ? { id: scope.scope.selfId, name: scope.scope.selfName, role: scope.scope.selfRole }
        : null,
    },
    roster: (roster as any[]).map((r) => ({
      // Public team slice: identity + lane only (no emails/phones — those stay
      // behind the root-only roster endpoint, telecalling-parity). Enough for
      // the Who-picker, lane labels, and the team board.
      id: r.id, name: r.name, role: r.role, order: r.order,
    })),
    senior: laneEnforced && laneRole !== 'senior' ? [] : split('senior'),
    junior: laneEnforced && laneRole !== 'junior' ? [] : split('junior'),
    items,
    overdueList,
    history,
    threads,
    freqStats,
    unscheduled,
    // Payment dues ride the same payload (no lane scoping — any viewer of the
    // dashboard sees every due; the tab enforces nothing beyond dashboard
    // access, and writes are separately gated per route). `payments` = every
    // unresolved cycle; `paymentHistory` = every paid cycle, newest first.
    payments: paymentDues,
    paymentHistory,
    paymentSummary: summarizePayments(paymentDues, paymentHistory),
    team: { ...team, incompleteToday: (team as any).overdueToday },
  };
}

export async function getAccountsDashboardData(query: Record<string, any> = {}) {
  const date = String(query.date || '').slice(0, 10) || istDateStr();
  // Scope is part of the cache key: a junior must never be served a payload
  // computed for root (or vice versa).
  const scope = (query.scope ?? null) as { scope: LaneScope | null; isAdmin: boolean } | null;
  const scopeKey = !scope || scope.isAdmin ? 'all' : scope.scope ? `self:${scope.scope.selfId}` : 'unassigned';
  return cached(`${DATA_CACHE_PREFIX}${date}:${scopeKey}`, DATA_TTL_MS, () => computeDashboard(date, scope));
}

export async function getAccountsExport(daysRaw: unknown, origin: string, fromRaw?: unknown, toRaw?: unknown) {
  const today = istDateStr();
  // Explicit date range wins; otherwise the legacy past-N-days window.
  // Span is clamped to 93 days and `to` never runs past today.
  let from: string;
  let to: string;
  if (fromRaw != null || toRaw != null) {
    to = ISO_DAY.test(String(toRaw || '')) ? String(toRaw).slice(0, 10) : today;
    from = ISO_DAY.test(String(fromRaw || '')) ? String(fromRaw).slice(0, 10) : addDays(to, -29);
    if (to > today) to = today;
    if (from > to) throw new Error('from must be on or before to');
    if (diffDays(from, to) > 92) from = addDays(to, -92);
  } else {
    const days = Math.min(93, Math.max(1, Math.floor(Number(daysRaw) || 30)));
    to = today;
    from = addDays(today, -(days - 1));
  }
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) dates.push(d);
  await ensureSeedTemplates();
    const [templates, logs] = await Promise.all([
    prisma.accountsTaskTemplate.findMany({ orderBy: { order: 'asc' } }),
    prisma.accountsTaskLog.findMany({
      where: { dueDate: { gte: from, lte: to } },
      include: { template: true, accountant: true },
      orderBy: { dueDate: 'desc' },
      take: 5000,
    }).catch(() => []),
  ]);
  const logIds = (logs as any[]).map((l) => String(l.id));
  const files = logIds.length
    ? await (prisma as any).accountsTaskAttachment.findMany({
      where: { logId: { in: logIds } },
      orderBy: { createdAt: 'asc' },
    }).catch(() => [])
    : [];
  const filesByLog = new Map<string, any[]>();
  for (const f of files as any[]) {
    const k = String(f.logId);
    if (!filesByLog.has(k)) filesByLog.set(k, []);
    filesByLog.get(k)!.push(f);
  }
  const base = String(origin || '').replace(/\/$/, '');
  const rows: Record<string, unknown>[] = [];
  let completed = 0;
  // Range grace as of today: rows inside a still-open window read pending,
  // not overdue — consistent with the dashboard.
  const graceToday = new Map<string, string>();
  for (const t of templates as any[]) {
    if (!t.active) continue;
    const g = windowGraceStart(t, today);
    if (g) graceToday.set(String(t.id), g);
  }
  for (const date of dates) {
    const due = (templates as any[]).filter(
      (t) => t.active && !UNSCHEDULED_RULES.has(String(parseRule(t)?.type ?? t.ruleType ?? '')) && isDueOn(t, date),
    );
    const dayLogs = (logs as any[]).filter((l) => String(l.dueDate) === date);
    const bySlot = new Map(dayLogs.map((l) => [slotKey(l.templateId, l.slot), l]));
    for (const t of due) {
      // Shared templates export one row per lane (each lane has its own log).
      const slots = t.isShared ? [...LANE_SLOTS] : [SLOT_MAIN];
      for (const slot of slots) {
      const log: any = bySlot.get(slotKey(t.id, slot));
      const status = log?.status ?? 'not-logged';
      const open = status === 'pending' || status === 'inprogress' || status === 'overdue' || status === 'not_done' || status === 'not-logged';
      // What matters: completed vs not completed. Only `done` counts as
      // completed — everything else (pending, not-logged, legacy rows) is
      // not completed.
      const result = status === 'done' ? 'Completed' : 'Not Completed';
      if (status === 'done') completed += 1;
      const graceStart = graceToday.get(String(t.id));
      rows.push({
        date,
        task: t.title,
        frequency: t.frequency,
        lane: t.isShared ? slot : t.ownerRole,
        shared: !!t.isShared,
        due: t.rawText ?? null,
        status,
        result,
        // Kept for compat: same day-1 rule as the dashboard (past open reads true),
        // minus range grace — inside a still-open window nothing reads overdue.
        overdue: status === 'overdue' || (open && date < today && !(graceStart && date >= graceStart)),
        doneBy: log?.doneBy ?? null,
        accountant: log?.accountant?.name ?? null,
        remark: log?.remark ?? null,
        timeSpentMin: log?.timeSpentMin ?? null,
        timeSpent: fmtMins(log?.timeSpentMin),
        attachments: ((log ? filesByLog.get(String(log.id)) ?? [] : []) as any[]).map((f) => ({
          name: String(f.fileName || ''),
          url: `${base}/api/accounts/files/${String(f.id || '')}`,
        })),
        updatedAt: log?.updatedAt instanceof Date ? log.updatedAt.toISOString() : (log?.updatedAt ? String(log.updatedAt) : null),
      });
      }
    }
  }
  const total = rows.length;
  const notCompleted = total - completed;
  return {
    from, to, days: dates.length, total, rows,
    completed, notCompleted,
    completionPct: total > 0 ? Math.round((completed / total) * 100) : 100,
  };
}

export async function resolveSelfAccountant(
  asId: unknown,
  me: { user?: { email?: string | null; name?: string | null } } | null,
): Promise<LaneScope | null> {
  const roster = (await prisma.accountant.findMany({ where: { deleted: false } })) as any[];
  // Declared identity first (the "Acting as" picker — authoritative for
  // shared logins). Must be a live roster row.
  if (asId) {
    const hit = roster.find((r) => String(r.id) === String(asId));
    if (hit) return { selfId: String(hit.id), selfRole: String(hit.role), selfName: String(hit.name) };
  }
  if (!me) return null;
  const meEmail = normId(me.user?.email);
  if (meEmail) {
    const byEmail = roster.filter((r) => r.email && normId(r.email) === meEmail);
    if (byEmail.length === 1) {
      const h = byEmail[0];
      return { selfId: String(h.id), selfRole: String(h.role), selfName: String(h.name) };
    }
  }
  const meName = normId(me.user?.name);
  if (meName.length >= 3) {
    const hits = roster.filter((r) => {
      const rn = normId(r.name);
      return rn && (rn === meName || rn.startsWith(meName) || meName.startsWith(rn));
    });
    if (hits.length === 1) {
      const h = hits[0];
      return { selfId: String(h.id), selfRole: String(h.role), selfName: String(h.name) };
    }
  }
  return null;
}

// ── Roster (root writes) ──────────────────────────────────────────────────────
export async function listAccountants(includeDeleted = false) {
  return prisma.accountant.findMany({
    where: includeDeleted ? {} : { deleted: false },
    orderBy: { order: 'asc' },
  });
}

export async function createAccountant(input: Record<string, any>) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('name required');
  const role = ['senior', 'junior'].includes(String(input.role)) ? String(input.role) : 'junior';
  const row = await prisma.accountant.create({
    data: {
      name,
      email: input.email ? String(input.email) : null,
      phone: input.phone ? String(input.phone) : null,
      role,
      order: Number(input.order ?? 0),
      deleted: false,
    },
  });
  await invalidateAccountsCache();
  await mirrorRosterRow('accountant', row);
  return row;
}

export async function updateAccountant(id: string, input: Record<string, any>) {
  const data: Record<string, any> = {};
  if (input.name !== undefined) data.name = String(input.name).trim();
  if (input.email !== undefined) data.email = input.email ? String(input.email) : null;
  if (input.phone !== undefined) data.phone = input.phone ? String(input.phone) : null;
  if (input.role !== undefined) {
    if (!['senior', 'junior'].includes(String(input.role))) throw new Error('role must be senior|junior');
    data.role = String(input.role);
  }
  if (input.order !== undefined) data.order = Number(input.order);
  if (input.deleted !== undefined) data.deleted = !!input.deleted;
  const row = await prisma.accountant.update({ where: { id }, data });
  await invalidateAccountsCache();
  await mirrorRosterRow('accountant', row);
  return row;
}

// ── Templates (root writes) ───────────────────────────────────────────────────
export async function listTemplates(includeInactive = false) {
  return prisma.accountsTaskTemplate.findMany({
    where: includeInactive ? {} : { active: true },
    orderBy: { order: 'asc' },
  });
}

export async function createTemplate(input: Record<string, any>) {
  const row = await (prisma as any).accountsTaskTemplate.create({ data: { active: true, ...cleanTemplateInput(input) } as any });
  await invalidateAccountsCache();
  await syncDueReceiptMirror().catch(() => null); // write-path mirror (never on reads)
  return row;
}

export async function updateTemplate(id: string, input: Record<string, any>) {
  const row = await prisma.accountsTaskTemplate.update({ where: { id }, data: cleanTemplateInput(input, true) });
  await invalidateAccountsCache();
  await syncDueReceiptMirror().catch(() => null); // write-path mirror (never on reads)
  return row;
}

// ── Logging (taskbar write: status + remark + optional proof files) ─────────
// Status bar: pending → done. EVERY status change must carry a
// recorded reason: an empty remark on a transition is rejected (400) unless
// the log already holds one (which is then preserved, never wiped).
// `inprogress` / `overdue` / `skipped` are accepted for legacy compat only —
export async function logTask(
  logId: string,
  input: Record<string, any>,
  actor: string | null,
  // Server-resolved identity (roster id + name from the session / declared
  // `as`). Authoritative: the UI no longer sends who — Done is credited to
  // whoever is signed in, never to a client-supplied name.
  identity: { selfId: string; selfName: string } | null = null,
) {
  const status = String(input.status || '');
  // the UI sends pending/done/not_done (`not_done` = explicitly conceded with
  // a reason + owner; counts as not completed everywhere). `inprogress` /
  // `overdue` / `skipped` are accepted for legacy compat only — `overdue` was
  // once system-set and is now never written (past rows surface as incomplete
  // without a status rewrite).
  if (!['pending', 'inprogress', 'done', 'skipped', 'not_done'].includes(status)) {
    throw new Error('status must be pending|done|not_done');
  }
  const current: any = await prisma.accountsTaskLog.findUnique({ where: { id: logId } });
  if (!current) throw new Error('task log not found');
  let remark: string | null = input.remark !== undefined
    ? (input.remark ? String(input.remark).slice(0, 2000) : null)
    : (current.remark ?? null);
  // ── Payment proof (paidAmount + paidRef ride the same log row) ────────────
  // Marking a due paid carries its own paper trail, so a bare amount+ref is a
  // complete record: when no remark is given, the reference becomes the audit
  // line instead of rejecting the save.
  let paidAmount: number | null | undefined;
  if (input.paidAmount !== undefined) {
    if (input.paidAmount === null || input.paidAmount === '') paidAmount = null;
    else {
      const n = Number(input.paidAmount);
      if (!Number.isFinite(n) || n < 0) throw new Error('paidAmount must be a number ≥ 0');
      paidAmount = Math.round(n * 100) / 100;
    }
  }
  const paidRef = input.paidRef !== undefined
    ? (input.paidRef ? String(input.paidRef).slice(0, 200) : null)
    : undefined;
  if (status !== String(current.status) && !remark?.trim()) {
    if (paidRef?.trim()) remark = `Paid · ${paidRef.trim()}`;
    else if (String(current.remark || '').trim()) remark = current.remark; // preserve recorded reason
    else throw new Error('A remark (reason) is required to change status');
  }
  const data: Record<string, any> = { status, remark, updatedBy: actor };
  // ── Late-work resolution (thread view, migration 0166) ──────────────────
  // A day the engine recorded as missed can be explained: the note + author +
  // timestamp are the audit trail. The day's STATUS is deliberately untouched
  // (founder rule 2026-11-25) — resolving says "this is why I was late", not
  // "this was done"; marking it done is a separate, explicit action.
  if (input.lateNote !== undefined) {
    const note = input.lateNote ? String(input.lateNote).slice(0, 2000).trim() : '';
    if (note) {
      data.lateNote = note;
      data.lateNoteBy = actor ? String(actor).slice(0, 200) : null;
      data.lateNoteAt = new Date();
    } else {
      data.lateNote = null;
      data.lateNoteBy = null;
      data.lateNoteAt = null;
    }
  }
  if (paidAmount !== undefined) data.paidAmount = paidAmount;
  if (paidRef !== undefined) data.paidRef = paidRef;
  const selfId = identity?.selfId ? String(identity.selfId) : null;
  if (selfId) {
    // Inferred identity wins. Marking done credits the signed-in (or
    // declared) person; other transitions leave the recorded owner alone.
    if (status === 'done') {
      data.accountantId = selfId;
      if (identity?.selfName) data.doneBy = String(identity.selfName).slice(0, 200);
    }
  } else {
    // No resolvable identity (root/admin not on the roster, or unresolved
    // shared login): honor explicit client values, then fall back to actor.
    if (input.doneBy !== undefined) data.doneBy = input.doneBy ? String(input.doneBy).slice(0, 200) : null;
    if (input.accountantId !== undefined) data.accountantId = input.accountantId ? String(input.accountantId) : null;
  }
  // Time taken (hours+minutes in the UI, integer minutes here). Optional and
  // editable on any status — correcting logged time never needs a transition.
  if (input.timeSpentMin !== undefined) {
    const mins = input.timeSpentMin === null || input.timeSpentMin === ''
      ? null
      : Math.max(0, Math.min(6000, Math.floor(Number(input.timeSpentMin))));
    if (mins === null) data.timeSpentMin = null;
    else if (Number.isFinite(mins)) data.timeSpentMin = mins;
    else throw new Error('timeSpentMin must be minutes (0-6000) or null');
  }
  // Marking done without naming anyone credits the signed-in user.
  if (status === 'done' && !data.doneBy && actor) data.doneBy = String(actor).slice(0, 200);
  if (data.accountantId) {
    // Never credit a removed (or unknown) roster entry: the id link is
    // dropped so ghosts can't collect points or appear as owners — but their
    // name is kept in doneBy as the history trail. Fail-open on read errors.
    try {
      const acc: any = await prisma.accountant.findUnique({ where: { id: String(data.accountantId) } });
      if (!acc || acc.deleted) {
        if (status === 'done' && !data.doneBy && acc?.name) data.doneBy = String(acc.name).slice(0, 200);
        data.accountantId = null;
      } else if (status === 'done' && !data.doneBy && acc.name) {
        data.doneBy = String(acc.name).slice(0, 200);
      }
    } catch { /* keep the id on read failure */ }
  }
  const row = await prisma.accountsTaskLog.update({ where: { id: logId }, data });
  await invalidateAccountsCache();
  await syncDueReceiptMirror().catch(() => null); // payDue funnel incl. — sig-gated no-op otherwise
  await logAccounts({
    entityType: 'task', entityId: String(logId), refLabel: String((row as any).templateId ?? ''),
    eventType: 'accounts.task_logged', actorName: actor ?? undefined, source: 'UI',
    from: String((current as any).status ?? ''), to: String(status),
    note: remark ? String(remark).slice(0, 500) : undefined,
    changes: { day: (row as any).dueDate ?? '', paidAmount: paidAmount ?? null },
  }).catch(() => {});
  return row;
}

export async function getPaymentTemplates(): Promise<any[]> {
  const templates = (await prisma.accountsTaskTemplate.findMany({
    where: { active: true },
    orderBy: { order: 'asc' },
  })) as any[];
  return templates.filter((t) => String((t as any).kind || 'task') === 'payment');
}

export async function paymentAttachmentsByLog(logIds: string[]): Promise<Map<string, PaymentAttachment[]>> {
  const out = new Map<string, PaymentAttachment[]>();
  if (!logIds.length) return out;
  const files = await (prisma as any).accountsTaskAttachment.findMany({
    where: { logId: { in: logIds } },
    orderBy: { createdAt: 'asc' },
  }).catch(() => []);
  for (const f of files as any[]) {
    const k = String((f as any).logId);
    if (!out.has(k)) out.set(k, []);
    out.get(k)!.push(toPaymentAttachment(f));
  }
  return out;
}

/** EVERY unresolved cycle: all overdue (any age) + due next 60d + one projected
 *  cycle per bill when no instance covers it. Never drops a bill. */
export async function getPaymentDues(dateStr: string): Promise<PaymentDueRow[]> {
  const templates = await getPaymentTemplates();
  if (!templates.length) return [];
  const ids = templates.map((t) => String((t as any).id));
  const horizon = addDays(dateStr, 60);
  // No lower bound — a bill unpaid for months stays overdue until paid.
  const logs = await (prisma as any).accountsTaskLog
    .findMany({
      where: { templateId: { in: ids }, dueDate: { lte: horizon } },
      orderBy: { dueDate: 'asc' },
      take: 2000,
    })
    .catch(() => []);
  const byTemplate = new Map<string, any[]>();
  for (const l of logs as any[]) {
    const k = String((l as any).templateId);
    if (!byTemplate.has(k)) byTemplate.set(k, []);
    byTemplate.get(k)!.push(l);
  }
  const logIds = (logs as any[]).map((l) => String((l as any).id)).filter(Boolean);
  const filesByLog = await paymentAttachmentsByLog(logIds);
  const rows: PaymentDueRow[] = [];
  for (const t of templates) {
    const id = String((t as any).id);
    const tlogs = [...(byTemplate.get(id) ?? [])].sort((a, b) =>
      String(a.dueDate).localeCompare(String(b.dueDate)),
    );
    const open = tlogs.filter((l) => String(l.status) !== 'done');
    for (const l of open) {
      const dd = String(l.dueDate).slice(0, 10);
      rows.push(toPaymentRow(t, l, dd, dateStr, filesByLog.get(String(l.id)) ?? []));
    }
    // Next upcoming cycle (no instance yet — projected, paid on demand).
    // Covered = EVERY instance date (open + done): a paid date must never
    // re-project, or paying today's cycle recreates today's row forever.
    const covered = new Set([...tlogs].map((l) => String(l.dueDate).slice(0, 10)));
    for (let i = 0; i <= 60; i++) {
      const d = addDays(dateStr, i);
      if (covered.has(d)) continue;
      if (isDueOn(t, d)) {
        rows.push(toPaymentRow(t, null, d, dateStr, []));
        break;
      }
    }
  }
  // Phase 5a dual-write lives on the WRITE path now (syncDueReceiptMirror,
  // called from createTemplate / updateTemplate / logTask / runDailyRollover).
  // Reads never mirror — the old read-path block (~180 sequential D1 writes,
  // 60s+ under latency) is what took cold computes past the 30s timeout.
  // NOTE: getPaymentDues must stay a pure read — calling syncDueReceiptMirror
  // here would recurse (mirror calls getPaymentDues) and hang the worker.
  return rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
}

/**
 * Phase 5a dual-write, write-path edition (perf fix 2026-11-20): projecting
 * dues into core_receipt used to run awaited on the dashboard READ path —
 * ~180 sequential D1 statements (~1 DELETE + 1 INSERT per template), 60s+
 * under D1 latency, past the 30s frontend timeout. Reads never mirror now;
 * this runs (signature-gated, non-throwing) on dues-changing writes
 * (createTemplate / updateTemplate / logTask incl. the payDue funnel) plus
 * the daily rollover. Same convergence contract: identical dues do zero
 * writes; the sig key is the self-heal cursor.
 * (NOTE: modules/core/finance.ts stays untouched — locked, human-only.)
 */
export async function syncDueReceiptMirror(dateStr: string = istDateStr()): Promise<void> {
  try {
    const rows = await getPaymentDues(dateStr);
    const { upsertDueReceipts, shadowCompareFinance } = await import('../../../modules/core/finance');
    const built = rows.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title));
    const sig = built
      .map((r) => `${r.templateId}|${r.dueDate}|${Number(r.amount ?? 0) || 0}|${r.statementDate ?? ''}`)
      .join(';');
    const prevSig = await cacheGet<string>(DUES_SIG_KEY, DUE_SYNC_TTL_MS).catch(() => null);
    if (prevSig === sig) return;
    await upsertDueReceipts(built.map((r) => ({
      templateId: String(r.templateId ?? ''), biller: String(r.biller ?? ''),
      category: String(r.category ?? ''), amount: Number(r.amount ?? 0) || 0,
      dueDate: String(r.dueDate ?? '').slice(0, 10),
      statementDate: r.statementDate ? String(r.statementDate).slice(0, 10) : null,
      identifier: String(r.identifier ?? ''),
    })));
    // Phase 5a finance shadow (accounts-read-only, log-only) rides the same
    // gate: a changed due set is exactly when a divergence can appear, and
    // the TTL keeps receivables/promise coverage without a per-read scan.
    await shadowCompareFinance(built.map((r) => ({
      templateId: String(r.templateId ?? ''), dueDate: String(r.dueDate ?? '').slice(0, 10),
      amount: Number(r.amount ?? 0) || 0,
    })));
    await cacheSet(DUES_SIG_KEY, sig, DUE_SYNC_TTL_MS).catch(() => null);
  } catch { /* never block callers */ }
}

/** Complete paid history: every done cycle, newest first (cap 500). */
export async function getPaymentHistory(dateStr: string, limit = 500): Promise<PaymentDueRow[]> {
  const templates = await getPaymentTemplates();
  if (!templates.length) return [];
  const ids = templates.map((t) => String((t as any).id));
  const byId = new Map(templates.map((t) => [String((t as any).id), t]));
  const logs = await (prisma as any).accountsTaskLog
    .findMany({
      where: { templateId: { in: ids }, status: 'done' },
      orderBy: { dueDate: 'desc' },
      take: Math.min(1000, Math.max(50, limit)),
    })
    .catch(() => []);
  const filesByLog = await paymentAttachmentsByLog(
    (logs as any[]).map((l: any) => String(l.id)).filter(Boolean),
  );
  void dateStr;
  return (logs as any[])
    .map((l: any) => {
      const t = byId.get(String(l.templateId));
      if (!t) return null;
      return toPaymentRow(t, l, String(l.dueDate).slice(0, 10), String(l.dueDate).slice(0, 10), filesByLog.get(String(l.id)) ?? []);
    })
    .filter((r): r is PaymentDueRow => !!r)
    .sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.title.localeCompare(b.title));
}

/** Get-or-create the log instance for a payment cycle (pays projected dues). */
export async function ensurePaymentInstance(templateId: string, dueDate: string): Promise<any> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw new Error('dueDate must be YYYY-MM-DD');
  const t: any = await prisma.accountsTaskTemplate.findUnique({ where: { id: templateId } });
  if (!t || (t as any).active === false) throw new Error('payment due not found');
  if (String((t as any).kind || 'task') !== 'payment') throw new Error('not a payment due');
  const existing = (await prisma.accountsTaskLog.findMany({ where: { templateId, dueDate } })) as any[];
  const hit = existing.find((r) => String(r.slot ?? SLOT_MAIN) === SLOT_MAIN);
  if (hit) return hit;
  try {
    return await prisma.accountsTaskLog.create({
      data: { templateId, dueDate, slot: SLOT_MAIN, status: 'pending' },
    });
  } catch {
    // Unique race — re-read.
    const retry = (await prisma.accountsTaskLog.findMany({ where: { templateId, dueDate } })) as any[];
    const r2 = retry.find((r) => String(r.slot ?? SLOT_MAIN) === SLOT_MAIN);
    if (!r2) throw new Error('could not create payment instance');
    return r2;
  }
}

/** Mark a payment cycle paid (amount + reference). Works on projected dues —
 *  the instance is created on demand, then logged through the same path as
 *  every other status change (identity credit, audit remark, cache bust). */
export async function payDue(
  templateId: string,
  dueDate: string,
  input: Record<string, any>,
  actor: string | null,
  identity: { selfId: string; selfName: string } | null = null,
) {
  if (input.paidAmount === undefined || input.paidAmount === null || input.paidAmount === '') {
    throw new Error('paidAmount is required to mark paid');
  }
  if (input.paidRef === undefined || input.paidRef === null || String(input.paidRef).trim() === '') {
    throw new Error('paidRef (UTR / transaction reference) is required to mark paid');
  }
  const inst: any = await ensurePaymentInstance(templateId, dueDate);
  if (String(inst.status) === 'done') {
    // Idempotent re-pay: already paid — refresh amount/ref instead of erroring,
    // so a double-click or retry can never create a duplicate cycle.
    const r = await logTask(
      String(inst.id),
      { status: 'done', paidAmount: input.paidAmount, paidRef: input.paidRef, remark: input.remark },
      actor,
      identity,
    );
    // Phase 5a dual-write: keep the core due row paid too.
    try {
      const { markReceiptPaid } = await import('../../../modules/core/finance');
      await markReceiptPaid(String(templateId), String(dueDate));
    } catch { /* non-fatal */ }
    return r;
  }
  const done = await logTask(
    String(inst.id),
    { status: 'done', paidAmount: input.paidAmount, paidRef: input.paidRef, remark: input.remark },
    actor,
    identity,
  );
  // Phase 5a dual-write: keep the core due row paid too.
  try {
    const { markReceiptPaid } = await import('../../../modules/core/finance');
    await markReceiptPaid(String(templateId), String(dueDate));
  } catch { /* non-fatal */ }
  return done;
}

export async function createAttachmentRecord(input: {
  logId: string; fileName: string; mime: string; size: number; kvKey: string; uploadedBy: string | null;
}) {
  const log: any = await prisma.accountsTaskLog.findUnique({ where: { id: input.logId } });
  if (!log) throw new Error('task log not found');
  const row = await (prisma as any).accountsTaskAttachment.create({
    data: {
      logId: input.logId,
      fileName: input.fileName.slice(0, 200),
      mime: input.mime,
      size: Math.max(0, Math.floor(input.size)),
      kvKey: input.kvKey,
      uploadedBy: String(input.uploadedBy || '').slice(0, 200),
      createdAt: new Date(),
    },
  });
  await invalidateAccountsCache();
  return row;
}

export async function getAttachment(id: string) {
  return (prisma as any).accountsTaskAttachment.findUnique({ where: { id } });
}

export async function deleteAttachmentRecord(id: string) {
  const row: any = await (prisma as any).accountsTaskAttachment.findUnique({ where: { id } });
  if (!row) throw new Error('Attachment not found');
  await (prisma as any).accountsTaskAttachment.delete({ where: { id } });
  await invalidateAccountsCache();
  return row;
}

export async function computeTeam(
  todayStr: string,
  carried?: Map<string, string[]>,
  pre?: { roster: any[]; todayLogs: any[] },
) {
  const weekStart = mondayOf(todayStr);
  const monthStart = `${todayStr.slice(0, 7)}-01`;
  // Reuse the dashboard's already-fetched roster + today logs when provided —
  // only the month-to-date done ledger needs its own query (no includes: just
  // raw attribution fields, one round trip).
  const roster = (pre?.roster ?? await prisma.accountant.findMany({
    where: { deleted: false }, orderBy: { order: 'asc' },
  })) as any[];
  const [doneLogs, todayLogs] = await Promise.all([
    (prisma as any).accountsTaskLog.findMany({
      where: { status: 'done', dueDate: { gte: monthStart } },
      select: { accountantId: true, doneBy: true, dueDate: true },
    }).catch(() => []),
    pre?.todayLogs ?? prisma.accountsTaskLog.findMany({
      where: { dueDate: todayStr },
      include: { template: true },
    }).catch(() => []),
  ]);
  // Attribute each done log to a roster member: explicit accountantId first,
  // then fuzzy doneBy-name match (covers logs made before roster mapping).
  const credit = new Map<string, { today: number; week: number; month: number }>();
  for (const r of roster) credit.set(String(r.id), { today: 0, week: 0, month: 0 });
  const matchByName = (name: unknown): string | null => {
    const n = normName(name);
    if (!n || n.length < 3) return null;
    const hits = roster.filter((r) => {
      const rn = normName(r.name);
      const em = normName(r.email);
      return (rn && (rn === n || rn.startsWith(n) || n.startsWith(rn))) ||
        (em && (em === n || em.split('@')[0] === n));
    });
    return hits.length === 1 ? String(hits[0].id) : null;
  };
  for (const l of doneLogs as any[]) {
    const id = (l.accountantId && credit.has(String(l.accountantId)))
      ? String(l.accountantId)
      : matchByName(l.doneBy);
    if (!id || !credit.has(id)) continue;
    const c = credit.get(id)!;
    c.month += 1;
    if (String(l.dueDate) >= weekStart) c.week += 1;
    if (String(l.dueDate) === todayStr) c.today += 1;
  }
  // Open items in each member's role lane today (shared context, not assignment).
  const openByRole = { senior: 0, junior: 0 };
  let doneToday = 0;
  let openToday = 0;
  let inProgressToday = 0;
  let overdueToday = 0;
  for (const l of todayLogs as any[]) {
    if (l.status === 'done') { doneToday += 1; continue; }
    if (l.status === 'skipped') continue;
    if (l.status === 'overdue') { overdueToday += 1; continue; }
    openToday += 1;
    if (l.status === 'inprogress') inProgressToday += 1;
    // Shared rows count in their own slot's lane only (never double-counted).
    const tpl: any = l.template;
    const slot = String(l.slot ?? SLOT_MAIN);
    if (tpl?.isShared) {
      if (slot === SLOT_SENIOR) openByRole.senior += 1;
      else if (slot === SLOT_JUNIOR) openByRole.junior += 1;
      else { openByRole.senior += 1; openByRole.junior += 1; } // legacy main
      continue;
    }
    const role = String(tpl?.ownerRole || 'either');
    if (role === 'senior' || role === 'either') openByRole.senior += 1;
    if (role === 'junior' || role === 'either') openByRole.junior += 1;
  }
  const completionPct = doneToday + openToday > 0 ? Math.round((doneToday / (doneToday + openToday)) * 100) : 100;
  const members = roster.map((r) => {
    const c = credit.get(String(r.id))!;
    const lane = r.role === 'senior' ? openByRole.senior : openByRole.junior;
    return {
      id: r.id, name: r.name, role: r.role,
      doneToday: c.today, doneWeek: c.week, doneMonth: c.month,
      openLaneToday: lane,
    };
  }).sort((a, b) => b.doneMonth - a.doneMonth || b.doneWeek - a.doneWeek || b.doneToday - a.doneToday);
  let weekDone = 0;
  let monthDone = 0;
  for (const l of doneLogs as any[]) {
    monthDone += 1;
    if (String(l.dueDate) >= weekStart) weekDone += 1;
  }
  return {
    date: todayStr, weekStart, monthStart,
    doneToday, openToday, inProgressToday,
    // Carryover keys are per (template :: slot) — count distinct templates so
    // one shared task missed in both lanes still counts once here.
    overdueToday: overdueToday + (carried ? new Set([...carried.keys()].map((k) => String(k).split('::')[0])).size : 0),
    completionPct, weekDone, monthDone,
    members,
  };
}
