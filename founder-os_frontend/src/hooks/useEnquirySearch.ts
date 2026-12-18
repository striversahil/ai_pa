"use client";

// Database-wide enquiry search for list screens (Sales Lead Engine, 2026-12-17;
// same contract as the Management Review search box). From 2 characters the
// whole Enquiry table is searched (`GET /api/enquiries?q=`, top 50), debounced
// 250 ms. Late answers for an older query are dropped. The caller merges these
// rows with its own instant local matches.
import { useEffect, useRef, useState } from "react";
import type { Enquiry } from "@/types";
import { api } from "@/api/client";
import { toEnquiry } from "@/enquiry/normalize";

export interface EnquirySearch {
  rows: Enquiry[];
  /** A database search is in flight for the current text. */
  searching: boolean;
  /** The database answered for the current text. */
  done: boolean;
  /** The database had more than the 50 rows returned. */
  capped: boolean;
}

export interface EnquirySearchFilters {
  agentId?: string;
  source?: string;
}

export function useEnquirySearch(query: string, filters?: EnquirySearchFilters): EnquirySearch {
  const q = query.trim().slice(0, 40);
  const agentId = filters?.agentId && filters.agentId !== "all" ? filters.agentId : "";
  const source = filters?.source && filters.source !== "all" ? filters.source : "";
  const [state, setState] = useState<EnquirySearch>({ rows: [], searching: false, done: false, capped: false });
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current;
    if (q.length < 2) { setState({ rows: [], searching: false, done: false, capped: false }); return; }
    setState({ rows: [], searching: true, done: false, capped: false });
    const t = setTimeout(() => {
      const params = new URLSearchParams({ q, limit: "50" });
      if (agentId) params.set("agentId", agentId);
      if (source) params.set("source", source);
      api.get<{ enquiries?: unknown[]; hasMore?: boolean }>(`/enquiries?${params.toString()}`)
        .then((d) => {
          if (seq.current !== mine) return;
          const rows = (Array.isArray(d?.enquiries) ? d.enquiries : []).map((e) => toEnquiry(e as any));
          setState({ rows, searching: false, done: true, capped: d?.hasMore === true });
        })
        .catch(() => { if (seq.current === mine) setState({ rows: [], searching: false, done: true, capped: false }); });
    }, 250);
    return () => clearTimeout(t);
  }, [q, agentId, source]);
  return state;
}
