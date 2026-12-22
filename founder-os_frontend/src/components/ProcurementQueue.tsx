"use client";

import { useState, useCallback, useMemo, useRef, useEffect } from "react";
import { useEnquiryData } from "@/hooks/useEnquiryData";
import { useLiveEvent } from "@/hooks/useLiveData";
import { useAuth } from "@/auth/AuthContext";
import ProcurementItemCard from "@/components/ProcurementItemCard";
import ProcurementThread from "@/components/ProcurementThread";
import Modal from "@/components/Modal";
import EnquiryThreadsProvider from "@/components/enquiry-threads/EnquiryThreadsProvider";
import ThreadInbox from "@/components/enquiry-threads/ThreadInbox";
import { useDeskInbox } from "@/enquiry-threads/useThreads";
import Lightbox from "@/components/Lightbox";
import { Table, thClass, tdClass } from "@/components/ui/Table";
import type { Enquiry, EnquiryItem, EnquiryItemRate, LoopKind } from "@/types";
import { enquiryLabel, historyDateChip } from "@/types";
import { itemNeedsRates, isOpenSpecFlag, isProcurementHistoryEnquiry, isSubmitted, isFreshQuotableItem, isZohoCancelledStatus, isZohoClosedStatus, procurementSubmittable, hasOpenSalesLoop, openLoops } from "@/enquiry/queue";
import { matchesEnquiryQuery } from "@/enquiry/search";
import { toEnquiry } from "@/enquiry/normalize";
import { isProcurementPending, byNewest, fmtDate } from "./procurement-queue/helpers";
import type { EnquiryList } from "./procurement-queue/types";
import { EnquiryStatus } from "./procurement-queue/EnquiryStatus";

// Pieces split into ./procurement-queue/ (importable on their own); re-exported for compat.
export { isProcurementPending } from "./procurement-queue/helpers";

