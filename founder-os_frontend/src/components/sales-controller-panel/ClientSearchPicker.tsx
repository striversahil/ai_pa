"use client";

// ClientSearchPicker — shared active Customer Master picker for Sales
// Controller estimate mapping. Region is always derived from the client's
// district/state on the server; this component only picks the client.
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { useClientSearch } from "@/client-link/hooks";
import type { ClientSearchHit } from "@/client-link/api";

export default function ClientSearchPicker({
  value, onChange, onCreate, disabled, placeholder = "Search active Customer Master client…",
}: {
  value: ClientSearchHit | null;
  onChange: (hit: ClientSearchHit | null) => void;
  onCreate?: () => void;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [q, setQ] = useState("");
  const { hits, loading } = useClientSearch(value ? "" : q);

  if (value) {
    return (
      <div className="flex min-w-[220px] max-w-[360px] items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 px-2.5 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">{value.name}</p>
          <p className="truncate text-[10px] text-zinc-500 dark:text-zinc-400">
            {[value.district, value.state, value.type].filter(Boolean).join(" · ")}
            {" · "}
            <span className="font-bold text-emerald-700 dark:text-emerald-400">{value.region || "No region"}</span>
          </p>
        </div>
        <button type="button" disabled={disabled} onClick={() => onChange(null)}
          className="shrink-0 text-[10px] font-bold text-indigo-600 disabled:opacity-50 dark:text-indigo-400">
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="min-w-[220px] max-w-[360px] space-y-1">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          disabled={disabled}
          placeholder={placeholder}
          className="w-full rounded-lg border border-zinc-300 bg-white py-1.5 pl-8 pr-2 text-xs outline-none focus:border-indigo-500 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-950"
        />
      </div>
      {q.trim().length >= 2 && (
        <div className="max-h-48 overflow-y-auto rounded-lg border border-zinc-200 bg-white divide-y divide-zinc-100 dark:border-zinc-800 dark:bg-zinc-950 dark:divide-zinc-800">
          {loading && hits.length === 0 && <p className="px-2 py-1.5 text-[10px] text-zinc-500">Searching…</p>}
          {!loading && hits.length === 0 && <p className="px-2 py-1.5 text-[10px] text-zinc-500">No active client matches “{q.trim()}”.</p>}
          {hits.map((h) => {
            const mapped = Boolean(h.region);
            return (
              <button
                key={h.id}
                type="button"
                disabled={!mapped}
                onClick={() => { onChange(h); setQ(""); }}
                title={mapped ? `Map to ${h.name} · ${h.region}` : "This client's district is not mapped to a region — fix its district in Customer Master first"}
                className="block w-full px-2.5 py-1.5 text-left hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-60 dark:hover:bg-zinc-900"
              >
                <span className="block truncate text-xs font-semibold text-zinc-900 dark:text-zinc-100">{h.name}</span>
                <span className="block truncate text-[10px] text-zinc-500 dark:text-zinc-400">
                  {[h.district, h.state, h.type].filter(Boolean).join(" · ")}
                  {" · "}
                  {mapped ? <b className="text-emerald-700 dark:text-emerald-400">{h.region}</b> : <span className="text-rose-500">district not mapped</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {onCreate && (
        <button type="button" disabled={disabled} onClick={onCreate}
          className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 disabled:opacity-50 dark:text-indigo-400">
          <Plus className="h-3 w-3" /> Create client first (district required)
        </button>
      )}
    </div>
  );
}
