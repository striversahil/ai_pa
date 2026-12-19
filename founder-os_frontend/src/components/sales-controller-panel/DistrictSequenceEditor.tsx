"use client";

// DistrictSequenceEditor — Sales Head drag/drop ordering of districts per
// Sales region. A district belongs to ONE region; dragging across moves it.
// Saving requires TWO explicit confirmations; only then does the API persist
// the order, re-derive client regions and refresh the field staff route order.
import { useMemo, useState } from "react";
import { GripVertical, X } from "lucide-react";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { REGION_CODES, saveDistrictSequence, type SalesRegionsData } from "@/sales/regions";

type Lists = Record<string, string[]>;

function cloneLists(data: SalesRegionsData): Lists {
  const out: Lists = {};
  for (const code of REGION_CODES) out[code] = [...(data.regions.find((r) => r.code === code)?.districts ?? [])];
  return out;
}

function flatten(lists: Lists): string[] {
  return REGION_CODES.flatMap((code) => lists[code] ?? []);
}

export default function DistrictSequenceEditor({
  data, onChanged, onClose,
}: {
  data: SalesRegionsData;
  onChanged: () => void;
  onClose: () => void;
}) {
  const initial = useMemo(() => cloneLists(data), [data]);
  const [lists, setLists] = useState<Lists>(initial);
  const [dragging, setDragging] = useState<{ district: string; from: string } | null>(null);
  const [stage, setStage] = useState<0 | 1 | 2>(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const pool = useMemo(() => {
    const present = new Set(flatten(lists).map((d) => d.toLowerCase()));
    return [...new Set(data.districtPool ?? [])].filter((d) => !present.has(d.toLowerCase()));
  }, [data.districtPool, lists]);

  const dirty = JSON.stringify(lists) !== JSON.stringify(initial);
  const moved = useMemo(() => {
    const before = new Map<string, string>();
    for (const code of REGION_CODES) for (const d of initial[code] ?? []) before.set(d.toLowerCase(), code);
    const out: Array<{ district: string; from: string; to: string }> = [];
    for (const code of REGION_CODES) for (const d of lists[code] ?? []) {
      const from = before.get(d.toLowerCase());
      if (from && from !== code) out.push({ district: d, from, to: code });
    }
    return out;
  }, [initial, lists]);

  const remove = (code: string, district: string) =>
    setLists((prev) => ({ ...prev, [code]: (prev[code] ?? []).filter((d) => d !== district) }));

  const insert = (code: string, district: string, beforeIndex?: number) => {
    const allowed = data.districtRegions?.[district];
    if (allowed && !allowed.includes(code)) {
      setError(
        allowed.length
          ? `"${district}" belongs to ${allowed.join(" / ")} in the geography map — moving it to ${code} is blocked.`
          : `"${district}" is not in the geography district map — moving it is blocked.`,
      );
      setDragging(null);
      return;
    }
    setError(null);
    setLists((prev) => {
      const next: Lists = {};
      for (const c of REGION_CODES) next[c] = (prev[c] ?? []).filter((d) => d.toLowerCase() !== district.toLowerCase());
      const target = [...next[code]];
      const idx = beforeIndex === undefined ? target.length : Math.max(0, Math.min(beforeIndex, target.length));
      target.splice(idx, 0, district);
      next[code] = target;
      return next;
    });
    setDragging(null);
    setNote(null);
  };

  const dropOnChip = (code: string, index: number, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!dragging) return;
    insert(code, dragging.district, index);
  };
  const dropOnRegion = (code: string, e: React.DragEvent) => {
    e.preventDefault();
    if (!dragging) return;
    insert(code, dragging.district);
  };
  const dropOnPool = (e: React.DragEvent) => {
    e.preventDefault();
    if (!dragging) return;
    remove(dragging.from, dragging.district);
    setDragging(null);
  };

  const save = async () => {
    setStage(0);
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      const out = await saveDistrictSequence(lists, true);
      setNote(`Saved — ${out.moved.length} district move(s), ${out.customers} client region(s), ${out.estimates} estimate(s) updated.`);
      onChanged();
      setStage(0);
    } catch (e: any) {
      setError(e?.message ?? "Could not save the district sequence");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h5 className="text-xs font-bold text-indigo-700 dark:text-indigo-300">District sequence — drag to reorder or move a district</h5>
          <p className="mt-0.5 text-[10px] text-zinc-500 dark:text-zinc-400">
            Each district belongs to one region. The saved order is the field staff travel sequence. Saving needs two confirmations.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-lg bg-zinc-200 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-700 disabled:opacity-50 dark:bg-zinc-800 dark:text-zinc-300">
            Close
          </button>
          <button type="button" onClick={() => setStage(1)} disabled={busy || !dirty}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50">
            {busy ? "Saving…" : "Save sequence"}
          </button>
        </div>
      </div>

      {error && <p className="rounded-lg border border-rose-500/30 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:text-rose-400">{error}</p>}
      {note && <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">{note}</p>}

      <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
        {REGION_CODES.map((code) => {
          const region = data.regions.find((r) => r.code === code);
          const list = lists[code] ?? [];
          return (
            <div key={code}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => dropOnRegion(code, e)}
              className="min-h-24 rounded-lg border border-zinc-200 bg-white p-2 dark:border-zinc-800 dark:bg-zinc-950"
            >
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-bold">{code} · {region?.name ?? ""}</span>
                <span className="font-mono text-[10px] text-zinc-500">{list.length}</span>
              </div>
              <div className="max-h-64 space-y-1 overflow-y-auto pr-0.5">
                {list.map((district, index) => (
                  <div
                    key={district}
                    draggable
                    onDragStart={(e) => { setDragging({ district, from: code }); e.dataTransfer.effectAllowed = "move"; }}
                    onDragEnd={() => setDragging(null)}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => dropOnChip(code, index, e)}
                    className="flex cursor-grab items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-1.5 py-1 text-[11px] active:cursor-grabbing dark:border-zinc-800 dark:bg-zinc-900"
                  >
                    <GripVertical className="h-3 w-3 shrink-0 text-zinc-400" />
                    <span className="w-5 shrink-0 font-mono text-[9px] text-zinc-400">{index + 1}</span>
                    <span className="min-w-0 flex-1 truncate">{district}</span>
                    <button type="button" onClick={() => remove(code, district)} title="Remove from region"
                      className="shrink-0 text-zinc-400 hover:text-rose-500">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
                {list.length === 0 && <p className="px-1 py-2 text-[10px] text-zinc-400">Drop districts here</p>}
              </div>
            </div>
          );
        })}
      </div>

      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={dropOnPool}
        className="rounded-lg border border-dashed border-zinc-300 bg-white/60 p-2 dark:border-zinc-700 dark:bg-zinc-950/60"
      >
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">Unassigned districts — drag back or remove a district from a region to park it here</div>
        <div className="flex flex-wrap gap-1">
          {pool.slice(0, 300).map((district) => (
            <span key={district} draggable
              onDragStart={(e) => { setDragging({ district, from: "" }); e.dataTransfer.effectAllowed = "move"; }}
              onDragEnd={() => setDragging(null)}
              className="cursor-grab rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 text-[10px] dark:border-zinc-800 dark:bg-zinc-900">
              {district}
            </span>
          ))}
          {pool.length === 0 && <span className="text-[10px] text-zinc-400">All districts are assigned.</span>}
        </div>
      </div>

      <ConfirmDialog
        open={stage === 1}
        title="Save district sequence?"
        confirmLabel="Continue"
        onCancel={() => setStage(0)}
        onConfirm={() => setStage(2)}
        message={`${moved.length} district move(s). This changes regional ownership and the field staff travel sequence for the affected districts.`}
      />
      <ConfirmDialog
        open={stage === 2}
        title="Final confirmation — save sequence?"
        confirmLabel={busy ? "Saving…" : "Confirm and save"}
        onCancel={() => setStage(0)}
        onConfirm={() => void save()}
        message="Second confirmation required: saving will re-derive every affected client's region, re-home linked estimates/quotes/orders, and update the field staff route order."
      />
    </div>
  );
}
