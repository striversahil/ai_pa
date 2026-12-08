// client-link/hooks.ts — data hooks for the account picker + approval list.
import { useCallback, useEffect, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { getTypeBases } from "@/master-data/api";
import { fetchAccountRequests, fetchEnquiryLink, searchClients, type AccountRequest, type ClientSearchHit, type LinkState } from "./api";

/** Debounced Customer Master search (≥2 chars). */
export function useClientSearch(q: string): { hits: ClientSearchHit[]; loading: boolean } {
  const [hits, setHits] = useState<ClientSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); setLoading(false); return; }
    let alive = true;
    setLoading(true);
    const t = setTimeout(() => {
      searchClients(term)
        .then((r) => alive && setHits(r.hits ?? []))
        .catch(() => alive && setHits([]))
        .finally(() => alive && setLoading(false));
    }, 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  return { hits, loading };
}

/** The live client types (for a new-account request and its approval). */
export function useClientTypes(): string[] {
  const [types, setTypes] = useState<string[]>([]);
  useEffect(() => {
    let alive = true;
    getTypeBases().then((b) => alive && setTypes(b.map((x) => x.base))).catch(() => alive && setTypes([]));
    return () => { alive = false; };
  }, []);
  return types;
}

/** An existing enquiry's link + latest request (edit form). */
export function useEnquiryLink(id: string | null): { state: LinkState | null; reload: () => void } {
  const [state, setState] = useState<LinkState | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!id) { setState(null); return; }
    let alive = true;
    fetchEnquiryLink(id).then((s) => alive && setState(s)).catch(() => alive && setState(null));
    return () => { alive = false; };
  }, [id, tick]);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { state, reload };
}

/** Pending new-account requests the viewer may decide (live on master-data writes). */
export function useAccountRequests(enabled: boolean) {
  return useLiveQuery<{ requests: AccountRequest[] } | null>(
    async () => (enabled ? fetchAccountRequests("pending") : null),
    { events: ["master-data"], deps: [enabled] },
  );
}
