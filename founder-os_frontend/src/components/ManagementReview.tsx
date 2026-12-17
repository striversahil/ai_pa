"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveDashboard, useLiveEvent } from "@/hooks/useLiveData";
import { useAuth } from "@/auth/AuthContext";
import { useDeskInbox } from "@/enquiry-threads/useThreads";
import { Table, thClass, tdClass } from "@/components/ui/Table";
import type { Enquiry } from "@/types";
import { enquiryLabel, historyDateChip } from "@/types";
import { itemNeedsDecision, isOpenSpecFlag, isManagementPendingEnquiry, isManagementHistoryEnquiry, isZohoClosedStatus, ratesCoverage, hasOpenQuery, hasResolvedQuery } from "@/enquiry/queue";
import { matchesEnquiryQuery } from "@/enquiry/search";
import { revisionUndecidedItems } from "@/enquiry/revise";
import { toEnquiry } from "@/enquiry/normalize";
import { enquirySalesSignal } from "@/enquiry/sales-signal";
import { preserveItemMedia } from "@/enquiry/merge";
import { isManagementPending } from "./management-review/helpers";
import { PageJumper } from "./management-review/PageJumper";
import ReviewDrawer from "./management-review/ReviewDrawer";
import { ItemDeskSummary } from "./management-review/ItemDeskTabs";
import { itemBuckets, type ItemBucket } from "@/enquiry/item-desk";
import { enquiryStage, STAGE_LABEL, type ReviewStage } from "@/enquiry/stage";
import StageBoard from "./management-review/StageBoard";
import { useQueriedEnquiries } from "./management-review/useQueriedEnquiries";

/** Union of the open sets by id, most-recent activity first. The server
 *  partitions (unprocessed/active/spec-held/rates-awaited) OVERLAP by design —
 *  they are lenses on who owes the next move — so the stage boards merge
 *  them rather than pick one, and an enquiry still appears exactly once. */
function mergeOpen(...sets: Enquiry[][]): Enquiry[] {
  const seen = new Map<string, Enquiry>();
  for (const set of sets) for (const e of set) if (!seen.has(e.id)) seen.set(e.id, e);
  const stamp = (e: Enquiry) => String(e.updatedAt ?? e.createdAt ?? "");
  return [...seen.values()].sort((x, y) => stamp(y).localeCompare(stamp(x)));
}

// Pieces split into ./management-review/ (importable on their own); re-exported for compat.
export { isManagementPending } from "./management-review/helpers";

