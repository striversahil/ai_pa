"use client";

// DraftDialog — review one field submission, correct its mapping, choose the
// customer, then preview and confirm the exact Customer Master write.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Drawer } from "@/components/ui/Drawer";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import {
  confirmDraft, discardDraft, fetchDraft, fetchStaff, previewDraft,
  reviewDraft, searchCustomerChoices,
} from "@/field-reporting/api";
import {
  DRAFT_FIELDS, REGION_CODES, draftFieldLabel, targetLabel,
  type CustomerChoice, type FieldReportCapabilities, type FieldReportDraft,
  type PromotionPreview,
} from "@/field-reporting/types";

const input = "w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-[11px] text-[var(--text-primary)] outline-none focus:border-indigo-500";
const smallBtn = "rounded-lg border border-[var(--border-card)] px-2.5 py-1 text-[10px] font-bold text-[var(--text-secondary)] transition hover:bg-[var(--bg-input)] disabled:opacity-40";
const primaryBtn = "rounded-lg bg-brand-indigo px-3 py-1.5 text-[11px] font-bold text-white transition disabled:opacity-40";

function valueText(value: unknown): string {
  if (Array.isArray(value)) return value.join(", ");
  return value === null || value === undefined ? "" : String(value);
}

export default function DraftDialog({
  draftId, onClose, onChanged,
}: { draftId: string; onClose: () => void; onChanged: () => void }) {
  const [draft, setDraft] = useState<FieldReportDraft | null>(null);
  const [caps, setCaps] = useState<FieldReportCapabilities | null>(null);
  const [staff, setStaff] = useState<Array<{ id: string; name: string; region: string }>>([]);
  const [mapped, setMapped] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Array<{ key: string; label: string; value: string; type: string }>>([]);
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
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [body, members] = await Promise.all([fetchDraft(draftId), fetchStaff().catch(() => [])]);
      const d = body.draft;
      setDraft(d); setCaps(body.capabilities); setMapped({ ...d.mapped });
      setExtra(d.extra.map((row) => ({ ...row }))); setRegion(d.region);
      setStaffId(d.staffId); setMatchId(d.match.masterId); setMatchName(d.match.masterName);
      setMatchTouched(false); setPreview(null); setStaff(members);
    } catch (e: any) { setError(String(e?.message ?? e)); }
  }, [draftId]);

  useEffect(() => { void load(); }, [load]);

  const editable = !!caps?.canEdit && !!draft && (draft.status === "draft" || draft.status === "needs_review");
  const canUpdate = !!caps?.canConfirm;
  const canCreate = !!caps?.canCreate;
  const regionStaff = useMemo(() => staff.filter((row) => !region || !row.region || row.region === region), [staff, region]);

  const save = async (): Promise<FieldReportDraft | null> => {
    if (!draft || !editable) return draft;
    const body: Record<string, unknown> = {
      mapped, extra: Object.fromEntries(extra.map((row) => [row.key, row.value])),
      region, staffId,
    };
    if (matchTouched) body.customerId = matchId;
    const saved = await reviewDraft(draft.id, body);
    setDraft(saved.draft); setCaps(saved.capabilities);
    setMapped({ ...saved.draft.mapped }); setExtra(saved.draft.extra.map((row) => ({ ...row })));
    setRegion(saved.draft.region); setStaffId(saved.draft.staffId);
    setMatchId(saved.draft.match.masterId); setMatchName(saved.draft.match.masterName);
    setMatchTouched(false);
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
      setDraft(saved.draft); setMatchId(saved.draft.match.masterId);
      setMatchName(saved.draft.match.masterName); setMatchTouched(false);
      setPreview(null); setNotice("Matched again against the Customer Master."); onChanged();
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
    } catch (e: any) { setError(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };

  const confirm = async () => {
    if (!draft || !preview) return;
    setBusy(true); setError(null);
    try {
      const action = preview.action;
      await confirmDraft(draftId, { action, selectedTargets: selected, allowFuzzy });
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
    setMatchTouched(true); setMatchId(customer?.id ?? "");
    setMatchName(customer ? customer.company || customer.name : "");
    setPreview(null); setSelected([]);
  };

  const title = draft ? (draft.mapped.millName || "Field report") : "Field report";
  return (
    <Drawer title={title} subtitle={draft ? [draft.formName, draft.day, draft.sourceLabel].filter(Boolean).join(" · ") : undefined} onClose={onClose} width="max-w-3xl">
      {!draft && !error ? <p className="animate-pulse text-sm text-[var(--text-tertiary)]">Loading the submission…</p> : null}
      {error ? <p className="mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400">{error}</p> : null}
      {notice ? <p className="mb-2 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">{notice}</p> : null}
      {draft ? (
        <div className="space-y-4">
          {draft.status === "needs_review" && draft.reviewReasons.length > 0 ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
              <strong>Needs review:</strong> {draft.reviewReasons.join(" · ")}
            </div>
          ) : null}
          {draft.status === "confirmed" ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] text-emerald-700 dark:text-emerald-300">
              Confirmed as {draft.customerAction || "update"} by {draft.confirmedByName || draft.confirmedBy} on {draft.confirmedAt.slice(0, 10)}.
            </div>
          ) : null}

          <section>
            <h4 className="mb-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Customer match</h4>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${matchId ? "bg-indigo-500/10 text-indigo-600 ring-indigo-500/30 dark:text-indigo-400" : "bg-amber-500/10 text-amber-700 ring-amber-500/30 dark:text-amber-400"}`}>
                {matchId ? matchName || "Matched customer" : draft.match.kind === "ambiguous" ? "Ambiguous match" : "New customer"}
              </span>
              {draft.match.source === "manual" ? <span className="text-[10px] text-[var(--text-tertiary)]">manual pick</span> : null}
              <span className="flex-1" />
              {editable ? <button type="button" className={smallBtn} disabled={busy} onClick={() => void rematch()}>Match again</button> : null}
              {editable && matchId ? <button type="button" className={smallBtn} onClick={() => pickCustomer(null)}>Clear match</button> : null}
            </div>
            {editable ? (
              <div className="mt-2 flex items-center gap-1">
                <input className={input} value={searchQ} placeholder="Search company, contact or mobile"
                  onChange={(e) => setSearchQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void search(); }} />
                <button type="button" className={smallBtn} disabled={searching} onClick={() => void search()}>{searching ? "…" : "Search"}</button>
              </div>
            ) : null}
            {results.length > 0 ? (
              <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-[var(--border-card)]">
                {results.map((customer) => (
                  <button key={customer.id} type="button" onClick={() => { pickCustomer(customer); setResults([]); }}
                    className="block w-full px-2 py-1 text-left text-[10px] text-[var(--text-secondary)] hover:bg-[var(--bg-input)]">
                    <strong className="text-[var(--text-primary)]">{customer.company || customer.name}</strong>
                    {[customer.city, customer.region, customer.typeBase].filter(Boolean).length ? ` · ${[customer.city, customer.region, customer.typeBase].filter(Boolean).join(" · ")}` : ""}
                  </button>
                ))}
              </div>
            ) : null}
            {draft.match.candidates.length > 0 && !matchId ? (
              <div className="mt-2 flex flex-wrap gap-1">
                {draft.match.candidates.map((candidate) => (
                  <button key={candidate.id} type="button" className={smallBtn} onClick={() => pickCustomer({ ...candidate, company: candidate.name, city: "" })}>
                    {candidate.name}{candidate.region ? ` · ${candidate.region}` : ""}
                  </button>
                ))}
              </div>
            ) : null}
            {editable && !matchId ? (
              <label className="mt-2 flex items-start gap-1.5 text-[10px] text-[var(--text-secondary)]">
                <input type="checkbox" checked={allowFuzzy} onChange={(e) => { setAllowFuzzy(e.target.checked); setPreview(null); }} className="mt-0.5" />
                <span>I checked the suggestions — this really is a new customer, not a near-name match.</span>
              </label>
            ) : null}
          </section>

          <section>
            <div className="mb-1 flex items-center gap-2">
              <h4 className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]">Collected information</h4>
              <span className="text-[10px] text-[var(--text-tertiary)]">Edit anything the field staff typed incorrectly</span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              {DRAFT_FIELDS.map((field) => (
                <label key={field} className="flex flex-col gap-0.5">
                  <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{draftFieldLabel(field)}</span>
                  {field === "region" ? (
                    <select className={input} value={region} disabled={!editable}
                      onChange={(e) => { setRegion(e.target.value); setMapped((prev) => ({ ...prev, region: e.target.value })); setStaffId(""); setPreview(null); }}>
                      <option value="">— pick region —</option>
                      {REGION_CODES.map((code) => <option key={code} value={code}>{code}</option>)}
                    </select>
                  ) : (
                    <input className={input} value={mapped[field] ?? ""} disabled={!editable}
                      onChange={(e) => { setMapped((prev) => ({ ...prev, [field]: e.target.value })); setPreview(null); }} />
                  )}
                </label>
              ))}
              <label className="flex flex-col gap-0.5">
                <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Responsible field staff</span>
                <select className={input} value={staffId} disabled={!editable}
                  onChange={(e) => { setStaffId(e.target.value); setPreview(null); }}>
                  <option value="">— auto from region —</option>
                  {regionStaff.map((row) => <option key={row.id} value={row.id}>{row.name}{row.region ? ` · ${row.region}` : ""}</option>)}
                </select>
              </label>
            </div>
            {extra.length > 0 ? (
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {extra.map((row, index) => (
                  <label key={row.key} className="flex flex-col gap-0.5">
                    <span className="text-[9px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{row.label || row.key}</span>
                    <input className={input} value={row.value} disabled={!editable}
                      onChange={(e) => {
                        const next = [...extra]; next[index] = { ...row, value: e.target.value };
                        setExtra(next); setPreview(null);
                      }} />
                  </label>
                ))}
              </div>
            ) : null}
          </section>

          {editable ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] pt-3">
              <button type="button" className={smallBtn} disabled={busy} onClick={() => void doSave()}>Save draft</button>
              <button type="button" className={primaryBtn} disabled={busy} onClick={() => void openPreview()}>Preview customer update</button>
              <span className="flex-1" />
              {caps?.canManage ? <button type="button" className="text-[10px] font-bold text-rose-600 underline" disabled={busy} onClick={() => setConfirmDiscard(true)}>Discard</button> : null}
            </div>
          ) : null}

          {preview ? (
            <section className="rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-[11px] font-extrabold text-[var(--text-primary)]">
                  {preview.createNew ? "Create" : "Update"} {preview.customerName || draft.mapped.millName}
                </h4>
                <span className="flex-1" />
                <span className="text-[10px] text-[var(--text-tertiary)]">{preview.changes.length} mapped value{preview.changes.length === 1 ? "" : "s"}</span>
              </div>
              {preview.errors.length > 0 ? (
                <p className="mt-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-600 dark:text-rose-400">{preview.errors.join(" · ")}</p>
              ) : null}
              <div className="mt-2 divide-y divide-[var(--border-card)]">
                {preview.changes.map((change) => (
                  <label key={change.target} className={`flex items-start gap-2 py-1.5 ${change.blocked ? "opacity-60" : ""}`}>
                    <input type="checkbox" className="mt-0.5" checked={selected.includes(change.target)}
                      onChange={(e) => setSelected((prev) => e.target.checked ? [...new Set([...prev, change.target])] : prev.filter((target) => target !== change.target))} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[10px] font-bold text-[var(--text-primary)]">{change.label || targetLabel(change.target)}</span>
                      <span className="block break-words text-[10px] text-[var(--text-secondary)]">
                        {valueText(change.before) ? <s className="mr-1 opacity-60">{valueText(change.before)}</s> : null}
                        {valueText(change.after)}
                      </span>
                      {change.reason ? <span className="block text-[9px] font-semibold text-amber-600 dark:text-amber-400">{change.reason}</span> : null}
                    </span>
                    <span className="rounded-full bg-[var(--bg-card)] px-1.5 py-0.5 text-[8px] font-bold uppercase text-[var(--text-tertiary)]">{change.policy}</span>
                  </label>
                ))}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button type="button" className={primaryBtn} disabled={busy || preview.errors.length > 0 || selected.length === 0 || (preview.createNew ? !canCreate : !canUpdate)}
                  onClick={() => void confirm()}>
                  {preview.createNew ? "Create customer" : "Confirm update"}
                </button>
                {!canUpdate && !preview.createNew ? <span className="text-[10px] text-amber-600 dark:text-amber-400">Customer Master edit access required.</span> : null}
                {!canCreate && preview.createNew ? <span className="text-[10px] text-amber-600 dark:text-amber-400">Sales-head / root only.</span> : null}
                <button type="button" className={smallBtn} onClick={() => setPreview(null)}>Back</button>
              </div>
            </section>
          ) : null}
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
