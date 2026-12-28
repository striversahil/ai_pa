"use client";

// Policy — the company rules HR defines once and attendance applies daily:
// late arrivals (allowance, window + how long a late may last), paid/unpaid
// leave allowances (per month or per year) and short leaves — plus the policy
// PDF copy.
import React, { useEffect, useRef, useState } from "react";
import PdfViewer from "../PdfViewer";
import { deletePolicyPdf, getHrPolicy, saveHrPolicy, uploadPolicyPdf } from "@/hr/api";
import { excessShortLeaves, latePenaltyDays, periodRange } from "@/hr/policy";
import { leaveTypeOptions, nextAllowanceLeaveType, paidDefaultFor } from "@/hr/leave-types";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { todayIST } from "@/hr/format";
import {
  EMPLOYMENT_TYPES, EMPLOYMENT_TYPE_LABEL,
  POLICY_APPLY_TO, POLICY_LATE_ACTIONS, POLICY_LATE_DURATION_ACTIONS, POLICY_LEAVE_EXCESS,
  POLICY_PERIODS, POLICY_SHORT_EXCESS,
  type EmploymentType, type HrLeaveType, type HrPolicy, type HrPolicyLateRule, type HrPolicyLeaveAllowance,
  type HrPolicyPdf, type HrPolicyShortLeave, type PolicyApplyTo, type PolicyLateAction,
  type PolicyLateDurationAction, type PolicyLeaveExcess, type PolicyPeriod, type PolicyShortExcess,
} from "@/hr/types";

const field = "rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2.5 py-1.5 text-xs outline-none focus:border-indigo-500";
const card = "rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-950";
const hint = "mt-1 text-[11px] text-zinc-500";

const LATE_ACTION_LABEL: Record<PolicyLateAction, string> = {
  half_day: "Deduct half a day",
  full_day: "Deduct a full day",
  warn: "Warn only (no deduction)",
};
const LATE_DURATION_LABEL: Record<PolicyLateDurationAction, string> = {
  late: "Stays Late",
  half_day: "Half day",
};
const APPLY_LABEL: Record<PolicyApplyTo, string> = {
  once: "Once in that period",
  each: "For every late after the limit",
};
const LEAVE_EXCESS_LABEL: Record<PolicyLeaveExcess, string> = {
  unpaid: "Extra days are unpaid",
  block: "Block approvals once used up",
};
const SHORT_EXCESS_LABEL: Record<PolicyShortExcess, string> = {
  unpaid_half_day: "Each extra short leave costs half a day",
  warn: "Warn only (no deduction)",
};
const PERIOD_LABEL: Record<PolicyPeriod, string> = { month: "Per month", year: "Per year" };

function ScopeSelect({ value, onChange }: { value: EmploymentType | null; onChange: (value: EmploymentType | null) => void }) {
  return (
    <select className={field} value={value ?? ""} onChange={(e) => onChange((e.target.value || null) as EmploymentType | null)}>
      <option value="">Everyone (company default)</option>
      {EMPLOYMENT_TYPES.map((type) => <option key={type} value={type}>{EMPLOYMENT_TYPE_LABEL[type]}</option>)}
    </select>
  );
}

function PeriodSelect({ value, onChange }: { value: PolicyPeriod; onChange: (value: PolicyPeriod) => void }) {
  return (
    <select className={field + " w-full"} value={value} onChange={(e) => onChange(e.target.value as PolicyPeriod)}>
      {POLICY_PERIODS.map((p) => <option key={p} value={p}>{PERIOD_LABEL[p]}</option>)}
    </select>
  );
}

function NumberField({ value, onChange, min = 0, max = 366 }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  return (
    <input type="number" min={min} max={max} step={1} className={field + " w-24"} value={value}
      onChange={(e) => onChange(Math.max(min, Math.min(max, Math.round(Number(e.target.value) || 0))))} />
  );
}

function sizeLabel(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  return Math.max(1, Math.round(bytes / 1024)) + " KB";
}

