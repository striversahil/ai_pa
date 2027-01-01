"use client";

// DraftDialog — wide, laptop/desktop-readable review workspace. Reads the
// submission, previews attachments, compares against Customer Master, lets a
// reviewer correct details, then confirms the exact merge.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { useLiveQuery } from "@/hooks/useLiveData";
import {
  confirmDraft, discardDraft, fetchDraft, fetchDraftAttachments, fetchStaff,
  previewDraft, reviewDraft, searchCustomerChoices,
} from "@/field-reporting/api";
import {
  type CustomerChoice, type FieldReportCapabilities,
  type FieldReportDraft, type FieldVisitAttachment, type PromotionPreview, type ReportContact,
} from "@/field-reporting/types";
import DraftMergePanel from "./DraftMergePanel";
import DraftReviewSections, {
  additionalFromDraft, evidenceRows, isEvidenceKey, primaryFromMapped,
} from "./DraftReviewSections";

const input = "h-9 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-1.5 text-sm text-[var(--text-primary)] outline-none focus:border-indigo-500";
const smallBtn = "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-card)] px-3 py-2 text-xs font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";

export default function DraftDialog({
  draftId, onClose, onChanged,
}: { draftId: string; onClose: () => void; onChanged: () => void }) {
  const query = useLiveQuery(
    useCallback(async () => {
      const [body, attachments] = await Promise.all([
        fetchDraft(draftId),
        fetchDraftAttachments(draftId).catch(() => [] as FieldVisitAttachment[]),
      ]);
      return { ...body, attachments };
    }, [draftId]),
    { events: ["field-staff", "master-data"], deps: [draftId], pollMs: 30_000 },
  );
  const [draft, setDraft] = useState<FieldReportDraft | null>(null);
  const [caps, setCaps] = useState<FieldReportCapabilities | null>(null);
  const [staff, setStaff] = useState<Array<{ id: string; name: string; region: string }>>([]);
  const [mapped, setMapped] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Array<{ key: string; label: string; value: string; type: string }>>([]);
  const [additionalContacts, setAdditionalContacts] = useState<ReportContact[]>([]);
  const [attachments, setAttachments] = useState<FieldVisitAttachment[]>([]);
  const [region, setRegion] = useState("");
  const [staffId, setStaffId] = useState("");
  const [matchId, setMatchId] = useState("");
  const [matchName, setMatchName] = useState("");
  const [matchTouched, setMatchTouched] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [results, setResults] = useState<CustomerChoice[]>([]);
  const [searching, setSearching] = useState(false);
  const [preview, setPreview] = useState<PromotionPreview | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [allowFuzzy, setAllowFuzzy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const appliedVersion = useRef("");

  useEffect(() => {
    fetchStaff().then(setStaff).catch(() => setStaff([]));
  }, []);

  const applyDraft = useCallback((
    next: FieldReportDraft, nextCaps: FieldReportCapabilities, nextAttachments: FieldVisitAttachment[],
  ) => {
    setDraft(next); setCaps(nextCaps); setMapped({ ...next.mapped });
    setExtra(next.extra.filter((row) => !isEvidenceKey(row.key)).map((row) => ({ ...row })));
    setAdditionalContacts(additionalFromDraft(next.contacts));
    setAttachments(nextAttachments);
    setRegion(next.region); setStaffId(next.staffId);
    setMatchId(next.match.masterId); setMatchName(next.match.masterName);
    setMatchTouched(false); setPreview(null); setSelected([]); setDirty(false);
    appliedVersion.current = next.updatedAt;
  }, []);

  useEffect(() => {
    const data = query.data;
    if (!data?.draft) return;
    const currentVersion = appliedVersion.current;
    if (currentVersion && data.draft.updatedAt <= currentVersion) return;
    if (busy || dirty || preview) {
      if (currentVersion) {
        setNotice("The field phone updated this report. Save or close your edits to reload the latest copy.");
      }
      return;
    }
    applyDraft(data.draft, data.capabilities, data.attachments ?? []);
  }, [query.data, busy, dirty, preview, applyDraft]);

  useEffect(() => {
    if (query.error) setError(String((query.error as any)?.message ?? query.error));
  }, [query.error]);

  const editable = !!caps?.canEdit && !!draft && (draft.status === "draft" || draft.status === "needs_review");
  const canUpdate = !!caps?.canConfirm;
  const canCreate = !!caps?.canCreate;
  const canManage = !!caps?.canManage;
  const regionStaff = useMemo(() => staff.filter((row) => !region || !row.region || row.region === region), [staff, region]);
  const evidence = useMemo(() => (draft ? evidenceRows(draft) : []), [draft]);
  const canAddContact = 1 + additionalContacts.length < 10;

  const save = async (): Promise<FieldReportDraft | null> => {
    if (!draft || !editable) return draft;
    const contacts: ReportContact[] = [primaryFromMapped(mapped), ...additionalContacts];
    const body: Record<string, unknown> = {
      mapped,
      extra: Object.fromEntries(extra.map((row) => [row.key, row.value])),
      region, staffId, contacts,
    };
    if (matchTouched) body.customerId = matchId;
    const saved = await reviewDraft(draft.id, body);
    setDraft(saved.draft); setCaps(saved.capabilities);
    setMapped({ ...saved.draft.mapped });
    setAdditionalContacts(additionalFromDraft(saved.draft.contacts));
    setExtra(saved.draft.extra.filter((row) => !isEvidenceKey(row.key)).map((row) => ({ ...row })));
    setRegion(saved.draft.region); setStaffId(saved.draft.staffId);
    setMatchId(saved.draft.match.masterId); setMatchName(saved.draft.match.masterName);
    setMatchTouched(false); setDirty(false);
    appliedVersion.current = saved.draft.updatedAt;
    return saved.draft;
  };

  const doSave = async () => {
    setBusy(true); setError(null); setNotice("");
    try { await save(); setNotice("Draft saved."); onChanged(); }
    catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const rematch = async () => {
    setBusy(true); setError(null);
    try {
      const saved = await reviewDraft(draftId, { rematch: true });
      applyDraft(saved.draft, saved.capabilities, attachments);
      setNotice("Matched again against the Customer Master."); onChanged();
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const openPreview = async () => {
    setBusy(true); setError(null); setNotice("");
    try {
      const fresh = await save();
      const action = fresh?.match.masterId ? "update" : "create";
      const body = await previewDraft(draftId, { action, allowFuzzy });
      setPreview(body.preview); setCaps(body.capabilities);
      setSelected(body.preview.changes.filter((change) => change.selected && !change.blocked).map((change) => change.target));
      onChanged();
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!draft || !preview) return;
    setBusy(true); setError(null);
    try {
      await confirmDraft(draftId, { action: preview.action, selectedTargets: selected, allowFuzzy });
      onChanged(); onClose();
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const doDiscard = async () => {
    setBusy(true); setError(null);
    try { await discardDraft(draftId, "Discarded from the field report review"); onChanged(); onClose(); }
    catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const search = async () => {
    if (searchQ.trim().length < 2) return;
    setSearching(true); setError(null);
    try { setResults(await searchCustomerChoices(searchQ.trim())); }
    catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setSearching(false); }
  };

  const pickCustomer = (customer: CustomerChoice | null) => {
    setAllowFuzzy(false);
    setMatchTouched(true); setDirty(true);
    setMatchId(customer?.id ?? "");
    setMatchName(customer ? customer.company || customer.name : "");
    setPreview(null); setSelected([]);
  };

  const title = draft ? (draft.mapped.millName || "Field report") : "Field report";
  const subtitle = draft ? [draft.formName, draft.day, draft.sourceLabel, draft.staffName].filter(Boolean).join(" · ") : undefined;
  const loading = query.loading && !draft;

  return (
    <Drawer title={title} subtitle={subtitle} onClose={onClose} width="max-w-6xl">
      {loading ? <p className="animate-pulse text-sm text-[var(--text-tertiary)]">Loading the submission…</p> : null}
      {error ? <p className="mb-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm font-semibold text-rose-600 dark:text-rose-400">{error}</p> : null}
      {notice ? <p className="mb-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400">{notice}</p> : null}
      {draft ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="min-w-0 space-y-4">
            {draft.status === "needs_review" && draft.reviewReasons.length > 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700 dark:text-amber-300">
                <strong>Needs review:</strong> {draft.reviewReasons.join(" · ")}
              </div>
            ) : null}
            {draft.status === "confirmed" ? (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">
                Confirmed as {draft.customerAction || "update"} by {draft.confirmedByName || draft.confirmedBy} on {draft.confirmedAt.slice(0, 10)}.
              </div>
            ) : null}
            {draft.status === "discarded" ? (
              <div className="rounded-xl border border-zinc-500/30 bg-zinc-500/10 px-3 py-2.5 text-sm text-[var(--text-secondary)]">
                Discarded: {draft.discardReason || "No reason given"}
              </div>
            ) : null}

            <section className="rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-extrabold text-[var(--text-primary)]">Customer match</h4>
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ring-1 ${
                  matchId
                    ? "bg-indigo-500/10 text-indigo-600 ring-indigo-500/30 dark:text-indigo-400"
                    : "bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-400"
                }`}>
                  {matchId ? matchName || "Matched customer" : draft.match.kind === "ambiguous" ? "Ambiguous match" : "New customer"}
                </span>
                {draft.match.source === "manual" ? <span className="text-xs text-[var(--text-tertiary)]">manual pick</span> : null}
                <span className="flex-1" />
                {editable ? <button type="button" className={smallBtn} disabled={busy} onClick={() => void rematch()}>Match again</button> : null}
                {editable && matchId ? <button type="button" className={smallBtn} onClick={() => pickCustomer(null)}>Clear match</button> : null}
              </div>
              {editable ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input className={`${input} min-w-[220px] flex-1`} value={searchQ} placeholder="Search company, contact or mobile"
                    onChange={(e) => setSearchQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} />
                  <button type="button" className={smallBtn} disabled={searching} onClick={() => void search()}>{searching ? "…" : "Search"}</button>
                </div>
              ) : null}
              {results.length > 0 ? (
                <div className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-[var(--border-card)]">
                  {results.map((customer) => (
                    <button key={customer.id} type="button" onClick={() => { pickCustomer(customer); setResults([]); }}
                      className="block w-full px-3 py-2 text-left text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-input)]">
                      <strong className="text-[var(--text-primary)]">{customer.company || customer.name}</strong>
                      {[customer.city, customer.region, customer.typeBase].filter(Boolean).length ? ` · ${[customer.city, customer.region, customer.typeBase].filter(Boolean).join(" · ")}` : ""}
                    </button>
                  ))}
                </div>
              ) : null}
              {draft.match.candidates.length > 0 && !matchId ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {draft.match.candidates.map((candidate) => (
                    <button key={candidate.id} type="button" className={smallBtn}
                      onClick={() => pickCustomer({ ...candidate, company: candidate.name, city: "" })}>
                      {candidate.name}{candidate.region ? ` · ${candidate.region}` : ""}
                    </button>
                  ))}
                </div>
              ) : null}
              {editable && !matchId ? (
                <label className="mt-2 flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                  <input type="checkbox" checked={allowFuzzy} onChange={(e) => { setAllowFuzzy(e.target.checked); setPreview(null); }} className="mt-0.5" />
                  <span>I checked the suggestions — this really is a new customer, not a near-name match.</span>
                </label>
              ) : null}
            </section>

            <DraftReviewSections
              draftId={draft.id}
              editable={editable}
              mapped={mapped}
              setMapped={setMapped}
              extra={extra}
              setExtra={setExtra}
              region={region}
              setRegion={setRegion}
              staffId={staffId}
              setStaffId={setStaffId}
              regionStaff={regionStaff}
              additionalContacts={additionalContacts}
              setAdditionalContacts={setAdditionalContacts}
              canAddContact={canAddContact}
              evidence={evidence}
              attachments={attachments}
              attachmentsLoading={loading}
              onEdited={() => { setDirty(true); setPreview(null); }}
            />
          </div>

          <DraftMergePanel
            preview={preview}
            selected={selected}
            setSelected={setSelected}
            busy={busy}
            editable={editable}
            canUpdate={canUpdate}
            canCreate={canCreate}
            canManage={canManage}
            dirty={dirty}
            onSave={() => void doSave()}
            onPreview={() => void openPreview()}
            onConfirm={() => void confirm()}
            onClearPreview={() => { setPreview(null); setSelected([]); }}
            onDiscard={() => setConfirmDiscard(true)}
          />
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmDiscard}
        title="Discard this field report?"
        message="The submission stays in the discarded list, but it will never write to the Customer Master."
        confirmLabel="Discard report"
        busy={busy}
        onConfirm={() => void doDiscard()}
        onCancel={() => { if (!busy) setConfirmDiscard(false); }}
      />
    </Drawer>
  );
}
