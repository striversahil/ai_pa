"use client";

// DraftMergePanel — sticky right column: preview actions, side-by-side
// submitted-vs-master comparison, new/update counts and the Confirm button.
import { AlertTriangle, CheckCircle2, RefreshCw } from "lucide-react";
import { targetLabel, type PromotionPreview } from "@/field-reporting/types";

const smallBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border-card)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";
const primaryBtn = "inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-indigo px-3.5 py-2 text-xs font-bold text-white transition disabled:opacity-40";

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) {
    if (value.length > 0 && typeof value[0] === "object" && value[0] !== null && "name" in (value[0] as any)) {
      return value.map((contact: any) => {
        const label = [contact.name, contact.designation].filter(Boolean).join(" — ");
        return [label, (contact.phones ?? []).join(", "), (contact.emails ?? []).join(", ")].filter(Boolean).join(" · ");
      }).filter(Boolean).join(" | ");
    }
    return value.join(", ");
  }
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export default function DraftMergePanel({
  preview, selected, setSelected, busy, editable, canUpdate, canCreate, canManage,
  dirty, onSave, onPreview, onConfirm, onClearPreview, onDiscard,
}: {
  preview: PromotionPreview | null;
  selected: string[];
  setSelected: (next: string[]) => void;
  busy: boolean;
  editable: boolean;
  canUpdate: boolean;
  canCreate: boolean;
  canManage: boolean;
  dirty: boolean;
  onSave: () => void;
  onPreview: () => void;
  onConfirm: () => void;
  onClearPreview: () => void;
  onDiscard: () => void;
}) {
  const chosen = preview ? preview.changes.filter((change) => selected.includes(change.target)) : [];
  const newCount = chosen.filter((change) => change.kind === "new").length;
  const updateCount = chosen.filter((change) => change.kind === "update").length;
  const blockedSelected = chosen.some((change) => change.blocked);
  const confirmDisabled = busy || !preview || preview.errors.length > 0 || selected.length === 0
    || (preview.createNew ? !canCreate : !canUpdate);

  return (
    <div className="space-y-3 lg:sticky lg:top-4 lg:self-start">
      <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Review actions</h4>
        <p className="mt-1 text-xs text-[var(--text-tertiary)]">
          {editable
            ? "Save corrections, preview the Customer Master write, then confirm the merge."
            : "This report is closed; details are read-only."}
        </p>
        {editable ? (
          <div className="mt-3 grid gap-2">
            <button type="button" className={smallBtn} disabled={busy} onClick={onSave}>
              Save draft{dirty ? " · unsaved changes" : ""}
            </button>
            <button type="button" className={primaryBtn} disabled={busy} onClick={onPreview}>
              <RefreshCw size={14} /> Preview customer update
            </button>
            {canManage ? (
              <button type="button" className="text-xs font-bold text-rose-600 underline disabled:opacity-40" disabled={busy} onClick={onDiscard}>
                Discard report
              </button>
            ) : null}
          </div>
        ) : null}
      </section>

      {preview ? (
        <section className="rounded-2xl border border-indigo-500/30 bg-indigo-500/5 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                {preview.createNew ? "New customer" : "Existing customer"}
              </p>
              <h4 className="truncate text-sm font-extrabold text-[var(--text-primary)]">
                {preview.createNew ? "Create" : "Update"} {preview.customerName || "customer"}
              </h4>
            </div>
            <span className="ml-auto flex gap-1.5">
              <span className="rounded-full bg-emerald-500/10 px-2 py-1 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400">{newCount} new</span>
              <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] font-extrabold text-amber-700 dark:text-amber-400">{updateCount} updates</span>
            </span>
          </div>

          {preview.errors.length > 0 ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" /> {preview.errors.join(" · ")}
            </p>
          ) : null}
          {blockedSelected ? (
            <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              Selected rows include a value that differs from the master — confirming will replace it.
            </p>
          ) : null}

          <div className="mt-3 max-h-[46vh] space-y-2 overflow-y-auto pr-1">
            {preview.changes.map((change) => {
              const checked = selected.includes(change.target);
              return (
                <label key={change.target}
                  className={`block cursor-pointer rounded-xl border p-2.5 transition ${
                    checked ? "border-indigo-500/40 bg-[var(--bg-card)]" : "border-[var(--border-card)] bg-[var(--bg-card)]/60"
                  } ${change.blocked ? "ring-1 ring-amber-500/30" : ""}`}>
                  <span className="flex items-start gap-2">
                    <input type="checkbox" className="mt-1" checked={checked}
                      onChange={(event) => setSelected(event.target.checked
                        ? [...new Set([...selected, change.target])]
                        : selected.filter((target) => target !== change.target))} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-[var(--text-primary)]">{change.label || targetLabel(change.target)}</span>
                        <span className={`rounded-full px-1.5 py-0.5 text-[9px] font-extrabold uppercase ${
                          change.kind === "new"
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "bg-amber-500/10 text-amber-700 dark:text-amber-400"
                        }`}>
                          {change.kind === "new" ? "New data" : "Update to existing"}
                        </span>
                        <span className="rounded-full bg-[var(--bg-input)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[var(--text-tertiary)]">{change.policy}</span>
                      </span>
                      <span className="mt-1.5 grid grid-cols-2 gap-2 text-[11px]">
                        <span className="rounded-md bg-[var(--bg-input)] px-2 py-1">
                          <span className="block text-[9px] font-bold uppercase text-[var(--text-tertiary)]">Existing</span>
                          <span className="block break-words text-[var(--text-secondary)]">{valueText(change.before) || "—"}</span>
                        </span>
                        <span className="rounded-md bg-emerald-500/5 px-2 py-1">
                          <span className="block text-[9px] font-bold uppercase text-emerald-700 dark:text-emerald-400">Submitted</span>
                          <span className="block break-words font-semibold text-[var(--text-primary)]">{valueText(change.after) || "—"}</span>
                        </span>
                      </span>
                      {change.remark ? <span className="mt-1.5 block text-[11px] text-[var(--text-tertiary)]">{change.remark}</span> : null}
                      {change.reason ? <span className="mt-1 block text-[11px] font-semibold text-amber-600 dark:text-amber-400">{change.reason}</span> : null}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={primaryBtn} disabled={confirmDisabled} onClick={onConfirm}>
              <CheckCircle2 size={14} /> {preview.createNew ? "Create customer" : "Confirm update"}
            </button>
            <button type="button" className={smallBtn} disabled={busy} onClick={onClearPreview}>Back</button>
          </div>
          {!canUpdate && !preview.createNew ? <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">Customer Master edit access required.</p> : null}
          {!canCreate && preview.createNew ? <p className="mt-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">Sales-head / root only.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
