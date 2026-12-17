"use client";

// Enquiries that carry an open query but are not in any loaded queue bucket
// (bug 2026-12-17: open Sales queries sat on SENT enquiries the queue payload
// does not include). Fetches just those rows by id; refetches when the set of
// ids changes. Shared by Management Review and the Sales Lead Engine Queries
// lens (moved out of management-review/ 2026-12-17).
import { useEffect, useMemo, useState } from "react";
import type { Enquiry } from "@/types";
import { api } from "@/api/client";
import { toEnquiry } from "@/enquiry/normalize";

export function useQueriedEnquiries(threadEnquiryIds: string[], known: ReadonlySet<string>, rev: string): Enquiry[] {
  const missing = useMemo(
    () => [...new Set(threadEnquiryIds)].filter((id) => !known.has(id)).sort(),
    [threadEnquiryIds, known],
  );
  const key = missing.join(",");
  const [rows, setRows] = useState<Enquiry[]>([]);
  useEffect(() => {
    if (missing.length === 0) { setRows([]); return; }
    let dead = false;
    Promise.all(missing.map((id) =>
      api.get<{ enquiry?: unknown }>(`/enquiries/${encodeURIComponent(id)}`)
        .then((d) => (d?.enquiry ? toEnquiry(d.enquiry as any) : null))
        .catch(() => null),
    )).then((list) => { if (!dead) setRows(list.filter((e): e is Enquiry => !!e)); });
    return () => { dead = true; };
    // `rev` re-pulls after a thread write so answered items repaint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, rev]);
  return rows;
}