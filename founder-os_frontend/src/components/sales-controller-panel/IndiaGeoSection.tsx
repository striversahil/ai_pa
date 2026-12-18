"use client";

// IndiaGeoSection — Sales Controller textarea for the complete India
// state → city_hub + pincode_range + region JSON. Saving replaces the stored
// geography catalog, recomputes client regions and refreshes location pickers.
import { useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { TELECALLING_EVENTS } from "./helpers";
import { fetchSalesGeography, saveSalesGeography, type GeographySaveResult } from "@/sales/regions";
import { previewGeographyJson, type GeographyPreview } from "@/sales/geography-preview";
import { clearLocationOptionCaches } from "@/master-data/useLocationOptions";

const ZONE_LABEL: Record<string, string> = { R1: "North", R2: "Central", R3: "East", R4: "West & South" };

export default function IndiaGeoSection() {
  const geo = useLiveQuery(fetchSalesGeography, { events: TELECALLING_EVENTS, pollMs: 60000 });
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<GeographyPreview | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<GeographySaveResult | null>(null);

  const report = saved?.report ?? geo.data?.report;

  const runPreview = () => {
    setError(null);
    setSaved(null);
    const next = previewGeographyJson(text);
    setPreview(next);
    if (!next.ok) setError(next.errors[0] ?? "Fix the JSON before saving");
  };

  const save = async () => {
    setConfirmOpen(false);
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const out = await saveSalesGeography(text, true);
      setSaved(out);
      setPreview(null);
      clearLocationOptionCaches();
      geo.refresh();
    } catch (e: any) {
      setError(e?.message ?? "Could not save the geography map");
    } finally {
      setBusy(false);
    }
  };

  const canSave = !!text.trim() && !!preview?.ok && !busy;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-bold">India state · city · pincode map</h4>
          <p className="mt-0.5 max-w-3xl text-[11px] text-zinc-500">
            Paste the complete geography JSON (state → city_hub, pincode_range, region). State uniqueness among regions is calculated on the server; unique states resolve region from state, shared states use city or pincode. Saving applies region changes to existing clients.
          </p>
        </div>
        {!!report && (
          <div className="rounded-lg bg-zinc-100 px-2.5 py-1.5 text-right text-[10px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-300">
            <div className="font-bold text-zinc-800 dark:text-zinc-100">{report.stateCount} states · {report.cityCount} cities · {report.pincodeCount} pincodes</div>
            <div>{report.uniqueStates} unique · {report.sharedStates.length} shared{geo.data?.updatedAt ? ` · saved ${geo.data.updatedAt.slice(0, 16).replace("T", " ")}` : ""}</div>
          </div>
        )}
      </div>

      {!!geo.data?.report.sharedStates.length && (
        <p className="mt-2 text-[10px] text-zinc-500">
          Shared states: {geo.data.report.sharedStates.map((s) => `${s.state} (${s.zones.join(" + ")})`).join(" · ")}
        </p>
      )}

      <textarea
        value={text}
        onChange={(e) => { setText(e.target.value); setPreview(null); setError(null); setSaved(null); }}
        rows={12}
        spellCheck={false}
        placeholder='[{"state":"Delhi","payload":[{"city_hub":{"name":"Central Delhi","latitude":28.64,"longitude":77.24},"pincode_range":["110001"],"region":"North"}]}]'
        className="mt-3 w-full rounded-xl border border-zinc-300 bg-zinc-50 p-3 font-mono text-[11px] leading-relaxed outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900"
      />

      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" onClick={runPreview} disabled={busy || !text.trim()}
          className="rounded-lg bg-zinc-200 px-3 py-1.5 text-[11px] font-bold text-zinc-700 hover:bg-zinc-300 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-200">
          Validate &amp; preview
        </button>
        <button type="button" onClick={() => setConfirmOpen(true)} disabled={!canSave}
          className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50">
          {busy ? "Saving…" : "Save geography map"}
        </button>
        {!!text && (
          <button type="button" onClick={() => { setText(""); setPreview(null); setError(null); setSaved(null); }} disabled={busy}
            className="text-[11px] font-semibold text-zinc-500 hover:text-zinc-700 disabled:opacity-50">
            Clear
          </button>
        )}
      </div>

      {error && <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      {saved && (
        <p className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
          Saved {saved.report.stateCount} states · {saved.report.cityCount} cities · {saved.report.pincodeCount} pincodes.
          {saved.recomputed ? ` Re-derived ${saved.recomputed.customers} client region(s).` : ""}
        </p>
      )}

      {preview && (
        <div className="mt-2 space-y-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
          <p className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
            Preview: {preview.stateCount} states · {preview.cityCount} cities · {preview.pincodeCount} pincodes · {preview.uniqueStates} unique states
          </p>
          {preview.sharedStates.length > 0 && (
            <p className="text-[10px] text-zinc-600 dark:text-zinc-300">
              Shared states: {preview.sharedStates.map((s) => `${s.state} (${s.zones.join(" + ")})`).join(" · ")}
            </p>
          )}
          {preview.flagMismatches.length > 0 && (
            <p className="text-[10px] font-semibold text-amber-600 dark:text-amber-300">
              {preview.flagMismatches.length} pasted is_unique_among_region value(s) differ from the computed uniqueness — the computed value will be stored.
            </p>
          )}
          {preview.errors.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-[10px] text-rose-600 dark:text-rose-400">
              {preview.errors.slice(0, 8).map((msg) => <li key={msg}>{msg}</li>)}
            </ul>
          )}
          {preview.ok && (
            <details className="text-[10px] text-zinc-600 dark:text-zinc-300">
              <summary className="cursor-pointer font-semibold">State region summary ({preview.summary.length})</summary>
              <div className="mt-1 max-h-40 overflow-y-auto font-mono">
                {preview.summary.map((line) => <div key={line}>{line}</div>)}
              </div>
            </details>
          )}
        </div>
      )}

      {!!geo.data?.states.length && (
        <details className="mt-3 text-[10px] text-zinc-500">
          <summary className="cursor-pointer font-semibold text-zinc-600 dark:text-zinc-300">
            Saved catalog — {geo.data.states.length} states
          </summary>
          <div className="mt-1 max-h-48 overflow-y-auto">
            {geo.data.states.map((s) => (
              <div key={s.stateKey} className="flex justify-between gap-2 border-b border-zinc-100 py-0.5 dark:border-zinc-800">
                <span className="truncate">{s.state}</span>
                <span className="shrink-0 text-zinc-400">
                  {s.regions.map((c) => ZONE_LABEL[c] ?? c).join(" + ")} · {s.cityCount} cities · {s.pincodeCount} pins
                </span>
              </div>
            ))}
          </div>
        </details>
      )}

      {!!geo.error && !geo.loading && (
        <p className="mt-2 text-[11px] font-semibold text-rose-500">
          Geography catalog failed to load — {String((geo.error as any)?.message ?? geo.error)}
        </p>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Save the India geography map?"
        confirmLabel="Confirm and save"
        busy={busy}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void save()}
        message={`This replaces the stored geography catalog (${preview?.stateCount ?? 0} states, ${preview?.cityCount ?? 0} cities, ${preview?.pincodeCount ?? 0} pincodes) and re-derives regions for existing clients.`}
      />
    </section>
  );
}