export default function PolicyTab({ leaveTypes = [] }: { leaveTypes?: HrLeaveType[] }) {
  const [draft, setDraft] = useState<HrPolicy | null>(null);
  const [saved, setSaved] = useState<HrPolicy | null>(null);
  const [updated, setUpdated] = useState<{ at: string | null; by: string | null }>({ at: null, by: null });
  const [pdf, setPdf] = useState<HrPolicyPdf | null>(null);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [viewPdf, setViewPdf] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const dirty = !!draft && JSON.stringify(draft) !== JSON.stringify(saved);
  useUnsavedWork("hr-policy", dirty && !busy);

  const load = async () => {
    const body = await getHrPolicy();
    setDraft(body.policy);
    setSaved(body.policy);
    setUpdated({ at: body.updatedAt, by: body.updatedBy });
    setPdf(body.pdf ?? null);
  };

  useEffect(() => {
    let alive = true;
    getHrPolicy()
      .then((body) => { if (alive) { setDraft(body.policy); setSaved(body.policy); setUpdated({ at: body.updatedAt, by: body.updatedBy }); setPdf(body.pdf ?? null); } })
      .catch((e) => { if (alive) setErr(e instanceof Error ? e.message : "Policy load failed"); });
    return () => { alive = false; };
  }, []);

  const patchLate = (patch: Partial<HrPolicyLateRule>) =>
    setDraft((d) => (d ? { ...d, lateRule: { ...d.lateRule, ...patch } } : d));
  const patchShort = (patch: Partial<HrPolicyShortLeave>) =>
    setDraft((d) => (d ? { ...d, shortLeave: { ...d.shortLeave, ...patch } } : d));
  const patchAllowance = (index: number, patch: Partial<HrPolicyLeaveAllowance>) =>
    setDraft((d) => d ? { ...d, leaveAllowances: d.leaveAllowances.map((row, i) => (i === index ? { ...row, ...patch } : row)) } : d);
  const addAllowance = () => {
    if (!draft) return;
    const next = nextAllowanceLeaveType(leaveTypes, draft.leaveAllowances.map((row) => row.leaveType));
    if (!next) {
      setErr("Every active leave type already has a company-wide allowance — edit that row or pick a different employment type.");
      return;
    }
    setErr(null);
    setNote(null);
    setDraft({
      ...draft,
      leaveAllowances: [...draft.leaveAllowances, {
        leaveType: next.code, paid: next.paidDefault, period: "month",
        paidDaysPerPeriod: next.paidDefault ? 1 : 0, maxDaysPerPeriod: 0,
        excess: "unpaid", employmentType: null,
      }],
    });
  };
  const removeAllowance = (index: number) => setDraft((d) => d ? {
    ...d, leaveAllowances: d.leaveAllowances.filter((_, i) => i !== index),
  } : d);

  const allowanceErrors = (draft?.leaveAllowances ?? []).map((row, index, list) => {
    if (row.maxDaysPerPeriod > 0 && row.paidDaysPerPeriod > row.maxDaysPerPeriod) {
      return "Paid days cannot exceed the total cap.";
    }
    const dup = list.some((other, i) => i !== index
      && other.leaveType === row.leaveType && (other.employmentType ?? "") === (row.employmentType ?? ""));
    return dup ? "This leave type already has an allowance for this scope." : null;
  });
  const hasRowErrors = allowanceErrors.some(Boolean);

  const save = async () => {
    if (!draft) return;
    if (hasRowErrors) { setErr("Fix the highlighted leave allowance rows before saving."); return; }
    setBusy(true); setErr(null); setNote(null);
    try {
      const body = await saveHrPolicy(draft);
      setDraft(body.policy);
      setSaved(body.policy);
      setUpdated({ at: body.updatedAt, by: body.updatedBy });
      setPdf(body.pdf ?? null);
      setNote("Policy saved — attendance uses it right away.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Save failed");
    } finally { setBusy(false); }
  };

  const uploadPdf = async (file: File) => {
    if (!file) return;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) { setErr("Only PDF files are accepted for the policy copy."); return; }
    setPdfBusy(true); setErr(null); setNote(null);
    try {
      await uploadPolicyPdf(file);
      await load();
      setNote("Policy PDF updated.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "PDF upload failed");
    } finally { setPdfBusy(false); }
  };

  const removePdf = async () => {
    setPdfBusy(true); setErr(null); setNote(null);
    try {
      await deletePolicyPdf();
      await load();
      setNote("Policy PDF removed.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Delete failed");
    } finally { setPdfBusy(false); }
  };

  if (!draft) {
    return (
      <div className={card}>
        {err ? <p className="text-sm text-rose-500">{err}</p> : <p className="text-sm text-zinc-500 animate-pulse">Loading policy…</p>}
      </div>
    );
  }

  const today = todayIST();
  const lateWindow = periodRange(draft.lateRule.period, today);
  const lateExample = latePenaltyDays(draft.lateRule, draft.lateRule.allowedLates + 2);
  const shortExample = excessShortLeaves(draft.shortLeave, draft.shortLeave.maxPerPeriod + 2);
  const freeAllowanceType = nextAllowanceLeaveType(leaveTypes, draft.leaveAllowances.map((row) => row.leaveType));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-indigo-500/20 bg-indigo-500/5 p-4">
        <div>
          <h3 className="text-sm font-extrabold">Company policy</h3>
          <p className="mt-1 max-w-2xl text-[11px] text-zinc-500">
            One policy for the whole company, with optional rules per employment type. Leave requests use these allowances;
            approved leave auto-fills Attendance; Records and Summary derive each day from punch time, shift and these rules.
            Approved leave stores its paid days at decision time — use Controller → Leave allowance re-sync to recalculate old approvals.
          </p>
          {updated.at && <p className="mt-1 text-[10px] text-zinc-400">Last saved {updated.at.slice(0, 16).replace("T", " ")}{updated.by ? " by " + updated.by : ""}</p>}
        </div>
        <button onClick={save} disabled={busy || hasRowErrors} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60">
          {busy ? "Saving…" : "Save policy"}
        </button>
      </div>
      {err && <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-500">{err}</div>}
      {note && <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">{note}</div>}

      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold">Policy document (PDF)</h4>
            <p className={hint}>Keep the signed/written policy as a PDF beside the rules. HR-only visibility.</p>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf"
            className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadPdf(f); e.target.value = ""; }}
          />
          <button onClick={() => fileRef.current?.click()} disabled={pdfBusy} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50">
            {pdfBusy ? "Working…" : pdf ? "Replace PDF" : "Upload PDF"}
          </button>
        </div>
        {pdf ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 px-3 py-2 dark:border-zinc-800">
            <span className="text-xs font-bold">{pdf.fileName}</span>
            <span className="text-[10px] text-zinc-500">{sizeLabel(pdf.size)}{pdf.uploadedBy ? " · " + pdf.uploadedBy : ""}</span>
            <span className="ml-auto flex items-center gap-1">
              <button onClick={() => setViewPdf(true)} className="rounded-lg bg-indigo-500/10 px-2.5 py-1 text-[11px] font-bold text-indigo-600 hover:bg-indigo-500/20 dark:text-indigo-400">View</button>
              <button onClick={() => void removePdf()} disabled={pdfBusy} className="rounded-lg px-2.5 py-1 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50">Remove</button>
            </span>
          </div>
        ) : (
          <p className="mt-3 rounded-lg border border-dashed border-zinc-300 px-3 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-700">No policy PDF uploaded yet.</p>
        )}
      </section>

      <section className={card}>
        <h4 className="text-sm font-bold">Late arrivals</h4>
        <p className={hint}>A check-in after the shift start + grace is auto-marked Late. This decides how long a late may last and what happens after the allowance.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[11px] font-semibold text-zinc-500">Late check-ins allowed
            <div className="mt-1"><NumberField value={draft.lateRule.allowedLates} onChange={(n) => patchLate({ allowedLates: n })} /></div>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Allowance period
            <div className="mt-1"><PeriodSelect value={draft.lateRule.period} onChange={(p) => patchLate({ period: p })} /></div>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Late allowed up to (minutes, 0 = no cap)
            <div className="mt-1"><NumberField value={draft.lateRule.maxLateMinutes} max={1440} onChange={(n) => patchLate({ maxLateMinutes: n })} /></div>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">If late longer than that
            <select className={field + " mt-1 w-full"} value={draft.lateRule.beyondDurationAction} onChange={(e) => patchLate({ beyondDurationAction: e.target.value as PolicyLateDurationAction })}>
              {POLICY_LATE_DURATION_ACTIONS.map((a) => <option key={a} value={a}>{LATE_DURATION_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">After the allowance
            <select className={field + " mt-1 w-full"} value={draft.lateRule.action} onChange={(e) => patchLate({ action: e.target.value as PolicyLateAction })}>
              {POLICY_LATE_ACTIONS.map((a) => <option key={a} value={a}>{LATE_ACTION_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Apply
            <select className={field + " mt-1 w-full"} value={draft.lateRule.applyTo} onChange={(e) => patchLate({ applyTo: e.target.value as PolicyApplyTo })}>
              {POLICY_APPLY_TO.map((a) => <option key={a} value={a}>{APPLY_LABEL[a]}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Applies to
            <div className="mt-1"><ScopeSelect value={draft.lateRule.employmentType} onChange={(v) => patchLate({ employmentType: v })} /></div>
          </label>
        </div>
        <p className="mt-3 text-[11px] text-zinc-500">
          Window ({draft.lateRule.period}): {lateWindow.start} → {lateWindow.end} · {draft.lateRule.maxLateMinutes > 0
            ? `late longer than ${draft.lateRule.maxLateMinutes} min → ${LATE_DURATION_LABEL[draft.lateRule.beyondDurationAction]}`
            : "no duration cap"} · Example: {draft.lateRule.allowedLates + 2} late days → {lateExample === 0 ? "no deduction" : lateExample + " day(s) deducted"}.
        </p>
      </section>

      <section className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h4 className="text-sm font-bold">Leave allowances</h4>
            <p className={hint}>Paid or unpaid leave per type, allowance per month or year. No row means the leave&apos;s own paid/unpaid setting decides.</p>
          </div>
          <button onClick={addAllowance} disabled={!freeAllowanceType} title={freeAllowanceType ? "Add an allowance for the next unused leave type" : "Every active leave type already has a company-wide allowance"} className="rounded-lg bg-zinc-100 px-3 py-1.5 text-[11px] font-bold text-zinc-600 hover:bg-zinc-200 disabled:opacity-40 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700">+ Add allowance</button>
        </div>
        {!freeAllowanceType && (
          <p className="mt-2 text-[10px] font-semibold text-zinc-500">Every active leave type already has a company-wide allowance — edit that row or use Controller to add a leave type.</p>
        )}
        {draft.leaveAllowances.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-zinc-300 px-3 py-4 text-center text-[11px] text-zinc-500 dark:border-zinc-700">No allowances yet — every approved leave keeps its own paid/unpaid setting.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {draft.leaveAllowances.map((row, index) => (
              <div key={index} className="space-y-1">
              <div className="grid gap-2 rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800 sm:grid-cols-2 lg:grid-cols-7">
                <label className="text-[10px] font-bold uppercase text-zinc-400">Leave type
                  <select className={field + " mt-1 w-full"} value={row.leaveType}
                    onChange={(e) => patchAllowance(index, { leaveType: e.target.value, paid: paidDefaultFor(e.target.value, leaveTypes) })}>
                    {leaveTypeOptions(leaveTypes, row.leaveType).map((type) => (
                      <option key={type.code} value={type.code}>{type.name}{type.active === false ? " (archived)" : ""}</option>
                    ))}
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Paid / unpaid
                  <select className={field + " mt-1 w-full"} value={row.paid ? "paid" : "unpaid"} onChange={(e) => patchAllowance(index, { paid: e.target.value === "paid" })}>
                    <option value="paid">Paid</option>
                    <option value="unpaid">Unpaid</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Period
                  <div className="mt-1"><PeriodSelect value={row.period} onChange={(p) => patchAllowance(index, { period: p })} /></div>
                </label>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Paid days
                  <div className="mt-1">
                    <input type="number" min={0} max={366} step={1} disabled={!row.paid} className={field + " w-24 disabled:opacity-50"} value={row.paid ? row.paidDaysPerPeriod : 0}
                      onChange={(e) => patchAllowance(index, { paidDaysPerPeriod: Math.max(0, Math.min(366, Math.round(Number(e.target.value) || 0))) })} />
                  </div>
                </label>
                <label className="text-[10px] font-bold uppercase text-zinc-400">Total cap (0 = none)
                  <div className="mt-1"><NumberField value={row.maxDaysPerPeriod} onChange={(n) => patchAllowance(index, { maxDaysPerPeriod: n })} /></div>
                </label>
                <label className="text-[10px] font-bold uppercase text-zinc-400">If exceeded
                  <select className={field + " mt-1 w-full"} value={row.excess} onChange={(e) => patchAllowance(index, { excess: e.target.value as PolicyLeaveExcess })}>
                    {POLICY_LEAVE_EXCESS.map((v) => <option key={v} value={v}>{LEAVE_EXCESS_LABEL[v]}</option>)}
                  </select>
                </label>
                <div className="flex flex-col gap-1">
                  <label className="text-[10px] font-bold uppercase text-zinc-400">Applies to
                    <div className="mt-1"><ScopeSelect value={row.employmentType} onChange={(v) => patchAllowance(index, { employmentType: v })} /></div>
                  </label>
                  <button onClick={() => removeAllowance(index)} className="self-start rounded-lg bg-rose-500/10 px-3 py-1 text-[10px] font-bold text-rose-500 hover:bg-rose-500/20">Remove</button>
                </div>
              </div>
              {allowanceErrors[index] && <p className="px-1 text-[10px] font-bold text-rose-500">{allowanceErrors[index]}</p>}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className={card}>
        <h4 className="text-sm font-bold">Short leaves</h4>
        <p className={hint}>A short leave is a couple of hours away from work; it is never a full absent day unless it exceeds the allowance.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[11px] font-semibold text-zinc-500">Short leaves allowed
            <div className="mt-1"><NumberField value={draft.shortLeave.maxPerPeriod} onChange={(n) => patchShort({ maxPerPeriod: n })} /></div>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Period
            <div className="mt-1"><PeriodSelect value={draft.shortLeave.period} onChange={(p) => patchShort({ period: p })} /></div>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">If exceeded
            <select className={field + " mt-1 w-full"} value={draft.shortLeave.excess} onChange={(e) => patchShort({ excess: e.target.value as PolicyShortExcess })}>
              {POLICY_SHORT_EXCESS.map((v) => <option key={v} value={v}>{SHORT_EXCESS_LABEL[v]}</option>)}
            </select>
          </label>
          <label className="text-[11px] font-semibold text-zinc-500">Applies to
            <div className="mt-1"><ScopeSelect value={draft.shortLeave.employmentType} onChange={(v) => patchShort({ employmentType: v })} /></div>
          </label>
        </div>
        <p className="mt-3 text-[11px] text-zinc-500">Example: {draft.shortLeave.maxPerPeriod + 2} short leaves ({draft.shortLeave.period}) → {shortExample === 0 ? "no deduction" : shortExample + " half day(s) unpaid"}.</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <p className="text-[11px] font-semibold text-zinc-500">{dirty ? "Unsaved policy changes" : "Policy up to date"}</p>
        <button onClick={save} disabled={busy || hasRowErrors} className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-500 disabled:opacity-60">
          {busy ? "Saving…" : "Save policy"}
        </button>
      </div>

      {viewPdf && pdf && <PdfViewer url={pdf.url} name={pdf.fileName} onClose={() => setViewPdf(false)} />}
    </div>
  );
}
