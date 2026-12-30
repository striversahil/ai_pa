"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { CustomerSectionDef, MasterCustomer, MasterCustomerDetail, TypeBaseEntry } from "@/master-data/types";
import { getMasterCustomer, getTypeBases, patchMasterCustomer, patchMasterCustomerAddresses, deleteMasterCustomer, getExtraSchema } from "@/master-data/api";
import { normalizeExtraValues } from "@/master-data/extra";
import { fmtDayYear } from "@/lib/format";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { Drawer, GhostButton, PrimaryButton } from "./ui";
import { toDraft, draftToPatch } from "./customer-drawer/helpers";
import Sections from "./customer-drawer/Sections";
import RecordHero, { type CopyState } from "./customer-drawer/RecordHero";
import FieldReportsCard from "@/components/field-reporting/FieldReportsCard";
import AuditTrail from "./customer-drawer/AuditTrail";
import PendingChanges from "./customer-drawer/PendingChanges";
import { proposeCustomerChange } from "@/customer-records/changes";
import type { Draft } from "./customer-drawer/types";

export default function CustomerDrawer({
  customerId, seed, canEdit, canEditAddresses = false, canManage, canDelete, canPropose = !canEdit, onClose, onSaved, onDeleted,
}: {
  customerId: string | null;
  seed: MasterCustomer | null;
  canEdit: boolean;
  /** Billing + shipping only — every sales-dashboard viewer (2026-12-21). */
  canEditAddresses?: boolean;
  canManage: boolean;
  /** Read-only viewers (telecallers) may suggest an edit; a team lead of the
   *  region or the sales head approves it before it reaches the master. */
  canPropose?: boolean;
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
  const [addressEditing, setAddressEditing] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [typeBases, setTypeBases] = useState<TypeBaseEntry[]>([]);
  const [extraSections, setExtraSections] = useState<CustomerSectionDef[]>([]);
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const [reason, setReason] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const copyTimer = useRef<number | null>(null);
  // Propose mode = a non-editor editing a draft that is sent for approval.
  const proposing = !canEdit && canPropose && editing && !addressEditing;
  const addressOnly = !canEdit && canEditAddresses && addressEditing;
  const formManage = canManage || proposing;
  const titleId = useId();

  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    setLoading(true);
    setError(null);
    setDetail(null);
    setDraft(null);
    setEditing(false);
    setAddressEditing(false);
    setSaveError(null);
    setConfirmDelete(false);
    setCopyState("idle");
    setReason("");
    setNotice(null);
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

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  const original = useMemo(() => (detail ? toDraft(detail) : null), [detail]);
  const patch = useMemo(
    () => (draft && original ? draftToPatch(draft, original, formManage) : {}),
    [draft, original, formManage],
  );
  const changedKeys = Object.keys(patch);
  const shown: (MasterCustomer & Partial<MasterCustomerDetail>) | null = detail ?? seed;
  if (!customerId || !shown) return null;

  const set = (key: keyof Draft, value: unknown) =>
    setDraft((d) => (d ? { ...d, [key]: value } as Draft : d));

  const typeError = editing && draft && draft.customerTypes.length === 0
    ? "Pick at least one client type — its fields drive the additional information."
    : null;

  const copyPhone = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      setCopyState("copied");
    } catch {
      setCopyState("error");
    }
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopyState("idle"), 1800);
  };

  const save = async () => {
    if (!detail || !draft || changedKeys.length === 0) return;
    if (addressOnly) {
      setSaving(true);
      setSaveError(null);
      setNotice(null);
      try {
        const updated = await patchMasterCustomerAddresses(detail.id, {
          shippingAddress: draft.shippingAddress,
          billingAddress: draft.billingAddress,
        });
        setDetail(updated);
        setDraft(toDraft(updated));
        setAddressEditing(false);
        onSaved();
      } catch (e: any) {
        setSaveError(e?.message || "Could not save the addresses");
      } finally {
        setSaving(false);
      }
      return;
    }
    if (draft.customerTypes.length === 0) {
      setSaveError("Pick at least one client type before saving.");
      return;
    }
    // Typecheck the whole additional-information block against the union
    // schema before it reaches the wire (the worker re-checks server-side).
    const checked = normalizeExtraValues(extraSections, draft.extra, { enforceRequired: false });
    if (checked.errors.length > 0) {
      setSaveError(checked.errors.join(" · "));
      return;
    }
    const body = { ...patch };
    if (patch.extra || patch.customerTypes) body.extra = checked.values;
    setSaving(true);
    setSaveError(null);
    setNotice(null);
    if (proposing) {
      try {
        await proposeCustomerChange(detail.id, body, reason.trim());
        setDraft(toDraft(detail));
        setEditing(false);
        setReason("");
        setNotice("Sent for approval — the master changes once a team lead or the sales head approves it.");
      } catch (e: any) {
        setSaveError(e?.message || "Could not send the change for approval");
      } finally {
        setSaving(false);
      }
      return;
    }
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

  const footerNote = addressOnly
    ? "Editing billing + shipping addresses only"
    : editing
      ? changedKeys.length === 0
        ? "No changes yet"
        : `${changedKeys.length} field${changedKeys.length === 1 ? "" : "s"} changed`
      : detail?.updatedAt
        ? `Updated ${fmtDayYear(detail.updatedAt)}`
        : loading
          ? "Loading the full record…"
          : "Customer record";

  return (
    <Drawer
      open={!!customerId}
      onClose={onClose}
      labelledBy={titleId}
      closeOnEscape={!confirmDelete}
      headerClassName="border-b border-indigo-100/80 bg-gradient-to-br from-indigo-50/90 via-white to-white px-4 py-4 dark:border-indigo-950/40 dark:from-indigo-950/25 dark:via-zinc-950 dark:to-zinc-950 sm:px-6 sm:py-5"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {footerNote}
            {!canEdit && !canPropose && !canEditAddresses && <span> · Read-only</span>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {!canEdit && canEditAddresses ? (
              addressOnly ? (
                <>
                  <GhostButton onClick={() => { setDraft(original); setAddressEditing(false); setSaveError(null); }}>Cancel</GhostButton>
                  <PrimaryButton onClick={() => void save()} disabled={saving || changedKeys.length === 0}>
                    {saving ? "Saving…" : "Save addresses"}
                  </PrimaryButton>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => { setNotice(null); setDraft(original); setAddressEditing(true); }}
                  disabled={loading || !detail}
                  className="rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  Edit addresses
                </button>
              )
            ) : null}
            {!addressEditing && !canEdit && canPropose ? (
              <div className="flex flex-wrap items-center gap-2">
                {editing ? (
                  <>
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (optional)"
                      className="min-w-[160px] rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-800 outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100" />
                    <GhostButton onClick={() => { setDraft(original); setEditing(false); setSaveError(null); }}>Cancel</GhostButton>
                    <PrimaryButton onClick={() => void save()} disabled={saving || changedKeys.length === 0 || !!typeError || schemaLoading}>
                      {saving ? "Sending…" : "Send for approval"}
                    </PrimaryButton>
                  </>
                ) : (
                  <PrimaryButton onClick={() => { setNotice(null); setEditing(true); }} disabled={loading || !detail}>Suggest changes</PrimaryButton>
                )}
              </div>
            ) : canEdit ? (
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
            ) : null}
          </div>
        </div>
      }
      title={
        <RecordHero
          shown={shown}
          titleId={titleId}
          copyState={copyState}
          onCopyPhone={(phone) => void copyPhone(phone)}
        />
      }
    >
      <span className="sr-only" role="status" aria-live="polite">
        {copyState === "copied" ? "Phone number copied." : copyState === "error" ? "Could not copy the phone number." : ""}
      </span>

      {saveError && (
        <p role="alert" className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[13px] text-rose-700 dark:text-rose-300">
          {saveError}
        </p>
      )}

      {loading && !detail ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading customer record">
          <div className="h-32 animate-pulse rounded-2xl border border-zinc-200/70 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />
          <div className="h-24 animate-pulse rounded-2xl border border-zinc-200/70 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />
          <div className="h-64 animate-pulse rounded-2xl border border-zinc-200/70 bg-white dark:border-zinc-800 dark:bg-zinc-900/50" />
        </div>
      ) : error && !detail ? (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3">
          <p className="text-[13px] font-semibold text-rose-700 dark:text-rose-300">This record could not be loaded.</p>
          <p className="mt-0.5 text-[12px] text-rose-600/90 dark:text-rose-400">{error}</p>
        </div>
      ) : (
        <>
          {notice && (
            <p role="status" className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[13px] text-emerald-700 dark:text-emerald-300">
              {notice}
            </p>
          )}
          {detail ? <PendingChanges customerId={detail.id} /> : null}
          <Sections
            shown={shown}
            detail={detail}
            draft={draft}
            editing={canEdit && editing}
            addressEditing={addressOnly}
            set={set}
            typeBases={typeBases}
            canManage={formManage}
            extraSections={extraSections}
            typeError={typeError}
            canEdit={canEdit}
            canDelete={canDelete}
            onUnitsChanged={() => {
              if (!customerId) return;
              getMasterCustomer(customerId)
                .then((c) => { setDetail(c); setDraft(toDraft(c)); })
                .catch(() => { /* keep the visible copy on a failed refresh */ });
            }}
          />

          {detail ? <FieldReportsCard customerId={detail.id} /> : null}

          {detail ? <div className="mt-3"><AuditTrail customerId={detail.id} /></div> : null}

          {/* Danger zone — sales-head only. Pipeline rows are refused server-side. */}
          {canDelete && detail && (
            <section className="mt-3 rounded-2xl border border-rose-200/80 bg-rose-50/30 px-4 py-3.5 dark:border-rose-950/60 dark:bg-rose-950/10">
              <p className="text-[13px] font-semibold text-rose-700 dark:text-rose-300">Delete this client</p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                <p className="max-w-xl text-[11px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                  Delete the record forever. Blocked while any estimate or sale order exists — set Inactive instead to keep the full history.
                </p>
                <button type="button" onClick={() => setConfirmDelete(true)}
                  className="shrink-0 rounded-lg border border-rose-300 px-3 py-2 text-[11px] font-semibold text-rose-700 transition-colors hover:bg-rose-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500/40 dark:border-rose-500/40 dark:text-rose-300 dark:hover:bg-rose-500/10">
                  Delete client
                </button>
              </div>
            </section>
          )}

          <p className="mt-4 border-t border-zinc-200 pt-3 text-[10px] text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
            {shown.zohoCustomerId.startsWith("MANUAL-") ? "Manually created customer record · " + shown.zohoCustomerId : "Record from the transformed Zoho customer master extract · Zoho #" + shown.zohoCustomerId}
          </p>
        </>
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
    </Drawer>
  );
}
