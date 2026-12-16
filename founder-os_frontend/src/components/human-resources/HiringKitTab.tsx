"use client";

import React, { useMemo, useState } from "react";
import ConfirmDialog from "../ui/ConfirmDialog";
import PdfViewer from "../PdfViewer";
import HiringPositionModal from "./HiringPositionModal";
import PositionDocEditor from "./PositionDocEditor";
import PositionVideoSlot from "./PositionVideoSlot";
import { useLiveDashboard } from "@/hooks/useLiveData";
import {
  deleteHiringPosition, deletePositionDoc, importHiringPositions, listHiringPositions,
} from "@/hr/api";
import {
  filterHiringPositions, hasDoc, hiringPositionSuggestions, hiringStats, isComplete, legacyPdfsFor, missingDocs,
  HIRING_FILTERS, type HiringFilter,
} from "@/hr/hiring-positions";
import { HIRING_DOC_LABEL, type HrHiringPosition, type HrPositionDoc } from "@/hr/types";

/**
 * HR hiring kit: per position, one editable markdown JD / SOP / questionnaire
 * plus one video walkthrough link. HR-only (same API gate as the dashboard).
 */
function LegacyPdfList({ position, canManage, onView, onChanged }: {
  position: HrHiringPosition;
  canManage: boolean;
  onView: (doc: HrPositionDoc) => void;
  onChanged: () => void;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const legacy = (["jd", "sop", "questionnaire"] as const).flatMap((kind) =>
    legacyPdfsFor(position, kind).map((doc) => ({ kind, doc })),
  );
  if (legacy.length === 0) return null;
  return (
    <div className="mt-2 rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
      <div className="mb-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-400">
        Old PDFs — convert to markdown, then remove
      </div>
      <ul className="space-y-1.5">
        {legacy.map(({ kind, doc }) => (
          <li key={doc.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/20 bg-white px-2.5 py-1.5 text-xs dark:bg-zinc-950">
            <span className="font-bold text-zinc-700 dark:text-zinc-200">
              {HIRING_DOC_LABEL[kind]} · {doc.title || doc.fileName}
            </span>
            <span className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() => onView(doc)}
                className="rounded-lg bg-indigo-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-indigo-500"
              >
                View
              </button>
              {canManage && (
                <button
                  type="button"
                  disabled={removing === doc.id}
                  onClick={async () => {
                    setRemoving(doc.id);
                    try { await deletePositionDoc(doc.id); onChanged(); }
                    catch { /* surfaced on refresh */ }
                    finally { setRemoving(null); }
                  }}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
                >
                  {removing === doc.id ? "Removing…" : "Remove"}
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function HiringKitTab({ designations }: { designations: string[] }) {
  const dash = useLiveDashboard(async () => listHiringPositions(), { events: ["human-resources"], pollMs: 60000 });
  const positions = useMemo(() => dash.data?.positions ?? [], [dash.data]);
  const canManage = dash.data?.canManage ?? false;

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<HiringFilter>("all");
  const [modal, setModal] = useState<{ position: HrHiringPosition | null } | null>(null);
  const [viewer, setViewer] = useState<{ url: string; name: string } | null>(null);
  const [deleting, setDeleting] = useState<HrHiringPosition | null>(null);
  const [busy, setBusy] = useState(false);
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const stats = useMemo(() => hiringStats(positions), [positions]);
  const filtered = useMemo(
    () => filterHiringPositions(positions, query, filter),
    [positions, query, filter],
  );
  const suggestions = useMemo(
    () => hiringPositionSuggestions(designations, positions),
    [designations, positions],
  );

  const openDoc = (doc: HrPositionDoc) => setViewer({ url: doc.url, name: doc.title || doc.fileName });

  const importFromRoster = async () => {
    const names = Array.from(new Set(designations.map((d) => String(d ?? "").trim()).filter(Boolean)));
    if (names.length === 0) { setErr("No employee designations found to import."); return; }
    setImporting(true);
    setErr(null);
    setNotice(null);
    try {
      const out = await importHiringPositions(names);
      setNotice(`Imported ${out.created} position${out.created === 1 ? "" : "s"}${out.skipped ? ` · ${out.skipped} already existed` : ""}.`);
      dash.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Import failed");
    } finally {
      setImporting(false);
    }
  };

  const removePosition = async () => {
    if (!deleting) return;
    setBusy(true);
    setErr(null);
    try {
      await deleteHiringPosition(deleting.id);
      setDeleting(null);
      dash.refresh();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Remove failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Positions</div>
          <div className="text-lg font-extrabold">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Complete</div>
          <div className="text-lg font-extrabold text-emerald-600 dark:text-emerald-400">{stats.complete}</div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">Missing docs</div>
          <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400">{stats.missingDocs}</div>
        </div>
        <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5 dark:border-zinc-800 dark:bg-zinc-950">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-500">No walkthrough</div>
          <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400">{stats.missingVideo}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search position, document, link…"
            className="w-56 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
          />
          {HIRING_FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3 py-1.5 text-xs font-bold ${
                filter === f.key
                  ? "border-transparent bg-indigo-600 text-white"
                  : "border-zinc-300 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        {canManage && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={importFromRoster}
              disabled={importing || designations.length === 0}
              title={designations.length === 0 ? "No employee designations to import yet" : "Create a position for every employee designation"}
              className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
            >
              {importing ? "Importing…" : "Import from employees"}
            </button>
            <button
              onClick={() => setModal({ position: null })}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
            >
              ＋ Add position
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-emerald-500/70 hover:text-emerald-500" aria-label="Dismiss">✕</button>
        </div>
      )}
      {err && <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs font-semibold text-rose-500">{err}</div>}
      {dash.loading && !dash.data && <div className="py-12 text-center text-sm text-zinc-500 animate-pulse">Loading hiring kit…</div>}
      {Boolean(dash.error) && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-500">
          Failed to load: {String(dash.error)} <button onClick={() => dash.refresh()} className="ml-1 underline">Retry</button>
        </div>
      )}

      {dash.data && positions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-300 px-4 py-10 text-center dark:border-zinc-800">
          <div className="text-2xl">📚</div>
          <h3 className="mt-2 text-sm font-bold">No positions yet</h3>
          <p className="mx-auto mt-1 max-w-md text-xs text-zinc-500">
            Add a position, then write its job description, SOP and questionnaire as markdown plus a video walkthrough link for candidates.
          </p>
          {canManage && (
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              <button
                onClick={() => setModal({ position: null })}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-indigo-500"
              >
                ＋ Add position
              </button>
              {designations.length > 0 && (
                <button
                  onClick={importFromRoster}
                  disabled={importing}
                  className="rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-bold text-zinc-600 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  {importing ? "Importing…" : "Import from employees"}
                </button>
              )}
            </div>
          )}
        </div>
      ) : positions.length > 0 && filtered.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 px-3 py-10 text-center text-xs text-zinc-500 dark:border-zinc-800">
          No positions match this filter.
        </div>
      ) : (
        <div className="grid gap-2 xl:grid-cols-2">
          {filtered.map((position) => {
            const complete = isComplete(position);
            const missing = missingDocs(position);
            const gaps = [
              missing.length > 0
                ? missing.map((kind) => HIRING_DOC_LABEL[kind]).join(", ") + " missing"
                : "",
              position.videoUrl ? "" : "walkthrough missing",
            ].filter(Boolean).join(" · ");
            const legacyCount = (["jd", "sop", "questionnaire"] as const)
              .reduce((n, kind) => n + legacyPdfsFor(position, kind).length, 0);
            return (
              <div key={position.id} className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="truncate text-sm font-extrabold">{position.name}</h3>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {(["jd", "sop", "questionnaire"] as const).map((kind) => (
                        `${HIRING_DOC_LABEL[kind]} ${hasDoc(position, kind) ? "✓" : "—"}`
                      )).join(" · ")}
                      {complete ? "" : ` · ${gaps}`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${complete ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-amber-500/10 text-amber-600 dark:text-amber-400"}`}>
                      {complete ? "Complete" : "Incomplete"}
                    </span>
                    {canManage && (
                      <>
                        <button
                          onClick={() => setModal({ position })}
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          Rename
                        </button>
                        <button
                          onClick={() => setDeleting(position)}
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10"
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <PositionDocEditor position={position} kind="jd" canManage={canManage} onChanged={() => dash.refresh()} />
                  <PositionDocEditor position={position} kind="sop" canManage={canManage} onChanged={() => dash.refresh()} />
                  <div className="sm:col-span-2">
                    <PositionDocEditor position={position} kind="questionnaire" canManage={canManage} onChanged={() => dash.refresh()} />
                  </div>
                </div>
                {legacyCount > 0 && (
                  <LegacyPdfList
                    position={position}
                    canManage={canManage}
                    onView={openDoc}
                    onChanged={() => dash.refresh()}
                  />
                )}
                <PositionVideoSlot position={position} canManage={canManage} onChanged={() => dash.refresh()} />
              </div>
            );
          })}
        </div>
      )}

      {modal && (
        <HiringPositionModal
          position={modal.position}
          suggestions={suggestions}
          onClose={() => setModal(null)}
          onSaved={() => dash.refresh()}
        />
      )}

      <ConfirmDialog
        open={!!deleting}
        title="Remove position?"
        message={<>Remove <b>{deleting?.name}</b> and its uploaded documents plus walkthrough link? This cannot be undone.</>}
        confirmLabel="Remove"
        busy={busy}
        onConfirm={removePosition}
        onCancel={() => setDeleting(null)}
      />

      {viewer && <PdfViewer url={viewer.url} name={viewer.name} onClose={() => setViewer(null)} />}
    </div>
  );
}
