"use client";

// ops/useOps.ts — the console's data hooks.
//
// One fetch per surface, live-refreshed on the `ops.queue` hint the dispatcher
// broadcasts when a new unmatched row lands, plus a slow poll as the Pages
// safety net (the same reason the notification store polls).
import { useCallback, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { PAGE_SIZE } from "@/lib/paging";
import { fetchRecorded, fetchCoverage, fetchOpsWork, fetchRecipients, fetchRules, fetchUnclassified } from "./api";

const POLL_MS = 30_000;

export function useRecorded() {
  const [filters, setFilters] = useState({ page: 1, q: "", kind: "", until: 0 });
  const { page, q, kind, until } = filters;
  const query = useLiveQuery(() => fetchRecorded(page, PAGE_SIZE, q, kind, until), {
    events: ["ops.queue", "data-changed"], deps: [page, q, kind, until], pollMs: POLL_MS,
  });
  const search = (q: string, kind: string) => setFilters({ page: 1, q, kind, until: 0 });
  const setPage = (next: number) => setFilters({ ...filters, page: next, until: next === 1 ? 0 : query.data?.head ?? until });
  return { ...query, q, kind, search, setPage };
}

export function useUnclassified(sort: "count" | "recent" = "count") {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const query = useLiveQuery(() => fetchUnclassified({ page, limit: PAGE_SIZE, q, sort }), {
    events: ["ops.queue", "data-changed"],
    deps: [page, q, sort],
    pollMs: POLL_MS,
  });
  const search = useCallback((next: string) => {
    setPage(1);
    setQ(next);
  }, []);
  return { ...query, page, setPage, q, search };
}

export function useCoverage() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const query = useLiveQuery(() => fetchCoverage({ page, limit: PAGE_SIZE, q }), {
    events: ["ops.queue", "data-changed"],
    deps: [page, q],
    pollMs: POLL_MS,
  });
  const search = useCallback((next: string) => {
    setPage(1);
    setQ(next);
  }, []);
  return { ...query, page, setPage, q, search };
}

export function useRules() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const query = useLiveQuery(() => fetchRules({ page, limit: PAGE_SIZE, q }), {
    events: ["data-changed"],
    deps: [page, q],
    pollMs: POLL_MS,
  });
  const search = useCallback((next: string) => {
    setPage(1);
    setQ(next);
  }, []);
  return { ...query, page, setPage, q, search };
}

/** HR employees as notify recipients (the HR employee key is the inbox id). */
export function useRecipients() {
  return useLiveQuery(fetchRecipients, { events: [], deps: [] });
}

/** Live work + needs-assignment for management (§12.3, P3-6). */
export function useOpsWork() {
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const query = useLiveQuery(() => fetchOpsWork({ page, limit: PAGE_SIZE, q }), {
    events: ["tasks", "data-changed"],
    deps: [page, q],
    pollMs: POLL_MS,
  });
  const search = useCallback((next: string) => {
    setPage(1);
    setQ(next);
  }, []);
  return { ...query, page, setPage, q, search };
}