// Procurement Queue dashboard (mounted as the `enquiry-procurement`
// automation). PII-redacted, TABULAR with queue tabs (Active / History):
// one row per enquiry with a click-to-open modal carrying the complete
// information (all items with spec, attachments, given rates, add/edit,
// incorrect-spec).
export default function ProcurementQueue() {
  const { me } = useAuth();
  const scopes = me?.scopes ?? [];
  const allowed = !!me && (me.isAdmin || scopes.includes("procurement"));
  // Handle-internally is removed: everything flows through this queue.
  // Legacy internal rows still render their badge; no new flags settable.
  const [lightbox, setLightbox] = useState<{ images: string[]; index: number } | null>(null);
  // Single enquiry modal: opening an enquiry shows ALL its items (rates,
  // forms, flags) together — never one modal per item.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Queue tabs: Active (needs rates) / History (quoted, read-only).
  // Manual pick wins; otherwise land on the first non-empty queue.
  type ProcTab = "active" | "history" | "conversations";
  const [tabPick, setTabPick] = useState<ProcTab | null>(null);
  // Private Management <-> Procurement conversations (never served to sales).
  const inbox = useDeskInbox("procurement");

  // Server-partitioned queues off one KV-cached scan: Active arrives COMPLETE
  // Active pending arrives COMPLETE from the cached queue endpoint
  // (every open row, however old). History arrives newest-first in 100-row
  // cursor pages off the same scan and appends via Load older below.
  // Queue predicates run over the combined store. Search is local-first: typed queries filter
  // instantly over loaded rows (`matchesEnquiryQuery`, shared with the hook
  // gate); the server/database search fires only on a local miss.
  const { enquiries, loaded, aiConfigured, updateItems, updateEnquiry, comments, addComment, currentAgent, hasMore, loadMore, historyHasMore, loadedCount, searchQuery, setSearchQuery, searchActive, searching, searchLocal, upsertEnquiry, clearSearch } =
    useEnquiryData("procurement", { pageSize: 100 });
  // Match-count labels below show when the hook reports server matches
  // (`searchActive`) or instant local matches (`searchLocal` — typed query
  // ≥2 chars with local hits, zero backend traffic).
  const loadOlder = hasMore ? (
    <div className="flex flex-col items-center gap-1 pt-2">
      <button type="button" onClick={loadMore} className="px-4 py-1.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] text-xs font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
        Load older enquiries · showing {loadedCount}
      </button>
    </div>
  ) : null;

  // Live intimations: management rate asks (act on the item), sales spec
  // fixes (held item answered), and new loop answers.
  const [toast, setToast] = useState<{ id: string; label: string; title: string; kind: "request" | "fixed" | "loop" } | null>(null);
  const requestedRef = useRef<Record<string, number>>({});
  const flaggedRef = useRef<Record<string, number>>({});
  const loopRef = useRef<Record<string, number>>({});
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  const openRateAsks = (items: any[]): number => items.filter((it) => openLoops(it, 'rates').length > 0).length;
  const loopTotal = (items: any[]): number => items.reduce((n, it) => n + (Array.isArray((it as any)?.loops) ? (it as any).loops.length : 0), 0);
  useEffect(() => {
    if (!loaded) return;
    for (const e of enquiries) {
      if (requestedRef.current[e.id] === undefined) requestedRef.current[e.id] = openRateAsks(e.items ?? []);
      if (flaggedRef.current[e.id] === undefined) flaggedRef.current[e.id] = (e.items ?? []).filter((it) => isOpenSpecFlag(it)).length;
      if (loopRef.current[e.id] === undefined) loopRef.current[e.id] = loopTotal(e.items ?? []);
    }
  }, [loaded, enquiries]);
  useLiveEvent((e: any) => {
    // Scope-safe: live events carry summaries only (counts, no PII). The
    // redacted payload itself refetches in useEnquiryData — this is toast-only.
    if (!e || e.type !== "enquiries") return;
    const s = e.summary ?? e.enquiry;
    if (!s) return;
    const id = String(s.id ?? e.id ?? e.enquiryId ?? "");
    if (!id) return;
    const raw = e.enquiry ?? {};
    const label = enquiryLabel({ dailyNo: s.dailyNo ?? null, createdAt: s.createdAt ?? "", source: s.source ?? "TL" });
    const title = String(s.title || "Untitled enquiry");
    const requested = typeof s.requestedCount === "number"
      ? s.requestedCount
      : openRateAsks(((raw as any).items ?? []) as any[]);
    if (requestedRef.current[id] !== undefined && requested > requestedRef.current[id]) {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ id, label, title, kind: "request" });
      toastTimer.current = setTimeout(() => setToast(null), 10000);
    }
    requestedRef.current[id] = requested;
    const flagged = typeof s.flaggedCount === "number"
      ? s.flaggedCount
      : ((raw.items ?? []) as any[]).filter((it) => isOpenSpecFlag(it)).length;
    if (flaggedRef.current[id] !== undefined && flagged < flaggedRef.current[id]) {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ id, label, title, kind: "fixed" });
      toastTimer.current = setTimeout(() => setToast(null), 10000);
    }
    flaggedRef.current[id] = flagged;
    const loops = typeof s.loopCount === "number"
      ? s.loopCount
      : loopTotal(((raw as any).items ?? []) as any[]);
    if (loopRef.current[id] !== undefined && loops > loopRef.current[id]) {
      const isPrivilegedToast = !!(me as any)?.isRoot || !!me?.isAdmin;
      if (!isPrivilegedToast) {
        if (toastTimer.current) clearTimeout(toastTimer.current);
        setToast({ id, label, title, kind: "loop" });
        toastTimer.current = setTimeout(() => setToast(null), 10000);
      }
    }
    loopRef.current[id] = loops;
  });

  // Active search is local-first (same product rule as History): while the
  // store holds server matches (`searchActive`) split them; otherwise filter
  // the complete queue instantly — the database fires only on a local miss.
  const pending = useMemo(() => {
    const base = [...enquiries].filter(isProcurementPending).sort(byNewest);
    if (searchActive) return base;
    const q = searchQuery.trim();
    return q ? base.filter((e) => matchesEnquiryQuery(e, q)) : base;
  }, [enquiries, searchActive, searchQuery]);
  // Total unrated-item count for the header badge (table itself stays one
  // row per enquiry — item detail lives in the modal).
  const pendingItemsCount = useMemo(
    () => pending.reduce((n, e) => n + (e.items ?? []).filter(itemNeedsRates).length, 0),
    [pending],
  );
  // History: quoted and settled — disjoint from pending, so a partially
  // quoted enquiry never appears twice. Per enquiry, so a rate-available
  // (unrated) sibling never hides quoted items.
  const byActivity = (a: Enquiry, b: Enquiry): number =>
    String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? ""));
  const historyEnquiries: EnquiryList = useMemo(() => {
    return [...enquiries].filter(isProcurementHistoryEnquiry).sort(byActivity);
  }, [enquiries]);
  // History sorting + date window (2026-12-16): the loaded set is complete, so
  // this sorts/filters EVERY row locally — no page boundary hides anything.
  const [histSort, setHistSort] = useState("updated_desc");
  const [histFrom, setHistFrom] = useState("");
  const [histTo, setHistTo] = useState("");
  // History search is local-first: instant filter over the COMPLETE loaded
  // set (every row, however old — no 100-row cap); the server/database
  // search fires only when nothing matches locally. Server matches still
  // pass the History predicate below, so the tab never leaks Active rows.
  const filteredHistory = useMemo(() => {
    let rows = historyEnquiries;
    if (!searchActive) {
      const q = searchQuery.trim();
      if (q) rows = rows.filter((e) => matchesEnquiryQuery(e, q));
    }
    if (histFrom || histTo) {
      const lo = histFrom ? Date.parse(`${histFrom}T00:00:00`) : -Infinity;
      const hi = histTo ? Date.parse(`${histTo}T23:59:59`) : Infinity;
      rows = rows.filter((e) => {
        const t = Date.parse(String(e.updatedAt ?? e.createdAt ?? ""));
        return t >= lo && t <= hi;
      });
    }
    const updated = (e: Enquiry) => Date.parse(String(e.updatedAt ?? e.createdAt ?? "")) || 0;
    const labelOf = (e: Enquiry) => String(enquiryLabel(e)).toLowerCase();
    const out = [...rows];
    if (histSort === "updated_asc") out.sort((a, b) => updated(a) - updated(b));
    else if (histSort === "created_desc") out.sort((a, b) => (Date.parse(String(b.createdAt ?? "")) || 0) - (Date.parse(String(a.createdAt ?? "")) || 0));
    else if (histSort === "created_asc") out.sort((a, b) => (Date.parse(String(a.createdAt ?? "")) || 0) - (Date.parse(String(b.createdAt ?? "")) || 0));
    else if (histSort === "label") out.sort((a, b) => labelOf(a).localeCompare(labelOf(b)));
    else out.sort((a, b) => updated(b) - updated(a));
    return out;
  }, [historyEnquiries, searchActive, searchQuery, histSort, histFrom, histTo]);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState<number>(50);
  const PAGE_SIZE_OPTIONS = [50, 100, 200] as const;
  useEffect(() => { setHistoryPage(1); }, [filteredHistory.length, historyPageSize, searchQuery, histSort, histFrom, histTo]);
  const historyTotalPages = Math.max(1, Math.ceil(filteredHistory.length / historyPageSize));
  const historyPageClamped = Math.min(historyPage, historyTotalPages);
  const visibleHistory = useMemo(() => filteredHistory.slice((historyPageClamped - 1) * historyPageSize, historyPageClamped * historyPageSize), [filteredHistory, historyPageClamped, historyPageSize]);
  const emptyEnquiries = useMemo(
    // Closed requirements are dead/won client-side — never "waiting on sales".
    // Local-filtered with the query like every other section (server matches
    // already exclude item-less rows, so in server mode this simply empties).
    () => {
      const base = [...enquiries].filter((e) => (e.items ?? []).length === 0 && !isZohoClosedStatus((e as any)?.zohoStatus)).sort(byNewest);
      const q = searchQuery.trim();
      return q ? base.filter((e) => matchesEnquiryQuery(e, q)) : base;
    },
    [enquiries, searchQuery],
  );
  // Enquiry-level requirements grouped by enquiry (legacy rows; new adds land
  // as items). Served text is the AI-redacted copy (withheld while pending).
  const reqGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return enquiries
      .map((e) => ({
        enquiry: e,
        reqs: (e.additionalRequirements ?? []).filter((r) => {
          const t = typeof r === "string" ? r : r?.text;
          return t && String(t).trim().length > 0;
        }),
      }))
      .filter((g) => g.reqs.length > 0)
      .filter((g) => !q || matchesEnquiryQuery(g.enquiry, q) || g.reqs.some((r) => String(typeof r === "string" ? r : (r as any)?.text ?? "").toLowerCase().includes(q)))
      .sort((a, b) => byNewest(a.enquiry, b.enquiry));
  }, [enquiries, searchQuery]);

  const tab: ProcTab = tabPick
    ?? (pending.length > 0 ? "active" : "history");
  const tabs: Array<{ id: ProcTab; label: string; count: number }> = [
    { id: "active", label: "Active", count: pending.length },
    { id: "history", label: "History", count: historyEnquiries.length },
    { id: "conversations", label: "Queries", count: inbox.open.length },
  ];

  const handleOpenLightbox = useCallback((url: string, list?: string[], idx?: number) => {
    const images = Array.isArray(list) && list.length > 0 ? list.filter(Boolean) : [url].filter(Boolean);
    if (images.length === 0) return;
    const index = typeof idx === "number" && images[idx] ? idx : Math.max(0, images.indexOf(url));
    setLightbox({ images, index });
  }, []);

  const patchItems = useCallback(async (
    enquiryId: string,
    fn: (items: EnquiryItem[]) => EnquiryItem[],
  ) => {
    setSaveError(null);
    try {
      // Procurement surface: privileged writers acting here stamp Procurement
      // (not Management), and attaching photos never clears the spec flag.
      await updateItems(enquiryId, fn, "procurement");
    } catch (e: any) {
      setSaveError(e?.message || "Save failed — please retry.");
    }
  }, [updateItems]);

  const handleAddRate = useCallback((enquiryId: string, itemIdx: number, rate: EnquiryItemRate) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, rates: [...(it.rates ?? []), rate] } : it)), [patchItems]);

  const handleEditRate = useCallback((enquiryId: string, itemIdx: number, rateIdx: number, rate: EnquiryItemRate) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, rates: (it.rates ?? []).map((r, j) => (j === rateIdx ? rate : r)) } : it)), [patchItems]);

  // Delete one vendor quote using the explicit removal contract (never by
  // omission): sends `removedRates: ["vendor|rate"]` alongside the filtered list.
  const handleRemoveRate = useCallback((enquiryId: string, itemIdx: number, rateIdx: number) =>
    void patchItems(enquiryId, (items) => items.map((it, i) => {
      if (i !== itemIdx) return it;
      const gone = (it.rates ?? [])[rateIdx];
      if (!gone) return it;
      const key = `${String(gone.vendor ?? '')}|${Number(gone.rate)}`;
      return {
        ...it,
        rates: (it.rates ?? []).filter((_, j) => j !== rateIdx),
        removedRates: [...(((it as any).removedRates as string[] | undefined) ?? []), key],
      } as any;
    })), [patchItems]);

  // Escalate an unquoted item to Management for a final-price-only decision.
  // The server stamps internalRatesAt + the audit note; procurement can never
  // clear it (Management returns it via "Return to procurement").
  const handleRequestManagementRate = useCallback((enquiryId: string, itemIdx: number) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, internalRates: true } as any : it)), [patchItems]);

  // Refer to price list (founder ask 2026-12-17): the item is priced from the
  // shared price list instead of a vendor quote, so it bypasses the whole
  // procurement→management loop and reads rate-available with a reason. Undo
  // restores the unquoted item (stored quotes are never deleted).
  const handleReferPriceList = useCallback((enquiryId: string, itemIdx: number, refer: boolean) =>
    void patchItems(enquiryId, (items) => items.map((it, i) => {
      if (i !== itemIdx) return it;
      return refer
        ? { ...it, rateAvailable: true, rateAvailableNote: "Refer to price list" }
        : { ...it, rateAvailable: false, rateAvailableNote: undefined, rateAvailableAt: undefined };
    })), [patchItems]);

  // Loop intents (deterministic records — no thread). Procurement opens spec /
  // not-available asks and answers records it holds. Answers
  // need no separate action: adding/editing a rate or attaching reference
  // media auto-answers server-side; the composer below is for text answers.
  const handleLoopOpen = useCallback((enquiryId: string, itemIdx: number, kind: LoopKind, text: string, media?: EnquiryItem["media"]) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, loopOpen: { kind, text, media } } as any : it)), [patchItems]);

  const handleLoopAnswer = useCallback((enquiryId: string, itemIdx: number, id: string, text: string, media?: EnquiryItem["media"]) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, loopAnswer: { id, text, media } } as any : it)), [patchItems]);

  const handleLoopWithdraw = useCallback((enquiryId: string, itemIdx: number, id: string) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, loopWithdraw: { id } } as any : it)), [patchItems]);

  const handleAddItemMedia = useCallback((enquiryId: string, itemIdx: number, media: EnquiryItem["media"]) =>
    void patchItems(enquiryId, (items) => items.map((it, i) =>
      i === itemIdx ? { ...it, media: [...(it.media ?? []), ...(media ?? [])] } : it)), [patchItems]);


  // Enquiry Concluded: explicit procurement handoff — enquiry stays Active
  // (quoted) until this is clicked; management sees live rates the whole
  // time via the live predicate, this just marks the enquiry done.
  const handleSubmit = useCallback(async (enquiryId: string) => {
    setSaveError(null);
    try {
      await updateEnquiry(enquiryId, { procurementSubmittedAt: new Date().toISOString() });
      setSelectedId(null);
    } catch (e: any) {
      setSaveError(e?.message || "Conclude failed — please retry.");
    }
  }, [updateEnquiry]);

  // Queue rows ship WITHOUT media bytes (payload size — one row alone is
  // ~2.5MB of embedded photos/video). The modal fetches the open row whole
  // on demand (redacted single-row read, same bytes as the queues) and
  // merges it into the store, so reference media appears the moment it
  // lands. Writes before it arrives are safe: the backend merges stored
  // media on restricted-surface saves.
  // NOTE: hooks — this must stay above the early returns below (a hook
  // after a conditional return crashes React #310 on the loading→loaded
  // transition).
  useEffect(() => {
    if (!selectedId) return;
    let dead = false;
    fetch(`/api/enquiries/${encodeURIComponent(selectedId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (!dead && d?.enquiry) upsertEnquiry(toEnquiry(d.enquiry)); })
      .catch(() => {});
    return () => { dead = true; };
  }, [selectedId, upsertEnquiry]);

  if (!allowed) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center text-sm font-semibold text-zinc-500 dark:text-zinc-400">
        Procurement access only.
      </div>
    );
  }

  if (!loaded) {
    return <div className="flex min-h-[50vh] items-center justify-center text-zinc-500 animate-pulse">Loading queue…</div>;
  }

  const selEnquiry = selectedId ? enquiries.find((e) => e.id === selectedId) ?? null : null;

  // One row per enquiry — the row shows counts only; full item detail
  // (names, specs, attachments, rate forms) lives in the modal.
  const renderEnquiryRows = (list: Enquiry[], mode: "active" | "history") => list.map((e) => {
    const items = e.items ?? [];
    const quoted = items.filter((it) => (it.rates ?? []).length > 0).length;
    const needRatesActive = items.filter(itemNeedsRates).length;
    const flaggedActive = items.filter((it) => isOpenSpecFlag(it) && !(it as any)?.notAvailable && openLoops(it, 'not_available').length === 0).length;
    const isReady = mode === "active" && needRatesActive === 0 && procurementSubmittable(e).ok;
    const needRates = mode === "active"
      ? needRatesActive
      : items.filter((it) => (it.rates ?? []).length > 0 && openLoops(it, 'rates').length === 0).length;
    return (
      <tr
        key={e.id}
        onClick={() => setSelectedId(e.id)}
        className="cursor-pointer transition-colors hover:bg-[var(--bg-input)]/40"
      >
        <td className={tdClass}>
          <span className="text-[11px] font-extrabold text-[var(--color-brand-indigo)] whitespace-nowrap">{enquiryLabel(e)}</span>
          <span className="block text-[11px] text-[var(--text-tertiary)] truncate max-w-[14rem]">{e.title || "Untitled"}</span>
        </td>
        <td className={tdClass}>
          <span className="font-bold text-[var(--text-primary)]">{items.length} item{items.length === 1 ? "" : "s"}</span>

        </td>
        <td className={tdClass}>
          <span className="text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
            {mode === "active" ? (isReady ? `Ready to conclude` : flaggedActive > 0 ? `Awaiting sales fix` : `${needRates} need rates`) : `${needRates} quoted`}
            <span className="text-[var(--text-tertiary)]"> · {quoted}/{items.length} with rates</span>
          </span>
        </td>
        <td className={tdClass}><EnquiryStatus enquiry={e} mode={mode} /></td>
        <td className={tdClass}>
          <span className="text-[11px] text-[var(--text-tertiary)]">{historyDateChip(e.updatedAt ?? e.createdAt) || "—"}</span>
        </td>
      </tr>
    );
  });

  const isEmpty = pending.length === 0 && reqGroups.length === 0 && historyEnquiries.length === 0 && emptyEnquiries.length === 0
    && inbox.open.length === 0 && inbox.resolved.length === 0;

  const enquiryTable = (list: Enquiry[], mode: "active" | "history") => (
    <Table stickyFirst>
      <thead>
        <tr>
          <th className={thClass}>Enquiry</th>
          <th className={thClass}>Items</th>
          <th className={thClass}>Rates</th>
          <th className={thClass}>Status</th>
          <th className={thClass}>Updated</th>
        </tr>
      </thead>
      <tbody>{renderEnquiryRows(list, mode)}</tbody>
    </Table>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold font-heading text-zinc-900 dark:text-white">Sourcing Queue</h1>
        <span className="px-3 py-1 text-xs font-extrabold rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
          {pending.length} enquir{pending.length === 1 ? "y" : "ies"} · {pendingItemsCount} item{pendingItemsCount === 1 ? "" : "s"} pending
        </span>
      </div>
      {saveError && (
        <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-4 py-2.5 text-xs font-bold text-red-500">{saveError}</p>
      )}
      {!aiConfigured && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs font-bold text-amber-600 dark:text-amber-400">
          AI redaction is offline — item specs and vendor rates below are live, but client details are withheld until the AI service recovers.
        </p>
      )}

      {toast && (
        <div className={`fixed bottom-5 right-5 z-50 max-w-sm rounded-2xl border p-4 shadow-2xl animate-scale-up bg-[var(--bg-card)] ${
          toast.kind === "request" ? "border-indigo-500/40" : toast.kind === "loop" ? "border-sky-500/40" : "border-emerald-500/40"
        }`}>
          <div className="flex items-start gap-3">
            <span className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-base ${
              toast.kind === "request" ? "bg-indigo-500/15" : toast.kind === "loop" ? "bg-sky-500/15" : "bg-emerald-500/15"
            }`}>{toast.kind === "request" ? "📩" : toast.kind === "loop" ? "💬" : "✅"}</span>
            <div className="min-w-0 flex-1">
              <p className={`text-xs font-extrabold ${toast.kind === "request" ? "text-indigo-500" : toast.kind === "loop" ? "text-sky-600 dark:text-sky-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                {toast.kind === "request" ? "Management requested more rates" : toast.kind === "loop" ? "New loop update" : "Spec fixed — item reshared"}
              </p>
              <p className="truncate text-sm font-bold text-[var(--text-primary)]">{toast.title}</p>
              <p className="text-[11px] font-semibold text-[var(--color-brand-indigo)]">{toast.label}</p>
              <button type="button" onClick={() => setToast(null)}
                className="mt-2 px-3 py-1.5 rounded-lg text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer border-0 bg-transparent">
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      {isEmpty ? (
        <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-10 text-center">
          <p className="text-lg font-bold text-[var(--text-primary)]">Queue clear 🎉</p>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">Every item has vendor rates. New unrated items will appear here automatically.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div role="tablist" aria-label="Procurement queues"
            className="flex flex-wrap gap-1 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-1.5">
            {tabs.map((t) => {
              const selected = tab === t.id;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={selected}
                  onClick={() => setTabPick(t.id)}
                  className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer border-0 transition-colors ${
                    selected
                      ? "bg-[var(--color-brand-indigo)] text-white shadow"
                      : "bg-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-input)]"
                  }`}>
                  {t.label}
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                    selected ? "bg-white/20 text-white" : "bg-[var(--bg-input)] text-[var(--text-secondary)]"
                  }`}>{t.count}</span>
                </button>
              );
            })}
          </div>

          {tab === "active" && (
            pending.length > 0 ? (
              <section className="space-y-2">
                <div className="flex items-center gap-2 mb-3">
                  <div className="flex-1 relative">
                    <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z" /></svg>
                    <input value={searchQuery} onChange={(e)=> setSearchQuery(e.target.value)} placeholder="Search EST No., enquiry no., client, item, vendor… (all enquiries)" className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-card)] text-xs focus:outline-none focus:border-brand-indigo" />
                    {searchQuery && <button type="button" onClick={clearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-xs">×</button>}
                  </div>
                  {searching ? <span className="text-xs text-[var(--text-secondary)]">Searching…</span>
                    : (searchActive || searchLocal) ? <span className="text-xs text-[var(--text-secondary)]">{pending.length} match{pending.length === 1 ? "" : "es"} across all{hasMore ? " · top 50" : ""}</span> : null}
                </div>
                {enquiryTable(pending, "active")}
              </section>
            ) : (
              <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-10 text-center">
                <p className="text-sm font-bold text-[var(--text-primary)]">No active quoting</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">Every item has vendor rates — new unrated items will land here automatically.</p>
              </div>
            )
          )}

          {emptyEnquiries.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 space-y-2">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
                Enquiries with no items yet ({emptyEnquiries.length})
              </p>
              {emptyEnquiries.map((e) => (
                <div key={e.id} className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span className="font-extrabold text-[var(--color-brand-indigo)]">{enquiryLabel(e)}</span>
                  <span className="font-semibold text-[var(--text-primary)]">{e.title || "Untitled enquiry"}</span>
                  {fmtDate(e.createdAt) && <span className="text-[var(--text-tertiary)]">· {fmtDate(e.createdAt)}</span>}
                  <span className="text-[var(--text-tertiary)]">— waiting on sales to add items</span>
                </div>
              ))}
            </div>
          )}

          {tab === "conversations" && <ThreadInbox desk="procurement" inbox={inbox} onOpenEnquiry={(id) => setSelectedId(id)} />}
          {tab === "history" && (
            historyEnquiries.length > 0 ? (
              <section className="space-y-2">
              <div className="flex items-center gap-2 mb-3">
                <div className="flex-1 relative">
                  <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--text-tertiary)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M10 18a8 8 0 110-16 8 8 0 010 16z" /></svg>
                  <input value={searchQuery} onChange={(e)=> setSearchQuery(e.target.value)} placeholder="Search EST No., enquiry no., client, item, vendor… (all enquiries)" className="w-full pl-8 pr-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-card)] text-xs focus:outline-none focus:border-brand-indigo" />
                  {searchQuery && <button type="button" onClick={clearSearch} className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] text-xs">×</button>}
                </div>
                {searching ? <span className="text-xs text-[var(--text-secondary)]">Searching…</span>
                  : (searchActive || searchLocal) ? <span className="text-xs text-[var(--text-secondary)]">{filteredHistory.length} match{filteredHistory.length === 1 ? "" : "es"} across all{hasMore ? " · top 50" : ""}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <label className="text-[11px] font-semibold text-[var(--text-secondary)]">Sort</label>
                <select value={histSort} onChange={(e) => setHistSort(e.target.value)} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold cursor-pointer">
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
                {(histFrom || histTo || histSort !== "updated_desc") ? (
                  <button type="button" onClick={() => { setHistFrom(""); setHistTo(""); setHistSort("updated_desc"); }} className="text-[11px] font-bold text-[var(--color-brand-indigo)]">Reset</button>
                ) : null}
              </div>
              {enquiryTable(visibleHistory, "history")}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-3 border-t border-[var(--border-card)] mt-3">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">Showing {filteredHistory.length ? (historyPageClamped - 1) * historyPageSize + 1 : 0}–{Math.min(historyPageClamped * historyPageSize, filteredHistory.length)} of {filteredHistory.length} {historyTotalPages > 1 ? `· page ${historyPageClamped} of ${historyTotalPages}` : ""}</span>
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-[var(--text-secondary)]">Show</label>
                  <select value={historyPageSize} onChange={(e) => setHistoryPageSize(Number(e.target.value))} className="px-2 py-1 bg-[var(--bg-input)] border border-[var(--border-card)] rounded-lg text-xs font-semibold cursor-pointer">
                    {PAGE_SIZE_OPTIONS.map(n => <option key={n} value={n}>{n} / page</option>)}
                  </select>
                  <button type="button" disabled={historyPageClamped <= 1} onClick={() => setHistoryPage(historyPageClamped - 1)} className="px-2.5 py-1 rounded-lg border border-[var(--border-card)] text-xs font-bold disabled:opacity-40 cursor-pointer">‹ Prev</button>
                  <button type="button" disabled={historyPageClamped >= historyTotalPages} onClick={() => setHistoryPage(historyPageClamped + 1)} className="px-2.5 py-1 rounded-lg border border-[var(--border-card)] text-xs font-bold disabled:opacity-40 cursor-pointer">Next ›</button>
                </div>
              </div>
              {loadOlder}
              {/* Server history pages newest-first in 100-row cursors off the
                  cached scan; older pages append without disturbing loaded rows. */}
              {historyHasMore && (
                <div className="flex flex-col items-center gap-1 pt-2">
                  <button type="button" onClick={loadMore} className="px-4 py-1.5 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] text-xs font-extrabold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer">
                    Load older history
                  </button>
                </div>
              )}
               </section>
            ) : (
              <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-10 text-center">
                <p className="text-sm font-bold text-[var(--text-primary)]">No procurement history yet</p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">Quoted enquiries will appear here date-wise.</p>
              </div>
            )
          )}

          {reqGroups.length > 0 && (
            <div className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 space-y-3">
              <p className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
                Additional requirements ({reqGroups.reduce((n, g) => n + g.reqs.length, 0)})
              </p>
              {reqGroups.map(({ enquiry: e, reqs }) => (
                <div key={e.id} className="space-y-1.5">
                  <p className="text-xs font-bold text-[var(--text-primary)]">
                    <span className="font-extrabold text-[var(--color-brand-indigo)]">{enquiryLabel(e)}</span>
                    {" · "}{e.title || "Untitled enquiry"}
                    {(e as any).redactedPending && (
                      <span className="ml-2 font-semibold text-zinc-500">· newest requirement processing…</span>
                    )}
                  </p>
                  <ul className="space-y-1.5">
                    {reqs.map((r, i) => {
                      const text = typeof r === "string" ? r : String(r?.text ?? "");
                      const img = typeof r === "string" ? undefined : r?.imageUrl;
                      return (
                        <li key={i} className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] font-medium bg-[var(--bg-input)]/25 p-2.5 rounded-lg border border-[var(--border-card)]/50">
                          {img && (
                            <img src={img} alt="Requirement attachment"
                              className="w-14 h-14 rounded-lg object-cover border border-[var(--border-card)] cursor-zoom-in flex-shrink-0"
                              onClick={() => setLightbox({ images: [img], index: 0 })} loading="lazy" decoding="async" />
                          )}
                          <span className="pt-1 whitespace-pre-wrap">{text}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {selEnquiry && (
        <Modal
          title={`${enquiryLabel(selEnquiry)} · ${selEnquiry.title || "Untitled enquiry"}`}
          subtitle={`${(selEnquiry.items ?? []).length} item${(selEnquiry.items ?? []).length === 1 ? "" : "s"} — vendors, bulk view, flags in one place`}
          onClose={() => setSelectedId(null)}
          wide
        >
          {(selEnquiry as any).redactedPending && (
            <p className="text-[11px] font-semibold text-zinc-500">Details processing — refreshes live.</p>
          )}
          {(() => {
            const submitted = isSubmitted(selEnquiry);
            const lateQuoteEnquiry = selEnquiry.rateStatus === "finalized";
            const freshCount = (selEnquiry.items ?? []).filter(isFreshQuotableItem).length;
            if (submitted && freshCount > 0) {
              return (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {freshCount} item{freshCount === 1 ? "" : "s"} still need{freshCount === 1 ? "s" : ""} quotes — these lines arrived after you concluded, so quote them here; the enquiry reopens and returns to Management for a decision.
                </p>
              );
            }
            if (submitted && !lateQuoteEnquiry) {
              if (hasOpenSalesLoop(selEnquiry as any)) {
                const gate = procurementSubmittable(selEnquiry as any);
                return (
                  <div className="space-y-2">
                    <p className="rounded-xl border border-sky-500/30 bg-sky-500/5 px-3 py-2 text-[11px] font-bold text-sky-600 dark:text-sky-400">
                      Sales follow-up — sales opened a loop. Answer and re-conclude.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/25 px-3 py-2">
                      <button type="button" disabled={!gate.ok} onClick={() => void handleSubmit(selEnquiry.id)} title={gate.ok ? "Mark enquiry as concluded — procurement is done" : gate.reason} className="px-3.5 py-2 bg-brand-indigo text-white font-bold text-xs rounded-xl cursor-pointer border-0 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed">Enquiry Concluded</button>
                      {!gate.ok && <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">{gate.reason} — the enquiry stays in Active until you conclude.</span>}
                    </div>
                  </div>
                );
              }
              // Auto-concluded rows (Zoho declined/accepted/…) name the
              // reason — terminal client decisions need no further quoting.
              const closed = isZohoClosedStatus((selEnquiry as any)?.zohoStatus);
              const accepted = closed && !isZohoCancelledStatus((selEnquiry as any)?.zohoStatus);
              return (
                <p className={`rounded-xl border px-3 py-2 text-[11px] font-bold ${closed ? "border-zinc-500/30 bg-zinc-500/5 text-[var(--text-secondary)]" : "border-emerald-500/30 bg-emerald-500/5 text-emerald-600 dark:text-emerald-400"}`}>
                  {accepted
                    ? `Auto-concluded — Zoho estimate ${String((selEnquiry as any)?.zohoStatus ?? 'accepted')} (order won). No further quoting needed.`
                    : closed
                      ? `Auto-concluded — Zoho estimate ${String((selEnquiry as any)?.zohoStatus ?? 'declined')} (requirement cancelled client-side). No further quoting needed.`
                      : "Enquiry Concluded — vendor rates locked. Management sees the live quotes already; late quotes reopen via a management rate request."}
                </p>
              );
            }
            if (submitted && lateQuoteEnquiry) {
              return (
                <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  Finalized — new vendor quotes are welcome here; decided rates stay until management revises.
                </p>
              );
            }
            const gate = procurementSubmittable(selEnquiry);
            // Closed requirement (terminal Zoho state): no conclude click
            // needed — it is already out of Active (auto-conclude stamps the
            // handoff in the background).
            if (isZohoClosedStatus((selEnquiry as any)?.zohoStatus)) {
              const accepted = !isZohoCancelledStatus((selEnquiry as any)?.zohoStatus);
              return (
                <p className="rounded-xl border border-zinc-500/30 bg-zinc-500/5 px-3 py-2 text-[11px] font-bold text-[var(--text-secondary)]">
                  {accepted
                    ? `Auto-concluded — Zoho estimate ${String((selEnquiry as any)?.zohoStatus ?? 'accepted')} (order won). No further quoting needed.`
                    : `Auto-concluded — Zoho estimate ${String((selEnquiry as any)?.zohoStatus ?? 'declined')} (requirement cancelled client-side). No further quoting needed.`}
                </p>
              );
            }
            return (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/25 px-3 py-2">
                <button
                  type="button"
                  disabled={!gate.ok}
                  onClick={() => void handleSubmit(selEnquiry.id)}
                  title={gate.ok ? "Mark enquiry as concluded — procurement is done" : gate.reason}
                  className="px-3.5 py-2 bg-brand-indigo text-white font-bold text-xs rounded-xl cursor-pointer border-0 hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  Enquiry Concluded
                </button>
                {!gate.ok && (
                  <span className="text-[11px] font-semibold text-[var(--text-tertiary)]">{gate.reason} — the enquiry stays in Active (and management sees live rates) until you conclude.</span>
                )}
              </div>
            );
          })()}
          <EnquiryThreadsProvider desk="procurement" enquiryId={selEnquiry.id}>
          <div className="space-y-2.5">
            {(() => {
              const submitted = isSubmitted(selEnquiry);
              const lateQuoteEnquiry = selEnquiry.rateStatus === "finalized";
              const all = selEnquiry.items ?? [];
              // Bypassed lines (rate available / not available / internal)
              // need no quoting — but their rates AND loops stay visible
              // read-only below, so sales conversation never vanishes.
              const isBypass = (it: EnquiryItem) => it.rateAvailable || (it as any).internalRates || (it as any).notAvailable;
              const hidden = all.map((it, idx) => ({ it, idx })).filter(({ it }) => isBypass(it));
              const visible = all.map((it, idx) => ({ it, idx })).filter(({ it }) => !isBypass(it));
              const bypassCard = ({ it: item, idx: itemIdx }: { it: EnquiryItem; idx: number }) => (
                <ProcurementItemCard
                  key={itemIdx}
                  item={item}
                  itemIdx={itemIdx}
                  lateQuote={false}
                  onAddRate={(rate) => handleAddRate(selEnquiry.id, itemIdx, rate)}
                  onEditRate={(ri, rate) => handleEditRate(selEnquiry.id, itemIdx, ri, rate)}
                  onLoopOpen={(kind, text, media) => handleLoopOpen(selEnquiry.id, itemIdx, kind, text, media)}
                  onLoopAnswer={(id, text, media) => handleLoopAnswer(selEnquiry.id, itemIdx, id, text, media)}
                  onLoopWithdraw={(id) => handleLoopWithdraw(selEnquiry.id, itemIdx, id)}
                  onOpenLightbox={handleOpenLightbox}
                  onAddItemMedia={(media) => handleAddItemMedia(selEnquiry.id, itemIdx, media)}
                  onReferPriceList={!submitted ? (refer) => handleReferPriceList(selEnquiry.id, itemIdx, refer) : undefined}
                  readOnly
                />
              );
              return (
                <>
                  {visible.length === 0 && hidden.length === 0 ? (
                    <p className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/25 px-3 py-2 text-xs font-semibold text-[var(--text-secondary)]">
                      No items on this enquiry yet — sales adds them from the tracker.
                    </p>
                  ) : (
                    visible.map(({ it: item, idx: itemIdx }) => (
                      <ProcurementItemCard
                        key={itemIdx}
                        item={item}
                        itemIdx={itemIdx}
                        lateQuote={lateQuoteEnquiry}
                        onAddRate={(rate) => handleAddRate(selEnquiry.id, itemIdx, rate)}
                        onEditRate={(ri, rate) => handleEditRate(selEnquiry.id, itemIdx, ri, rate)}
                        onLoopOpen={(kind, text, media) => handleLoopOpen(selEnquiry.id, itemIdx, kind, text, media)}
                        onLoopAnswer={(id, text, media) => handleLoopAnswer(selEnquiry.id, itemIdx, id, text, media)}
                        onLoopWithdraw={(id) => handleLoopWithdraw(selEnquiry.id, itemIdx, id)}
                        onOpenLightbox={handleOpenLightbox}
                        onAddItemMedia={(media) => handleAddItemMedia(selEnquiry.id, itemIdx, media)}
                        onRemoveRate={(ri) => handleRemoveRate(selEnquiry.id, itemIdx, ri)}
                        onRequestManagementRate={() => handleRequestManagementRate(selEnquiry.id, itemIdx)}
                        onReferPriceList={(!submitted || isFreshQuotableItem(item)) ? (refer) => handleReferPriceList(selEnquiry.id, itemIdx, refer) : undefined}
                        readOnly={!!(item as any).notAvailable || openLoops(item, 'not_available').length > 0}
                      />
                    ))
                  )}
                  {/* Bypassed lines stay VISIBLE, read-only, marked Decided
                      (founder ask 2026-12-17) — no collapsed "already priced" fold. */}
                  {hidden.map(bypassCard)}
                </>
              );
            })()}
            <ProcurementThread
              enquiryId={selEnquiry.id}
              comments={comments}
              currentAgentId={String(currentAgent?.id ?? "")}
              onAddComment={(c) => void addComment(c)}
            />
          </div>
          </EnquiryThreadsProvider>
        </Modal>
      )}

      {lightbox && (
        <Lightbox
          images={lightbox.images}
          initialIndex={lightbox.index}
          image={null}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  );
}