// Management Review dashboard (mounted as the `enquiry-management`
// automation). TABULAR, split into two review STAGES (founder ask
// 2026-12-16) instead of a flat button bar:
//   Lead Stage Review  — still acquiring prices
//   Quote Stage Review — every line priced, so the work is the document
// plus History (fully decided). One row per enquiry, click-to-open review
// modal carrying the complete information (client, requirements, all items
// clubbed with their rates, markup + finalize).
export default function ManagementReview() {
  const { me, canView } = useAuth();
  // Access = whoever the admin panel grants the Management Review scope to
  // (same pattern as every dashboard — mirrors backend canManageRates).
  const allowed = !!me && canView("enquiry-management");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setSelectedId(null), []);
  // History is the only thing left in a tab bar: the two live stages are
  // always on screen, stacked, so a row never hides behind a tab.
  const [historyOpen, setHistoryOpen] = useState(false);
  // Which stage tab is shown. Quote first: a desk reviewing quotations is
  // usually there to finish one, and Quote holds the send/amend work.
  const [reviewStage, setReviewStage] = useState<ReviewStage>("quote");
  // Queries with Sales and (privately) Procurement — Open = needs you first.
  // (The old loop-based "Estimates Query" tab is retired, founder ask 2026-11-21.)
  const inbox = useDeskInbox("management");

  // ── Data layer: KV-cached server queues (flat D1 cost) ──
  // Active + Unprocessed + item-less arrive COMPLETE from the cached
  // computation (`GET /api/enquiries/queues`); History pages server-side
  // newest-first (page + limit, jumper refetches via hook deps). Every render
  // costs KV reads only (the full scan runs at most once per 60s TTL and is
  // busted on every write).
  const byActivity = (a: Enquiry, b: Enquiry): number =>
    String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? ""));
  type QueuesPayload = { active: Enquiry[]; unprocessed: Enquiry[]; empty: Enquiry[]; historyTotal: number; query: Enquiry[]; queryResolved: Enquiry[] };
  const queues = useLiveDashboard<QueuesPayload>(async () => {
    const res = await fetch("/api/enquiries/queues", { cache: "no-store" });
    if (!res.ok) throw new Error(`Load failed (HTTP ${res.status})`);
    const d = await res.json();
    return {
      active: Array.isArray(d.active) ? (d.active as any[]).map(toEnquiry) : [],
      unprocessed: Array.isArray(d.unprocessed) ? (d.unprocessed as any[]).map(toEnquiry) : [],
      empty: Array.isArray(d.empty) ? (d.empty as any[]).map(toEnquiry) : [],
      historyTotal: Number(d.historyTotal ?? 0),
      query: Array.isArray(d.query) ? (d.query as any[]).map(toEnquiry) : [],
      queryResolved: Array.isArray(d.queryResolved) ? (d.queryResolved as any[]).map(toEnquiry) : [],
    };
  }, { events: ["enquiries"], pollMs: 60000 });
  const queuesLoaded = queues.data != null;

  // Complete server history — one fetch off the same cached computation
  // (no D1 within TTL), revalidated on the same live events as the queues.
  // History pages server-side newest-first (page + limit); the jumper below
  // refetches via deps. Pending/active tabs stay complete (work queues).
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(50);
  // History sorting + date window (2026-12-16): applied SERVER-side over the
  // complete decided set, so the filter spans every row, not just this page.
  const [historySort, setHistorySort] = useState("updated_desc");
  const [histFrom, setHistFrom] = useState("");
  const [histTo, setHistTo] = useState("");
  type HistPayload = { rows: Enquiry[]; total: number; totalPages: number };
  const hist = useLiveDashboard<HistPayload>(async () => {
    const params = new URLSearchParams({ queue: "history", page: String(historyPage), limit: String(historyPageSize), sort: historySort });
    if (histFrom) params.set("from", histFrom);
    if (histTo) params.set("to", histTo);
    const res = await fetch(`/api/enquiries/queues?${params.toString()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`Load failed (HTTP ${res.status})`);
    const d = await res.json();
    return {
      rows: Array.isArray(d.rows) ? (d.rows as any[]).map(toEnquiry) : [],
      total: Number(d.total ?? 0),
      totalPages: Number(d.totalPages ?? 1),
    };
  }, { events: ["enquiries"], pollMs: 60000, deps: [historyPage, historyPageSize, historySort, histFrom, histTo] });

  // Refresh-all handle with a stable identity for effects (the hook result
  // object itself is new every render — never put it in a dep array).
  const refreshAllRef = useRef(() => {});
  refreshAllRef.current = () => { queues.refresh(); hist.refresh(); };

  // Roster for the Lead column (tiny lookup, once per mount).
  const [agents, setAgents] = useState<any[]>([]);
  useEffect(() => {
    fetch("/api/enquiries/agents", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setAgents(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);

  // Server search (≥2 chars, debounced 300ms, min 2, in-flight aborted):
  // the match set spans ALL rows; tabs split it with the same predicates.
  // Clearing restores the queue views. A late response for a stale query is
  // ignored so it can never freeze the match set on screen (empty box, no ×).
  //
  // Local-first: the tabs already hold EVERY row, so a query that matches
  // locally filters instantly with zero backend traffic (`searchLocal`); the
  // database search below fires ONLY on a local miss. The gate and the tab
  // memos share `matchesEnquiryQuery` (+ roster agent name), so a gate "hit"
  // always renders and a "miss" always falls through.
  const [searchQuery, setSearchQuery] = useState("");
  const [searchActive, setSearchActive] = useState(false);
  const [searchLocal, setSearchLocal] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchHasMore, setSearchHasMore] = useState(false);
  const [searchRows, setSearchRows] = useState<Enquiry[]>([]);
  const searchActiveRef = useRef(false);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchQueryRef = useRef("");
  const clearSearch = useCallback(() => { setSearchQuery(""); }, []);
  useEffect(() => {
    const q = searchQuery.trim();
    searchQueryRef.current = searchQuery;
    if (q.length < 2) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearching(false);
      setSearchLocal(false);
      if (searchActiveRef.current) {
        searchActiveRef.current = false;
        setSearchActive(false);
        setSearching(false);
        setSearchHasMore(false);
        setSearchRows([]);
        refreshAllRef.current();
      }
      return;
    }
    // Local-first gate (synchronous — paints on the same keystroke): every
    // loaded row across all three queues plus the item-less set. A hit stays
    // fully local; only a miss pays for the database round-trip below.
    const agentOf = (id: any) => (agents ?? []).find((a: any) => String(a.id) === String(id))?.name ?? "";
    const localHit = (e: any) => matchesEnquiryQuery(e, q, [agentOf((e as any).assignedAgentId)]);
    const pool = [...(queues.data?.active ?? []), ...(queues.data?.unprocessed ?? []), ...(queues.data?.query ?? []), ...(queues.data?.queryResolved ?? []), ...(hist.data?.rows ?? []), ...(queues.data?.empty ?? [])];
    if (pool.some(localHit)) {
      searchAbortRef.current?.abort();
      searchAbortRef.current = null;
      setSearching(false);
      setSearchHasMore(false);
      if (searchActiveRef.current) {
        // Coming back from a server match set: drop it — the queues underneath
        // are already complete, so the local filter has everything to show.
        searchActiveRef.current = false;
        setSearchActive(false);
        setSearchRows([]);
      }
      setSearchLocal(true);
      return;
    }
    setSearchLocal(false);
    setSearching(true);
    const t = setTimeout(async () => {
      searchAbortRef.current?.abort();
      const ac = new AbortController();
      searchAbortRef.current = ac;
      try {
        const res = await fetch(`/api/enquiries?q=${encodeURIComponent(q.slice(0, 40))}&limit=50`, { signal: ac.signal });
        if (!res.ok) throw new Error("search failed");
        const data = await res.json();
        if (searchAbortRef.current !== ac) return; // superseded
        if (searchQueryRef.current.trim() !== q) return; // box moved on
        setSearchRows(((data.enquiries ?? []) as any[]).map(toEnquiry));
        setSearchHasMore(data.hasMore === true);
        searchActiveRef.current = true;
        setSearchActive(true);
        setSearchLocal(false);
      } catch (e: any) {
        if (e?.name !== "AbortError") console.error("Search failed:", e);
      } finally {
        if (searchAbortRef.current === ac) { searchAbortRef.current = null; setSearching(false); }
      }
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  // Live intimation: procurement logged fresh vendor rates (act on the item).
  const [toast, setToast] = useState<{ id: string; label: string; title: string } | null>(null);
  const ratesRef = useRef<Record<string, number>>({});
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  // Seed baseline rate counts from the open queues (toast fires only when a
  // LATER live event reports more rates than the baseline).
  const openSeedRows = useMemo(() => [...(queues.data?.active ?? []), ...(queues.data?.unprocessed ?? [])], [queues.data]);
  useEffect(() => {
    if (!queuesLoaded) return;
    for (const e of openSeedRows) {
      if (ratesRef.current[e.id] === undefined) {
        ratesRef.current[e.id] = (e.items ?? []).reduce((n, it) => n + (it.rates ?? []).length, 0);
      }
    }
  }, [queuesLoaded, openSeedRows]);
  useLiveEvent((e: any) => {
    // Scope-safe: live events carry summaries only — this is toast-only, the
    // full payload refetches in useEnquiryData.
    if (!e || e.type !== "enquiries") return;
    const s = e.summary ?? e.enquiry;
    if (!s) return;
    const id = String(s.id ?? e.id ?? e.enquiryId ?? "");
    if (!id) return;
    const raw = e.enquiry ?? {};
    const count = typeof s.ratesCount === "number"
      ? s.ratesCount
      : ((raw.items ?? []) as any[]).reduce((n, it) => n + ((it?.rates ?? []).length), 0);
    if (ratesRef.current[id] !== undefined && count > ratesRef.current[id]) {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({
        id,
        label: enquiryLabel({ dailyNo: s.dailyNo ?? null, createdAt: s.createdAt ?? "", source: s.source ?? "TL" }),
        title: String(s.title || "Untitled enquiry"),
      });
      toastTimer.current = setTimeout(() => setToast(null), 10000);
    }
    ratesRef.current[id] = count;
  });

  // Queue tabs (server-partitioned, same predicates as the backend compute):
  // Active/Unprocessed are the COMPLETE cached sets; History is the current
  // server page. While searching, the match set is split the same way.
  const queueActive = useMemo(() => [...(queues.data?.active ?? [])].sort(byActivity), [queues.data]);
  const queueUnprocessed = useMemo(() => [...(queues.data?.unprocessed ?? [])].sort(byActivity), [queues.data]);
  const serverHistoryRows = useMemo(() => [...(hist.data?.rows ?? [])].sort(byActivity), [hist.data]);
  // Roster-resolved agent name for search (local-only field — passed as
  // `extraHay` so the gate and every memo stay consistent).
  const agentNameOf = (id: any) => (agents ?? []).find((a: any) => String(a.id) === String(id))?.name ?? "";
  const pending = useMemo(() => {
    // Server match set while it owns the search; otherwise the complete
    // cached queue filtered instantly (local-first — any query length).
    if (searchActive) return searchRows.filter(isManagementPending).sort(byActivity);
    const q = searchQuery.trim();
    if (!q) return queueActive;
    return queueActive.filter((e) => matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)]));
  }, [searchActive, searchRows, queueActive, searchQuery, agents]);
  // Item-level count for the header badge (the table itself stays one row
  // per enquiry — quote detail lives in the modal).
  const pendingItemCount = useMemo(
    () => pending.reduce((n, e) => n + (e.items ?? []).filter(itemNeedsDecision).length, 0),
    [pending],
  );
  // History: the COMPLETE decided set (or the search match set while the
  // server owns the search) — fully decided rows only, so a
  // partially-decided enquiry never appears twice.
  const historyEnquiries: Enquiry[] = useMemo(() => {
    if (searchActive) return searchRows.filter(isManagementHistoryEnquiry).sort(byActivity);
    return serverHistoryRows;
  }, [searchActive, searchRows, serverHistoryRows]);
  // Unprocessed: the COMPLETE cached open set (or the search match set) —
  // everything not fully decided, items still with procurement included.
  // (Kept as the lookup/search pool + the base the two Pending tabs split;
  // it is no longer rendered as its own tab.)
  const unprocessedEnquiries: Enquiry[] = useMemo(() => {
    if (searchActive) {
      return searchRows.filter((e) => !isManagementHistoryEnquiry(e as any) && (e.items ?? []).length > 0).sort(byActivity);
    }
    return queueUnprocessed;
  }, [searchActive, searchRows, queueUnprocessed]);
  // Pending split (frontend-only lenses over the Unprocessed set — no server
  // change: the cached scan already ships every open row):
  //  - Pending from Sales: procurement flagged ANY item (open spec flag =
  //    ball with SALES to fix) or asked about it (open sales thread waiting
  //    on management), still draft (unprocessed = not concluded). Mixed rows
  //    intentionally double-list with Active — the tabs are lenses (who owes
  //    action), not a partition.
  //  - Pending from Procurement: everything else open-but-not-actionable
  //    (unquoted / rates-requested-unanswered — procurement still quoting).
  //    Ball with PROCUREMENT. Concluded bypass rows (every item rate-available
  //    or not-available) leave through History instead — "pending from
  //    procurement" must mean procurement actually owes work (founder
  //    2026-12-01: Enquiry No 13 - 01 DEC TL). The fallback bucket (no flag)
  //    still keeps every remaining row visible — nothing falls between tabs.
  const hasOpenFlag = (e: Enquiry): boolean => (e.items ?? []).some((it) => isOpenSpecFlag(it));
  // Open sales→management threads waiting on management also hold the row
  // here — threads never set loop flags, so `hasOpenFlag` can't see them.
  const threadWaitingIds = useMemo(() => new Set(
    inbox.open.filter((t) => t.channel === "sales" && t.status === "open" && t.waitingOn === "management").map((t) => t.enquiryId)
  ), [inbox.open]);
  const salesBase = useMemo(
    () => queueUnprocessed.filter((e) => hasOpenFlag(e) || threadWaitingIds.has(e.id)),
    [queueUnprocessed, threadWaitingIds],
  );
  const procurementBase = useMemo(
    () => queueUnprocessed.filter((e) => !isManagementPendingEnquiry(e as any) && !hasOpenFlag(e)),
    [queueUnprocessed],
  );
  const salesBucket: Enquiry[] = useMemo(() => {
    if (searchActive) {
      return searchRows.filter((e) => !isManagementHistoryEnquiry(e as any) && (e.items ?? []).length > 0 && (hasOpenFlag(e) || threadWaitingIds.has(e.id))).sort(byActivity);
    }
    const q = searchQuery.trim();
    if (!q) return salesBase;
    return salesBase.filter((e) => matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchActive, searchRows, salesBase, searchQuery, threadWaitingIds]);
  const procurementBucket: Enquiry[] = useMemo(() => {
    if (searchActive) {
      return searchRows.filter((e) => !isManagementHistoryEnquiry(e as any) && (e.items ?? []).length > 0 && !isManagementPendingEnquiry(e as any) && !hasOpenFlag(e)).sort(byActivity);
    }
    const q = searchQuery.trim();
    if (!q) return procurementBase;
    return procurementBase.filter((e) => matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchActive, searchRows, procurementBase, searchQuery]);
  // History search is local-first: instant filter over loaded rows (any
  // length); the server/database search fires only on a local miss. Server
  // matches still pass the History predicate, so tabs never leak rows.
  const filteredHistory = useMemo(() => {
    if (searchActive) return historyEnquiries;
    const q = searchQuery.trim();
    if (!q) return historyEnquiries;
    return historyEnquiries.filter((e) => matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)]));
  }, [historyEnquiries, searchActive, searchQuery, agents]);
  // History renders from the server page (newest-first, page + limit above);
  // the jumper refetches via hook deps — no whole-table dump on first paint.
  const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;
  useEffect(() => { setHistoryPage(1); }, [historyPageSize, searchQuery, historySort, histFrom, histTo]);
  const visibleHistory = filteredHistory;
  const serverHistoryTotal = hist.data?.total ?? queues.data?.historyTotal ?? 0;
  // Counts follow the server page when idle (total + totalPages ride the
  // payload); a typed query counts the match set instead.
  const searchingNow = !!searchQuery.trim();
  const historyTotal = searchingNow ? filteredHistory.length : serverHistoryTotal;
  const historyTotalPages = searchingNow
    ? Math.max(1, Math.ceil(Math.max(historyTotal, 1) / historyPageSize))
    : Math.max(1, hist.data?.totalPages ?? Math.ceil(Math.max(historyTotal, 1) / historyPageSize));
  const historyPageClamped = Math.min(historyPage, historyTotalPages);
  const visibleHistoryPage = searchingNow
    ? visibleHistory.slice((historyPageClamped - 1) * historyPageSize, historyPageClamped * historyPageSize)
    : visibleHistory;
  // Pending buckets render whole (complete cached sets) — no paging. Both
  // memos above already fold in server-search + local query filtering, so
  // these are plain aliases (kept for symmetry with visibleHistoryPage).
  // Item-less rows sit in NO tab queue (every predicate needs items) — the
  // server ships them separately so a fresh enquiry is never invisible.
  // Closed requirements are dead/won — never "waiting on sales".
  const emptyEnquiries = useMemo(
    () => {
      const base = [...(queues.data?.empty ?? [])]
        .filter((e) => (e.items ?? []).length === 0 && !isZohoClosedStatus((e as any)?.zohoStatus))
        .sort(byActivity);
      const q = searchQuery.trim();
      return q ? base.filter((e) => matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)])) : base;
    },
    [queues.data, searchQuery, agents],
  );

  // ── The two review stages (founder ask 2026-12-16) ────────────────────
  // Every open enquiry lands in exactly ONE stage, by the same boundary the
  // quotation product uses (isReadyToQuote). The old "Pending from Sales /
  // Pending from Procurement" lenses are gone as tabs: they answered "who
  // owes work" but not "where is this enquiry", and a row could double-list
  // across them. Both desks are now visible as a strip inside its stage.
  // A SENT enquiry whose quotation was firmed up is still Quote Stage work
  // when somebody is still asking about it (founder rule 2026-12-17): all
  // four open Sales queries sit on sent enquiries, and without this they
  // belonged to no stage, so the panel showed them under neither tab.
  // Sent rows the queue payload never carries are fetched by id.
  const queueIds = useMemo(() => new Set(mergeOpen(
    queues.data?.active ?? [], queues.data?.unprocessed ?? [],
    queues.data?.query ?? [], queues.data?.queryResolved ?? [], queues.data?.empty ?? [],
  ).map((e) => e.id)), [queues.data]);
  const queriedFetched = useQueriedEnquiries(
    useMemo(() => inbox.open.map((t) => t.enquiryId), [inbox.open]),
    queueIds,
    inbox.open.map((t) => t.updatedAt).sort().pop() ?? "",
  );
  const queriedSent: Enquiry[] = useMemo(() => {
    if (inbox.open.length === 0) return [];
    // Threads carry only an enquiryId, so the row is picked up from whatever
    // the panel already holds. Sent rows live in the `query` bucket exactly
    // when an item loop or a thread is still open on them.
    const known = mergeOpen(
      queues.data?.active ?? [], queues.data?.unprocessed ?? [],
      queues.data?.query ?? [], queues.data?.queryResolved ?? [],
      queues.data?.empty ?? [],
    );
    const byId = new Map([...known, ...queriedFetched].map((e) => [e.id, e]));
    return inbox.open
      .map((t) => byId.get(t.enquiryId))
      .filter((e): e is Enquiry => !!e);
  }, [inbox.open, queues.data, queriedFetched]);
  const openEnquiries: Enquiry[] = useMemo(
    () => (pending.length > 0 || salesBucket.length > 0 || procurementBucket.length > 0 || queriedSent.length > 0
      ? mergeOpen(unprocessedEnquiries, pending, salesBucket, procurementBucket, queriedSent)
      : []),
    [unprocessedEnquiries, pending, salesBucket, procurementBucket, queriedSent],
  );
  // Search narrows BOTH stages at once (one box, one query).
  // A row is listed only when one of its items is actually pending — the
  // same split the drawer opens with (bug 2026-12-17: a stale spec flag on a
  // rate-available item listed an enquiry with nothing to do). Order: waiting
  // on Management first, then Rates awaiting, then Fix spec, then queries
  // only (founder ask 2026-12-17); newest activity breaks ties.
  const stageRows = useMemo(() => {
    const q = searchQuery.trim();
    const rank = (b: ReturnType<typeof itemBuckets>) =>
      b.management.length ? 0 : b.procurement.length ? 1 : b.sales.length ? 2 : b.query.length ? 3 : 4;
    const ranked = openEnquiries
      .filter((e) => !q || matchesEnquiryQuery(e, q, [agentNameOf((e as any).assignedAgentId)]))
      .map((e) => ({ e, r: rank(itemBuckets(e, inbox.open)) }))
      .filter((x) => x.r < 4);
    return ranked.sort((a, b) => a.r - b.r || byActivity(a.e, b.e)).map((x) => x.e);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEnquiries, searchQuery, agents, inbox.open]);
  const leadStage = useMemo(() => stageRows.filter((e) => enquiryStage(e as any) === "lead"), [stageRows]);
  const quoteStage = useMemo(() => stageRows.filter((e) => enquiryStage(e as any) === "quote"), [stageRows]);
  // The item split inside the drawer follows the row's own stage.
  const tabDesk: ItemBucket | null = null;

  // Writes use the sales-enquiry optimistic standard (the pre-paging
  // mechanism): paint instantly into the local queue sets, PATCH in the
  // background (serialized per enquiry, like the old write chains), then
  // reconcile with the ONE saved row — never a full queue refetch on the
  // save path. The paging-era raw-PATCH + refreshAll pushed every micro-save
  // through two full queue downloads (post-write KV recompute = full D1 scan
  // + Zoho attach), which was the sluggishness. Live events still converge
  // other writers, and refresh stays the failure fallback.
  const queuesRef = useRef(queues);
  queuesRef.current = queues;
  const histRef = useRef(hist);
  histRef.current = hist;
  const chainsRef = useRef<Record<string, Promise<unknown>>>({});
  // Splice one row into the local sets, re-splitting membership with the
  // same predicates the server compute uses (active = pending, unprocessed =
  // non-history + items, empty = item-less, history = decided) — so a
  // finalize jumps tabs the same beat it is tapped, like the old memos.
  const spliceRow = useCallback((row: Enquiry) => {
    const r = row as Enquiry;
    const inHist = isManagementHistoryEnquiry(r as any);
    const hasItems = (((r as any).items ?? []) as any[]).length > 0;
    const inActive = !inHist && hasItems && isManagementPendingEnquiry(r as any);
    // Query membership is orthogonal to the decision partition (same as the
    // server compute): a row can sit in Active AND Query at once.
    const inQuery = hasOpenQuery(r as any);
    const inQueryResolved = hasResolvedQuery(r as any);
    queuesRef.current.setData((prev) => {
      if (!prev) return prev;
      const drop = (l: Enquiry[]) => (Array.isArray(l) ? l.filter((x) => x.id !== r.id) : l);
      return {
        ...prev,
        active: inActive ? [r, ...drop(prev.active)] : drop(prev.active),
        unprocessed: !inHist && hasItems && !inActive ? [r, ...drop(prev.unprocessed)] : drop(prev.unprocessed),
        empty: !inHist && !hasItems ? [r, ...drop(prev.empty ?? [])] : drop(prev.empty ?? []),
        query: inQuery ? [r, ...drop(prev.query ?? [])] : drop(prev.query ?? []),
        queryResolved: inQueryResolved ? [r, ...drop(prev.queryResolved ?? [])] : drop(prev.queryResolved ?? []),
      };
    });
    histRef.current.setData((prev) => {
      if (!prev) return prev;
      const wasIn = (prev.rows ?? []).some((x) => x.id === r.id);
      const rows = (prev.rows ?? []).filter((x) => x.id !== r.id);
      return {
        ...prev,
        rows: inHist ? [r, ...rows] : rows,
        total: (prev.total ?? rows.length + (wasIn ? 1 : 0)) + (inHist && !wasIn ? 1 : 0) - (!inHist && wasIn ? 1 : 0),
      };
    });
    setSelFull((prev) => (prev && prev.id === r.id ? preserveItemMedia(prev, r) : prev));
  }, []);
  const findRow = useCallback((id: string): Enquiry | null => {
    const q = queuesRef.current.data;
    const h = histRef.current.data;
    return (
      (q?.active ?? []).find((x) => x.id === id) ??
      (q?.query ?? []).find((x) => x.id === id) ??
      (q?.queryResolved ?? []).find((x) => x.id === id) ??
      (q?.unprocessed ?? []).find((x) => x.id === id) ??
      (q?.empty ?? []).find((x) => x.id === id) ??
      (h?.rows ?? []).find((x) => x.id === id) ??
      null
    );
  }, []);
  // Open-row state lives up here (before its first use below): the panel
  // builds every save from this snapshot, so it is refetched on demand —
  // after each save and when the tab regains focus — never frozen.
  const [selFull, setSelFull] = useState<Enquiry | null>(null);
  const fetchSelFull = useCallback(async (id: string) => {
    try {
      const r = await fetch(`/api/enquiries/${encodeURIComponent(id)}`, { cache: "no-store" });
      if (r.ok) {
        const d = await r.json();
        if (d?.enquiry) setSelFull(toEnquiry(d.enquiry));
      }
    } catch { /* best-effort — queues stay the fallback */ }
  }, []);
  const updateEnquiry = useCallback(async (id: string, updates: Partial<Enquiry>) => {
    const run = async () => {
      // 1. Paint instantly from the latest local row (never a stale snapshot).
      const cur = findRow(id);
      if (cur) spliceRow({ ...cur, ...updates, updatedAt: new Date().toISOString() } as Enquiry);
      try {
        // 2. Single-row PATCH in the background.
        const res = await fetch(`/api/enquiries/${encodeURIComponent(id)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updates),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error((data && (data.error || data.message)) || "request failed");
        }
        const saved = await res.json().catch(() => null);
        // 3. Reconcile with server truth (single row — no queue refetch).
        const body = saved && !saved.id && saved.enquiry ? saved.enquiry : saved;
        if (body && body.id) spliceRow(toEnquiry(body));
        return saved;
      } catch (err) {
        // Never sit on a lie — resync, then surface the error.
        queuesRef.current.refresh();
        histRef.current.refresh();
        throw err;
      }
    };
    const prev = chainsRef.current[id] ?? Promise.resolve();
    const next = prev.then(run, run);
    chainsRef.current[id] = next.catch(() => {});
    return next;
  }, [findRow, spliceRow]);

  const leadName = useCallback((agentId: string) => {
    if (!agentId) return "";
    return (agents ?? []).find((a: any) => String(a.id) === String(agentId))?.name || "";
  }, [agents]);

  const handleSaveRates = useCallback(async (id: string, items: Enquiry["items"], finalize: boolean) => {
    await updateEnquiry(id, { items, ...(finalize ? { rateStatus: "finalized" } : {}) } as Partial<Enquiry>);
    // Re-read the open row so the next panel save builds on server truth,
    // never on the pre-save snapshot (stale-snapshot wipe guard).
    await fetchSelFull(id);
  }, [updateEnquiry, fetchSelFull]);

  // Sent-revision: reopen a `sent` enquiry for additional scope (root only).
  // The row drops to `finalized` with a revision marker — new items then loop
  // procurement → management → sent again instead of stranding invisible.
  const [reviseBusy, setReviseBusy] = useState(false);
  const [reviseError, setReviseError] = useState<string | null>(null);
  const handleRevise = useCallback(async (id: string) => {
    setReviseBusy(true);
    setReviseError(null);
    try {
      await updateEnquiry(id, { reviseSent: true } as any);
    } catch (e: any) {
      setReviseError(e?.message || "Reopen failed");
    } finally {
      setReviseBusy(false);
    }
  }, [updateEnquiry]);

  // Conclude the open revision — the same verb and the same scope as the
  // sales header, offered here because the desk that OPENS a revision is
  // the desk that usually has to close it (founder report 2026-12-02: the
  // "Under revision" chip sat next to no action).
  const [concludeBusy, setConcludeBusy] = useState(false);
  const handleConclude = useCallback(async (id: string) => {
    setConcludeBusy(true);
    setReviseError(null);
    try {
      await updateEnquiry(id, { concludeRevision: true } as any);
    } catch (e: any) {
      setReviseError(e?.message || "Conclude revision failed");
    } finally {
      setConcludeBusy(false);
    }
  }, [updateEnquiry]);

  // Queue rows ship WITHOUT media bytes (payload size — one row alone is
  // ~2.5MB of embedded photos/video). The modal fetches the open row whole
  // on demand and prefers it the moment it lands; until then the queue row
  // renders (all workflow fields intact, media fills in). Saves before it
  // arrives are safe: the backend preserves stored media on privileged
  // management-surface writes.
  // NOTE: hooks — these must stay above ALL early returns below (a hook
  // after a conditional return crashes React #310 the moment the gate
  // flips, e.g. on the loading→loaded transition). (selFull state lives
  // above, next to its first use.)
  useEffect(() => {
    setSelFull(null);
    if (!selectedId) return;
    let dead = false;
    void (async () => {
      const r = await fetch(`/api/enquiries/${encodeURIComponent(selectedId)}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!dead && r?.enquiry) setSelFull(toEnquiry(r.enquiry));
    })();
    return () => { dead = true; };
  }, [selectedId]);
  useEffect(() => {
    if (!selectedId) return;
    const onFocus = () => { void fetchSelFull(selectedId); };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [selectedId, fetchSelFull]);

  if (!allowed) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
        Management access only.
      </div>
    );
  }

  const allOpenRows = useMemo(() => [...pending, ...unprocessedEnquiries, ...visibleHistory], [pending, unprocessedEnquiries, visibleHistory]);
  const selQueued = selectedId ? allOpenRows.find((e) => e.id === selectedId) ?? null : null;
  const sel = selFull && selFull.id === selectedId ? selFull : selQueued;
  // Lines the open revision still waits on (FE mirror of pure.ts#revisionIncomplete).
  const revisePending = sel ? revisionUndecidedItems(sel.items) : [];
  if (!queuesLoaded) {
    return <div className="flex min-h-[50vh] items-center justify-center text-zinc-500 animate-pulse">Loading review queue…</div>;
  }

  // Club rows under their enquiry: header expands to the item table.
  // One row per enquiry — quote detail (vendors, markup inputs) lives in
  // the modal. Decided items never appear as rows; the progress column
  // keeps partial work visible ("2 of 5 decided").
  const itemNames = (e: Enquiry): string => {
    const names = (e.items ?? []).map((it, idx) => {
      const n = it.name || `Item ${idx + 1}`;
      const sizes = [...new Set(((it.rates ?? []) as any[]).map((r) => String(r?.size ?? "").trim()).filter(Boolean))].slice(0, 3);
      const sizeTxt = sizes.length ? ` · ${sizes.join(" / ").slice(0, 60)}` : "";
      return it.qty ? `${n} \u00d7 ${it.qty}${sizeTxt}` : `${n}${sizeTxt}`;
    });
    if (names.length === 0) return "\u2014";
    const shown = names.slice(0, 3).join(" \u00b7 ");
    return names.length > 3 ? `${shown} +${names.length - 3} more` : shown;
  };

  const loopProgress = (e: Enquiry): { done: number; total: number } => {
    const loop = (e.items ?? []).filter((it) => !isOpenSpecFlag(it) && !it.rateAvailable);
    // Decided means decided — late vendor quotes never reopen the queue
    // (founder decision 2026-11-12), so a finalRate always counts as done.
    const done = loop.filter((it) => it.finalRate !== undefined && it.finalRate !== null).length;
    return { done, total: loop.length };
  };

  const renderEnquiryRows = (list: Enquiry[], mode: "active" | "pending" | "history") => list.map((e) => {
    const items = e.items ?? [];
    const { done, total } = loopProgress(e);
    const held = items.filter((it) => isOpenSpecFlag(it)).length;
    // Rates coverage badge: did procurement quote every loop item?
    // True bypasses (rateAvailable/internal/notAvailable) are excluded, but
    // spec-HELD items still have no rates — they block green and show as
    // held (with sales). Count + tooltip naming what's missing; row only.
    const cov = ratesCoverage(e);
    const covDenom = cov.total + cov.held;
    const covBits: string[] = [];
    if (cov.pending.length > 0) covBits.push(`Awaiting rates: ${cov.pending.slice(0, 5).join(", ")}${cov.pending.length > 5 ? ` +${cov.pending.length - 5} more` : ""}`);
    if (cov.held > 0) covBits.push(`Held — awaiting sales fix: ${cov.heldNames.slice(0, 5).join(", ")}${cov.heldNames.length > 5 ? ` +${cov.heldNames.length - 5} more` : ""}`);
    const covTitle = covDenom === 0
      ? "No quotable items — bypass only"
      : cov.complete
        ? `All ${cov.total} items quoted by procurement`
        : covBits.join(" · ");
    const covBadge = covDenom === 0 ? (
      <span title={covTitle}
        className="ml-2 inline-block px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-zinc-500/10 text-zinc-500 border border-zinc-500/30 align-middle">No rates needed</span>
    ) : cov.complete ? (
      <span title={covTitle}
        className="ml-2 inline-block px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 align-middle">✓ {cov.rated}/{covDenom} rates in</span>
    ) : (
      <span title={covTitle}
        className="ml-2 inline-block px-2 py-0.5 text-[10px] font-extrabold rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30 align-middle">{cov.rated}/{covDenom} rates in{cov.held > 0 ? ` · ${cov.held} held` : ""}</span>
    );
    const latest = mode === "history"
      ? (items.map((it) => it.finalizedAt ?? "").sort().reverse()[0] || undefined)
      : undefined;
    return (
      <tr key={e.id} onClick={() => setSelectedId(e.id)}
        className="cursor-pointer transition-colors hover:bg-[var(--bg-input)]/40">
        <td className={tdClass}>
          <span className="text-[11px] font-extrabold text-[var(--color-brand-indigo)] whitespace-nowrap">{enquiryLabel(e)}</span>
          <span className="block text-[11px] text-[var(--text-tertiary)] truncate max-w-[14rem]">{e.title || "Untitled"}</span>
        </td>
        <td className={tdClass}>
          <span className="font-semibold text-[var(--text-primary)]">{e.clientCompany || "\u2014"}</span>
        </td>
        <td className={tdClass}>
          <span className="font-bold text-[var(--text-primary)]">{items.length} item{items.length === 1 ? "" : "s"}</span>{covBadge}
          <span className="block text-[11px] text-[var(--text-secondary)] truncate max-w-[22rem]">{itemNames(e)}</span>
          <ItemDeskSummary buckets={itemBuckets(e, inbox.open)} items={items} focus={tabDesk} />
          {(() => {
            const sig = enquirySalesSignal(e as any);
            return sig ? (
              <span className="mt-0.5 block text-[10px] text-emerald-600 dark:text-emerald-400 whitespace-pre-wrap leading-relaxed border-l-2 border-emerald-500/30 pl-1.5 max-w-[22rem] line-clamp-2" title={sig}>
                <span className="font-bold">For sales: </span>{sig.length > 90 ? `${sig.slice(0, 90)}…` : sig}
              </span>
            ) : null;
          })()}
        </td>
        <td className={tdClass}>
          <span className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
            {mode === "active"
              ? `${total - done} awaiting decision`
                : mode === "pending"
                  ? (held > 0 ? `${held} held — with sales` : "awaiting rates — with procurement")
                  : `${done} decided`}
            <span className="text-[var(--text-tertiary)]"> · {done}/{total} decided{held > 0 ? ` · ${held} held` : ""}</span>
          </span>
        </td>
        <td className={tdClass}>
          <span className="text-[11px] text-[var(--text-tertiary)]">{historyDateChip((mode === "history" ? latest : undefined) ?? e.updatedAt ?? e.createdAt)}</span>
        </td>
      </tr>
    );
  });

  const enquiryTable = (list: Enquiry[], mode: "active" | "pending" | "history") => (
    <Table stickyFirst>
      <thead>
        <tr>
          <th className={thClass}>Enquiry</th>
          <th className={thClass}>Client</th>
          <th className={thClass}>Items</th>
          <th className={thClass}>Decisions</th>
          <th className={thClass}>Updated</th>
        </tr>
      </thead>
      <tbody>{renderEnquiryRows(list, mode)}</tbody>
    </Table>
  );

  // ONE search box, rendered inside each stage (the stages stack, so a box at
  // the top of the page would look like it belongs to Lead only). Both boxes
  // share the same query and narrow both stages at once.
  const searchBox = (count: number) => (
    <div className="flex items-center gap-2">
      <div className="flex-1 relative">
        <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z" /></svg>
        <input value={searchQuery} onChange={(e)=> setSearchQuery(e.target.value)} placeholder="Search EST No., enquiry no., client, item, vendor… (all enquiries)" className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-card)] text-xs focus:outline-none focus:border-brand-indigo" />
        {(searchQuery || searchActive) && <button type="button" onClick={clearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-xs">×</button>}
      </div>
      {searching ? <span className="text-xs text-[var(--text-secondary)]">Searching…</span>
        : (searchActive || searchLocal) ? <span className="text-xs text-[var(--text-secondary)]">{count} match{count === 1 ? "" : "es"} in this stage{searchHasMore ? " · top 50" : ""}</span> : null}
    </div>
  );

  // Open queries whose enquiry sits in these rows — the number on the tab.
  const queryCountFor = (rows: Enquiry[]) => {
    const ids = new Set(rows.map((e) => e.id));
    return inbox.open.filter((t) => ids.has(t.enquiryId)).length;
  };

  // The row table handed to each StageBoard (kept here so the row renderer
  // and its helpers live in one place).
  const StageRowTable = ({ rows }: { rows: Enquiry[] }) => enquiryTable(rows, "active");

  const info: Array<[string, string]> = sel ? ([
    ["Company", sel.clientCompany || ""],
    ["Contact", sel.contactName || ""],
    ["Email", sel.contactEmail || ""],
    ["Phone", sel.contactPhone || ""],
    ["Location", (sel as any).location || ""],
    ["EST No.", sel.estNumber || ""],
    ["Lead", leadName(sel.assignedAgentId)],
    ["Source", (sel as any).sourceLead || ""],
  ].filter(([, v]) => v) as Array<[string, string]>) : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold font-heading text-zinc-900 dark:text-white">Review Queue</h1>
        <span className="px-3 py-1 text-xs font-extrabold rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
          {pending.length} enquir{pending.length === 1 ? "y" : "ies"} · {pendingItemCount} awaiting decision
        </span>
      </div>

      {pending.length === 0 && historyTotal === 0 && salesBucket.length === 0 && procurementBucket.length === 0 && inbox.open.length === 0 && inbox.resolved.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-10 text-center">
          <p className="text-lg font-bold text-[var(--text-primary)]">Nothing awaiting review 🎉</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Rated items will appear here for markup + finalize automatically.</p>
        </div>
      ) : (
        <div className="space-y-8">
          {/* Two review STAGES, vertical (founder ask 2026-12-16): the old
              flat button bar (Active / Queries / Pending from Sales / Pending
              from Procurement) could not say where one enquiry sat. The
              boundary is isReadyToQuote — the same predicate that offers
              "Create Quotation" — so no row gets a stage the product does
              not already act on. Amendments never move a row back: a quoted
              enquiry that gained a line or changed a spec stays in Quote
              Stage and reports its outstanding work in the strip. */}
          {/* Stage tabs (horizontal, founder ask 2026-12-17): one stage on
              screen at a time, each tab carrying the count of enquiries AND
              of open queries waiting in it. A Lead query can never render
              under Quote because only the active tab's slots are mounted. */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--border-card)] pb-2">
            {(["lead", "quote"] as ReviewStage[]).map((s) => {
              const rows = s === "lead" ? leadStage : quoteStage;
              const qc = queryCountFor(rows);
              const on = s === reviewStage;
              return (
                <button key={s} type="button" onClick={() => setReviewStage(s)}
                  className={"cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-extrabold transition " +
                    (on ? "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/40" : "bg-transparent text-[var(--text-secondary)] border-transparent hover:bg-[var(--bg-input)]")}>
                  {STAGE_LABEL[s]}
                  <span className="ml-2 rounded-full bg-[var(--bg-card)] px-1.5 py-0.5 text-[10px]">{rows.length}</span>
                  {s === "quote" && qc > 0 && (
                    <span className="ml-1 rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-600 dark:text-sky-400">{qc} q</span>
                  )}
                </button>
              );
            })}
          </div>
          {(() => {
            const rows = reviewStage === "lead" ? leadStage : quoteStage;
            return (
              <StageBoard key={reviewStage} stage={reviewStage} rows={rows}                searching={searchBox(rows.length)}
                renderRows={StageRowTable}
                onOpenEnquiry={(id) => setSelectedId(id)} />
            );
          })()}
          {/* History sits BELOW the two live stages and stays collapsed by
              default: decided work is reference, not a queue. */}
          <section className="space-y-2">
            <button type="button" onClick={() => setHistoryOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-2 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 cursor-pointer">
              <span className="text-sm font-bold text-[var(--text-primary)]">
                History
                <span className="ml-2 px-2 py-0.5 rounded-full bg-[var(--bg-input)] text-[10px] font-extrabold text-[var(--text-secondary)]">{historyTotal}</span>
              </span>
              <span className="text-[11px] font-bold text-[var(--text-secondary)]">{historyOpen ? "Hide" : "Show"}</span>
            </button>
            {historyOpen && (
              ((searchActive || searchLocal) ? historyEnquiries.length : historyTotal) > 0 ? (
                <div className="space-y-2">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="flex-1 relative">
                      <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z" /></svg>
                      <input value={searchQuery} onChange={(e)=> setSearchQuery(e.target.value)} placeholder="Search EST No., enquiry no., client, item, vendor… (all enquiries)" className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-card)] text-xs focus:outline-none focus:border-brand-indigo" />
                      {(searchQuery || searchActive) && <button type="button" onClick={clearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-xs">×</button>}
                    </div>
                    {searching ? <span className="text-xs text-[var(--text-secondary)]">Searching…</span>
                      : (searchActive || searchLocal) ? <span className="text-xs text-[var(--text-secondary)]">{filteredHistory.length} match{filteredHistory.length === 1 ? "" : "es"} across all{searchHasMore ? " · top 50" : ""}</span> : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)]">Sort</label>
                    <select value={historySort} onChange={(e) => setHistorySort(e.target.value)} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold cursor-pointer">
                      <option value="updated_desc">Newest updated</option>
                      <option value="updated_asc">Oldest updated</option>
                      <option value="created_desc">Newest created</option>
                      <option value="created_asc">Oldest created</option>
                      <option value="label">Enquiry no.</option>
                    </select>
                    <label className="ml-2 text-[11px] font-semibold text-[var(--text-secondary)]">From</label>
                    <input type="date" value={histFrom} onChange={(e) => setHistFrom(e.target.value)} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold" />
                    <label className="text-[11px] font-semibold text-[var(--text-secondary)]">To</label>
                    <input type="date" value={histTo} onChange={(e) => setHistTo(e.target.value)} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold" />
                    {(histFrom || histTo || historySort !== "updated_desc") ? (
                      <button type="button" onClick={() => { setHistFrom(""); setHistTo(""); setHistorySort("updated_desc"); }} className="text-[11px] font-bold text-[var(--color-brand-indigo)]">Reset</button>
                    ) : null}
                  </div>
                  {(!searchActive && !searchLocal && hist.data == null)
                    ? <p className="text-xs font-semibold text-[var(--text-secondary)] animate-pulse py-6 text-center">Loading history…</p>
                    : enquiryTable(visibleHistoryPage, "history")}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-[var(--border-card)] mt-3">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">Showing {visibleHistoryPage.length ? (historyPageClamped - 1) * historyPageSize + 1 : 0}–{(historyPageClamped - 1) * historyPageSize + visibleHistoryPage.length} of {searchingNow ? filteredHistory.length : historyTotal} {historyTotalPages > 1 ? `· page ${historyPageClamped} of ${historyTotalPages}` : ""}</span>
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-semibold text-[var(--text-secondary)]">Show</label>
                      <select value={historyPageSize} onChange={(e) => setHistoryPageSize(Number(e.target.value))} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold cursor-pointer">
                        {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n} / page</option>)}
                      </select>
                      <PageJumper page={historyPageClamped} totalPages={historyTotalPages} onJump={setHistoryPage} />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-10 text-center">
                  <p className="text-sm font-bold text-[var(--text-primary)]">No decision history yet</p>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">Finalized enquiries will appear here date-wise.</p>
                </div>
              )
            )}
          </section>

          {emptyEnquiries.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
                Enquiries with no items yet ({emptyEnquiries.length})
              </p>
              {emptyEnquiries.map((e) => (
                <div key={e.id} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-extrabold text-[var(--color-brand-indigo)]">{enquiryLabel(e)}</span>
                  <span className="font-semibold text-[var(--text-primary)]">{e.title || "Untitled enquiry"}</span>
                  <span className="text-[var(--text-tertiary)]">· {historyDateChip(e.createdAt)}</span>
                  <span className="text-[var(--text-tertiary)]">— waiting on sales to add items</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl border border-emerald-500/40 p-4 shadow-2xl animate-scale-up bg-[var(--bg-card)]">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-base bg-emerald-500/15">💰</span>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">New vendor rates</p>
              <p className="truncate text-sm font-bold text-[var(--text-primary)]">{toast.title}</p>
              <p className="text-[11px] font-semibold text-[var(--color-brand-indigo)]">{toast.label}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={() => { setSelectedId(toast.id); setToast(null); }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer border-0">
                  Review
                </button>
                <button type="button" onClick={() => setToast(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer border-0 bg-transparent">
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {sel && (
        <ReviewDrawer
          key={sel.id}
          sel={sel}
          info={info}
          preferred={tabDesk}
          threads={inbox.open}
          revisePending={revisePending}
          reviseBusy={reviseBusy}
          concludeBusy={concludeBusy}
          reviseError={reviseError}
          onRevise={() => void handleRevise(sel.id)}
          onConclude={() => void handleConclude(sel.id)}
          onSave={(items, finalize) => handleSaveRates(sel.id, items, finalize)}
          onClose={closeDrawer}
        />
      )}
    </div>
  );
}
