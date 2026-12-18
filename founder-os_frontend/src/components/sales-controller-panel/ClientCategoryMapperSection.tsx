"use client";

// ClientCategoryMapperSection — the ONE small Sales Controller section that
// bifurcates every client type into End consumer or Reseller. Classification
// is by client type only (no per-client queue). Changes save immediately and
// are audited.
import { useState } from "react";
import { Users } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { getTypeBases } from "@/master-data/api";
import { api } from "@/api/client";

function fmtNum(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(n);
}

export default function ClientCategoryMapperSection({ refreshAll }: { refreshAll: () => void }) {
  const bases = useLiveQuery(getTypeBases, { events: ["master-data", "telecalling"], pollMs: 60000 });
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (typeBase: string, segment: "consumer" | "reseller" | "") => {
    setSaving(typeBase);
    setError(null);
    try {
      await api.put("/telecalling/client-type-rules", { typeBase, segment });
      bases.refresh();
      refreshAll();
    } catch (e: any) {
      setError(e?.message ?? "Could not save the client category");
    } finally {
      setSaving(null);
    }
  };

  const rows = bases.data ?? [];
  return (
    <section className="rounded-xl border border-zinc-200 bg-zinc-50 p-4 dark:border-zinc-800 dark:bg-zinc-900">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold">
            <Users className="h-4 w-4 text-indigo-500" />
            Client type categories — end consumer / reseller
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
            Every client type is classified here; no individual-client marking. If a client carries
            multiple types, Reseller takes precedence over End consumer.
          </p>
        </div>
        <span className="text-[10px] text-zinc-500">Saves immediately · audited</span>
      </div>

      {error && (
        <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>
      )}

      {bases.loading && rows.length === 0 ? (
        <p className="mt-2 text-[11px] text-zinc-500">Loading client types…</p>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-[11px] text-zinc-500">No client types found — create one in Customer types below.</p>
      ) : (
        <div className="mt-2 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
          {rows.map((t) => (
            <div key={t.base} className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 dark:border-zinc-800 dark:bg-zinc-950">
              <span className="min-w-0 truncate text-xs font-semibold">
                {t.base || "Unspecified"}
                <span className="ml-1 font-mono text-[10px] font-normal text-zinc-500">{fmtNum(t.count)}</span>
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  disabled={saving === t.base}
                  onClick={() => void save(t.base, "consumer")}
                  title="Map this client type to End consumer"
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold disabled:opacity-50 ${t.segment === "consumer" ? "border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "border-zinc-200 text-zinc-500 hover:border-emerald-400 dark:border-zinc-700"}`}
                >
                  End consumer
                </button>
                <button
                  type="button"
                  disabled={saving === t.base}
                  onClick={() => void save(t.base, "reseller")}
                  title="Map this client type to Reseller"
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold disabled:opacity-50 ${t.segment === "reseller" ? "border-violet-500 bg-violet-500/15 text-violet-700 dark:text-violet-300" : "border-zinc-200 text-zinc-500 hover:border-violet-400 dark:border-zinc-700"}`}
                >
                  Reseller
                </button>
                {t.segment && (
                  <button
                    type="button"
                    disabled={saving === t.base}
                    onClick={() => void save(t.base, "")}
                    title="Clear category"
                    className="px-1 text-[10px] text-zinc-400 hover:text-rose-500 disabled:opacity-50"
                  >
                    ×
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
