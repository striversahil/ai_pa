"use client";

// ExportModal — the root-only Customer Master download picker.
//
// The server owns the field registry (GET /export/fields); this modal only
// collects format + selected keys. The default selection is exactly the
// historical 22-column download, and extra depth (location detail, notes,
// business history, outstanding, additional information) is opt-in per field.
import { useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { downloadCustomers, getExportFields } from "@/master-data/api";
import type { ExportFieldGroup, ExportFieldOptions } from "@/master-data/types";
import { GhostButton, Modal, PrimaryButton } from "./ui";

type Format = "csv" | "json" | "tsv";

const FORMATS: Array<{ key: Format; label: string; hint: string }> = [
  { key: "csv", label: "CSV", hint: "Spreadsheet" },
  { key: "json", label: "JSON", hint: "Structured" },
  { key: "tsv", label: "TSV", hint: "Tab-separated" },
];

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function ExportModal({
  open, onClose, params,
}: {
  open: boolean;
  onClose: () => void;
  params: Record<string, string | number | undefined>;
}) {
  const [options, setOptions] = useState<ExportFieldOptions | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [format, setFormat] = useState<Format>("csv");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || options) return;
    let alive = true;
    setLoading(true);
    getExportFields()
      .then((next) => {
        if (!alive) return;
        setOptions(next);
        setSelected(new Set(next.defaultKeys));
      })
      .catch((e) => { if (alive) setError(e instanceof Error ? e.message : "Could not load the export fields"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [open, options]);

  // The historical 22 fields keep their historical column order even after a
  // reset (the registry groups them differently); extra depth appends after
  // them in registry order. This is what makes the default download identical
  // to the pre-picker output.
  const orderedKeys = useMemo(() => {
    if (!options) return [];
    const all = options.groups.flatMap((group) => group.fields.map((field) => field.key));
    const defaults = new Set(options.defaultKeys);
    return [
      ...options.defaultKeys.filter((key) => selected.has(key)),
      ...all.filter((key) => !defaults.has(key) && selected.has(key)),
    ];
  }, [options, selected]);

  const toggle = (key: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (group: ExportFieldGroup, on: boolean) => {
    setSelected((current) => {
      const next = new Set(current);
      for (const field of group.fields) {
        if (on) next.add(field.key);
        else next.delete(field.key);
      }
      return next;
    });
  };

  const reset = () => {
    if (!options) return;
    setSelected(new Set(options.defaultKeys));
    setError(null);
  };

  const download = async () => {
    if (orderedKeys.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const { blob, filename } = await downloadCustomers(params, format, orderedKeys);
      saveBlob(blob, filename);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not export");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Export Customer Master"
      subtitle="Pick the fields and depth. The default selection is the existing download."
      wide
      dismissable={!busy}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {orderedKeys.length} of {options?.groups.flatMap((group) => group.fields).length ?? 0} fields · every row the filters match
          </span>
          <div className="flex items-center gap-2">
            <GhostButton onClick={reset} disabled={!options || busy}>Reset to default</GhostButton>
            <PrimaryButton onClick={() => void download()} disabled={!options || busy || orderedKeys.length === 0}>
              <span className="inline-flex items-center gap-1.5">
                <Download className="h-3.5 w-3.5" />
                {busy ? "Exporting…" : "Download " + format.toUpperCase()}
              </span>
            </PrimaryButton>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        <div>
          <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Format</p>
          <div className="flex flex-wrap gap-1.5">
            {FORMATS.map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={() => setFormat(entry.key)}
                aria-pressed={format === entry.key}
                className={
                  "rounded-lg border px-3 py-1.5 text-left transition-colors " +
                  (format === entry.key
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800")
                }
              >
                <span className="block text-xs font-semibold">{entry.label}</span>
                <span className={"block text-[10px] " + (format === entry.key ? "text-indigo-100" : "text-zinc-400")}>{entry.hint}</span>
              </button>
            ))}
          </div>
        </div>

        {loading && <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading fields…</p>}
        {error && (
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>
        )}

        <div className="space-y-2.5">
          {options?.groups.map((group) => {
            const all = group.fields.every((field) => selected.has(field.key));
            const some = !all && group.fields.some((field) => selected.has(field.key));
            return (
              <section key={group.key} className="rounded-xl border border-zinc-200 dark:border-zinc-800">
                <header className="flex items-center justify-between gap-3 border-b border-zinc-100 px-3 py-2 dark:border-zinc-800">
                  <label className="flex min-w-0 cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={all}
                      onChange={() => toggleGroup(group, !all)}
                      className="h-3.5 w-3.5 accent-indigo-600"
                    />
                    <span className="min-w-0">
                      <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-100">{group.label}</span>
                      <span className="block text-[10px] text-zinc-500 dark:text-zinc-400">{group.hint}</span>
                    </span>
                  </label>
                  <span className="shrink-0 text-[10px] font-medium tabular-nums text-zinc-400">
                    {some ? group.fields.filter((field) => selected.has(field.key)).length + "/" : ""}{group.fields.length}
                  </span>
                </header>
                <div className="grid grid-cols-1 gap-x-4 gap-y-1 px-3 py-2 sm:grid-cols-2">
                  {group.fields.map((field) => (
                    <label key={field.key} className="flex cursor-pointer items-center gap-2 py-0.5 text-[11px] text-zinc-700 dark:text-zinc-300">
                      <input
                        type="checkbox"
                        checked={selected.has(field.key)}
                        onChange={() => toggle(field.key)}
                        className="h-3.5 w-3.5 accent-indigo-600"
                      />
                      <span className="min-w-0 truncate">{field.label}</span>
                      {field.defaults && (
                        <span className="ml-auto shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">default</span>
                      )}
                    </label>
                  ))}
                </div>
              </section>
            );
          })}
        </div>

        <p className="text-[10px] text-zinc-400 dark:text-zinc-500">
          Business history, outstanding and additional information are read-only reads from their own stores; exporting never changes them.
        </p>
      </div>
    </Modal>
  );
}
