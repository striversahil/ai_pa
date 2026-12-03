"use client";

import { useEffect, useMemo, useState } from "react";
import type { CustomerSectionDef, DuplicateReview, MasterCustomer, MasterCustomerDetail, TypeBaseEntry } from "@/master-data/types";
import { getMasterCustomer, getTypeBases, patchMasterCustomer, deleteMasterCustomer, setDuplicateReview, getExtraSchema } from "@/master-data/api";
import { REVIEW_LABELS, countHint, formatDate, initials, regionLabel } from "@/master-data/normalize";
import { normalizeExtraValues } from "@/master-data/extra";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { Drawer, GhostButton, PrimaryButton } from "./ui";
import { toDraft, draftToPatch } from "./customer-drawer/helpers";
import { ChipRow } from "./customer-drawer/ChipRow";
import { Pill } from "./customer-drawer/Pill";
import Sections from "./customer-drawer/Sections";
import type { Draft } from "./customer-drawer/types";

export default function CustomerDrawer({
  customerId, seed, canEdit, canManage, canDelete, onClose, onSaved, onDeleted,
}: {
  customerId: string | null;
  seed: MasterCustomer | null;
  canEdit: boolean;
  canManage: boolean;
  /** Sales-head only (server-enforced) — the danger zone stays hidden otherwise. */
  canDelete: boolean;
  onClose: () => void;
  onSaved: () => void;
  onDeleted?: (name: string) => void;
}) {
  const [detail, setDetail] = useState<MasterCustomerDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [typeBases, setTypeBases] = useState<TypeBaseEntry[]>([]);
  const [extraSections, setExtraSections] = useState<CustomerSectionDef[]>([]);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);

  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setEditing(false);
    setSaveError(null);
    getMasterCustomer(customerId)
      .then((c) => {
        if (!alive) return;
        setDetail(c);
        setDraft(toDraft(c));
      })
      .catch((e: any) => { if (alive) setError(e?.message || "Could not load this customer"); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [customerId]);

  // Sales-head's allowed client-type vocabulary for the type checkboxes.
  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    getTypeBases()
      .then((b) => { if (alive) setTypeBases(b); })
      .catch(() => { /* read-only fallback: free text still validates server-side */ });
    return () => { alive = false; };
  }, [customerId]);

  // The drawer asks the UNION of the selected families schemas. Refetch when
  // the selection changes so adding Conveyor Belt immediately asks its fields.
  const typeFingerprint = (draft?.customerTypes ?? []).join("|");
  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    setSchemaLoading(true);
    getExtraSchema(draft?.customerTypes ?? [])
      .then((s) => { if (alive) setExtraSections(s.sections); })
      .catch(() => { if (alive) setExtraSections([]); })
      .finally(() => { if (alive) setSchemaLoading(false); });
    return () => { alive = false; };
  }, [customerId, typeFingerprint]);

  const original = useMemo(() => (detail ? toDraft(detail) : null), [detail]);
  const patch = useMemo(
    () => (draft && original ? draftToPatch(draft, original, canManage) : {}),
    [draft, original, canManage],
  );
  const changedKeys = Object.keys(patch);

  const shown: (MasterCustomer & Partial<MasterCustomerDetail>) | null = detail ?? seed;
  if (!customerId || !shown) return null;

  const set = (key: keyof Draft, value: unknown) =>
    setDraft((d) => (d ? { ...d, [key]: value } as Draft : d));

  const typeError = editing && draft && draft.customerTypes.length === 0
    ? "Pick at least one client type — its fields drive the additional information."
    : null;

  const save = async () => {
    if (!detail || !draft || changedKeys.length === 0) return;
    if (draft.customerTypes.length === 0) {
      setSaveError("Pick at least one client type before saving.");
      return;
    }
    // Typecheck the whole additional-information block against the union
    // schema before it reaches the wire (the worker re-checks server-side).
    const checked = normalizeExtraValues(extraSections, draft.extra);
    if (checked.errors.length > 0) {
      setSaveError(checked.errors.join(" · "));
      return;
    }
    const body = { ...patch };
    if (patch.extra || patch.customerTypes) body.extra = checked.values;
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await patchMasterCustomer(detail.id, body);
      setDetail(updated);
      setDraft(toDraft(updated));
      setEditing(false);
      onSaved();
    } catch (e: any) {
      setSaveError(e?.message || "Could not save the record");
    } finally {
      setSaving(false);
    }
  };

  const review = async (next: DuplicateReview) => {
    if (!detail?.duplicateGroup) return;
    setReviewBusy(true);
    setSaveError(null);
    try {
      const res = await setDuplicateReview(detail.duplicateGroup, next);
      setDetail((d) => (d ? { ...d, duplicateReview: res.review } : d));
      onSaved();
    } catch (e: any) {
      setSaveError(e?.message || "Could not update the duplicate review");
    } finally {
      setReviewBusy(false);
    }
  };

  const remove = async () => {
    if (!detail || deleteBusy) return;
    setDeleteBusy(true);
    setSaveError(null);
    try {
      const res = await deleteMasterCustomer(detail.id);
      setConfirmDelete(false);
      onDeleted?.(res.name);
    } catch (e: any) {
      setSaveError(e?.message || "Could not delete this client");
      setConfirmDelete(false);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <Drawer
      open={!!customerId}
      onClose={onClose}
      title={
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-500/10 text-xs font-extrabold text-indigo-600 dark:text-indigo-400">
            {initials(shown.name)}
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-base font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">{shown.name}</h3>
            <p className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">
              {[shown.company && shown.company !== shown.name ? shown.company : "", shown.city, regionLabel(shown.region)]
                .filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
      }
      subtitle={
        <ChipRow>
          <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">{shown.status}</span>
          <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:text-indigo-400">{regionLabel(shown.region)}</span>
          {shown.duplicateGroup && <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">Dup {shown.duplicateGroup}</span>}
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500">Zoho #{shown.zohoCustomerId}</span>
        </ChipRow>
      }
      footer={
        canEdit ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
              {editing
                ? changedKeys.length === 0 ? "No changes yet" : `${changedKeys.length} field${changedKeys.length === 1 ? "" : "s"} changed`
                : "Appointed editors can correct this record"}
            </span>
            <div className="flex items-center gap-2">
              {editing ? (
                <>
                  <GhostButton onClick={() => { setDraft(original); setEditing(false); setSaveError(null); }}>Cancel</GhostButton>
                  <PrimaryButton onClick={() => void save()} disabled={saving || changedKeys.length === 0 || !!typeError || schemaLoading}>
                    {saving ? "Saving…" : "Save changes"}
                  </PrimaryButton>
                </>
              ) : (
                <PrimaryButton onClick={() => setEditing(true)} disabled={loading || !detail}>Edit record</PrimaryButton>
              )}
            </div>
          </div>
        ) : (
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500">
            Read-only — only editors appointed by the sales-head can change customer records.
          </p>
        )
      }
    >
      {loading && <p className="animate-pulse text-sm text-zinc-500 dark:text-zinc-400">Loading the full record…</p>}
      {error && <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      {saveError && <p className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-600 dark:text-rose-400">{saveError}</p>}

      <Sections
        shown={shown}
        detail={detail}
        draft={draft}
        editing={editing}
        set={set}
        typeBases={typeBases}
        canManage={canManage}
        extraSections={extraSections}
        typeError={typeError}
      />

      {/* Pipeline */}
      <section className="mt-4">
        <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Pipeline history</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
            <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Estimates</p>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{shown.estCount}</p>
            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">{shown.lastEstimateDate ? `last ${formatDate(shown.lastEstimateDate)}` : "never quoted"}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
            <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Sales orders</p>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{shown.soCount}</p>
            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">{shown.lastSalesOrderDate ? `last ${formatDate(shown.lastSalesOrderDate)}` : "never ordered"}</p>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-800 dark:bg-zinc-900/60">
            <p className="text-[9px] font-semibold uppercase tracking-wide text-zinc-400 dark:text-zinc-500">Pipeline · owner</p>
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{shown.pipeline || "—"}</p>
            <p className="text-[10px] text-zinc-400 dark:text-zinc-500">{shown.owner ? `Owner code ${shown.owner}` : "No owner on file"}</p>
          </div>
        </div>
        <p className="mt-2 text-[10px] text-zinc-400 dark:text-zinc-500">
          {countHint(shown.estCount, "estimate", shown.lastEstimateDate)} · {countHint(shown.soCount, "sales order", shown.lastSalesOrderDate)}
        </p>
      </section>

      {/* Duplicates */}
      {shown.duplicateGroup && (
        <section className="mt-4">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">{shown.duplicateAction ? `Duplicate review · ${shown.duplicateAction}` : "Duplicate review"}</p>
          <div className="rounded-[var(--radius-control)] border border-zinc-200 bg-[var(--surface-soft)] px-3 py-3 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2">
              <Pill tone={shown.duplicateConfidence === "High" ? "rose" : shown.duplicateConfidence === "Medium" ? "amber" : "zinc"} label={shown.duplicateConfidence || "Unrated"} />
              <Pill tone={shown.duplicateReview === "open" ? "indigo" : "emerald"} label={REVIEW_LABELS[shown.duplicateReview ?? "open"]} />
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">Group {shown.duplicateGroup}{shown.duplicateAction ? ` · ${shown.duplicateAction}` : ""}</span>
            </div>
            {canEdit && (
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button type="button" disabled={reviewBusy} onClick={() => void review("keep-master")}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">
                  Keep this master
                </button>
                <button type="button" disabled={reviewBusy} onClick={() => void review("ignored")}
                  className="rounded-[var(--radius-control)] border border-zinc-200 px-3 py-1.5 text-[11px] font-semibold text-zinc-500 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-400">
                  Ignore group
                </button>
                <button type="button" disabled={reviewBusy} onClick={() => void review("open")}
                  className="rounded-[var(--radius-control)] border border-zinc-200 px-3 py-1.5 text-[11px] font-semibold text-zinc-500 disabled:opacity-50 dark:border-zinc-800 dark:text-zinc-400">
                  Reopen
                </button>
              </div>
            )}
            {detail?.reviewedBy && (
              <p className="mt-2 text-[10px] text-zinc-400 dark:text-zinc-500">Reviewed by {detail.reviewedBy}{detail.reviewedAt ? ` · ${formatDate(detail.reviewedAt)}` : ""}</p>
            )}
          </div>
        </section>
      )}

      {/* Danger zone — sales-head only. Pipeline rows are refused server-side. */}
      {canDelete && detail && (
        <section className="mt-4 rounded-2xl border border-rose-500/30 bg-white px-4 py-3 shadow-sm dark:border-rose-500/40 dark:bg-zinc-900/60">
          <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">Danger zone</p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Delete this client forever. Blocked while any estimate or sales order exists — set Inactive instead.
            </p>
            <button type="button" onClick={() => setConfirmDelete(true)}
              className="shrink-0 rounded-lg border border-rose-300 px-3 py-1.5 text-[11px] font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:border-rose-500/40 dark:text-rose-400 dark:hover:bg-rose-500/10">
              Delete client
            </button>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this client?"
        message={
          <span>
            <strong className="text-zinc-900 dark:text-white">{detail?.name || shown.name}</strong>
            {" "}will be removed from the Customer Master permanently. This cannot be undone.
          </span>
        }
        confirmLabel="Delete forever"
        busy={deleteBusy}
        onConfirm={() => void remove()}
        onCancel={() => { if (!deleteBusy) setConfirmDelete(false); }}
      />

      <p className="mt-4 border-t border-zinc-200 pt-3 text-[10px] text-zinc-400 dark:text-zinc-500">
        {shown.updatedAt ? `Record last updated ${formatDate(shown.updatedAt.slice(0, 10))}` : "Record from the Zoho customer master extract"}
        {shown.typeBase ? ` · Type: ${shown.typeBase}${shown.typeTag ? ` (${shown.typeTag})` : ""}` : ""}
      </p>
    </Drawer>
  );
}
