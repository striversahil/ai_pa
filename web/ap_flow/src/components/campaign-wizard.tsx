"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Info,
  Loader2,
  MessageSquare,
  Play,
  Rocket,
  ShieldCheck,
  UploadCloud,
  Users,
  X,
} from "lucide-react";
import type { ColumnMapping, ImportSummary, TemplateRecord } from "@/lib/types";
import { extractVariables } from "@/lib/template-payload";
import { estimateCost } from "@/lib/rates";
import { formatCurrency, formatNumber } from "@/lib/format";
import { TemplatePreview } from "./template-preview";
import { CategoryBadge } from "./status";
import { cn } from "./ui";

const STEPS = [
  { number: 1, label: "Template", note: "Choose approved content" },
  { number: 2, label: "Audience", note: "Upload and validate" },
  { number: 3, label: "Review", note: "Set pace and launch" },
];

function localDateTimeValue(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate()) +
    "T" +
    pad(date.getHours()) +
    ":" +
    pad(date.getMinutes())
  );
}

function StepHeader({ step, title, description, children }: {
  step: string;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="app-card overflow-hidden">
      <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
        <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-slate-900 text-[10.5px] font-semibold text-white">{step}</span>
        <div>
          <h2 className="text-[13.5px] font-semibold text-slate-900">{title}</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">{description}</p>
        </div>
      </div>
      <div className="space-y-4 px-5 py-4">{children}</div>
    </section>
  );
}

function MappingSelect({
  label,
  value,
  options,
  placeholder,
  onChange,
  required,
}: {
  label: string;
  value: string;
  options: string[];
  placeholder: string;
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div>
      <label className="label">
        {label} {required ? <span className="text-rose-500">*</span> : <span className="font-normal text-slate-400">(optional)</span>}
      </label>
      <div className="relative">
        <select value={value} onChange={(event) => onChange(event.target.value)} className="select appearance-none pr-8 text-[12px]">
          <option value="">{placeholder}</option>
          {options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        <ChevronDown size={13} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
      </div>
    </div>
  );
}

export function CampaignWizard({
  templates,
  defaultRate,
}: {
  templates: TemplateRecord[];
  defaultRate: number;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(1);
  const [templateId, setTemplateId] = useState(templates[0]?.id || "");
  const [file, setFile] = useState<File | null>(null);
  const [summary, setSummary] = useState<ImportSummary | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({ phone: "", vars: {} });
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [name, setName] = useState("");
  const [rate, setRate] = useState(defaultRate || 10);
  const [startNow, setStartNow] = useState(true);
  const [scheduleMode, setScheduleMode] = useState(false);
  const [scheduledAt, setScheduledAt] = useState(() => localDateTimeValue(new Date(Date.now() + 60 * 60 * 1000)));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");

  const template = templates.find((item) => item.id === templateId) || null;
  const variables = useMemo(() => (template ? extractVariables(template.body_text) : []), [template]);
  const mediaHeader = template ? ["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type) : false;
  const hasMediaHeader = Boolean(template && mediaHeader);
  const validRows = summary?.import.valid_rows || 0;
  const cost = template && summary ? estimateCost(template.category, validRows) : 0;
  const progress = summary ? Math.round((summary.import.valid_rows / Math.max(1, summary.import.total_rows)) * 100) : 0;

  function chooseTemplate(id: string) {
    setTemplateId(id);
    setSummary(null);
    setFile(null);
    setMapping({ phone: "", vars: {} });
    setDirty(false);
    setError("");
    if (fileRef.current) fileRef.current.value = "";
  }

  async function upload() {
    if (!file) return setError("Choose an Excel or CSV file first.");
    if (!template) return setError("Choose a template first.");
    setUploading(true);
    setError("");
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("templateId", template.id);
      const response = await fetch("/api/imports", { method: "POST", body: form });
      const data = (await response.json()) as { import?: ImportSummary; error?: string };
      if (!response.ok || !data.import) {
        setError(data.error || "Could not read the file.");
        return;
      }
      setSummary(data.import);
      const initial = data.import.import.mapping || ({} as ColumnMapping);
      setMapping({ phone: initial.phone || "", vars: initial.vars || {}, media: initial.media, optIn: initial.optIn });
      setDirty(false);
      if (!name) {
        const stamp = new Date().toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
        setName(template.name.replace(/_/g, " ") + " — " + stamp);
      }
    } catch {
      setError("Could not reach the server while uploading.");
    } finally {
      setUploading(false);
    }
  }

  async function applyMapping() {
    if (!summary) return;
    if (!mapping.phone) return setError("Map the phone column before validating.");
    setValidating(true);
    setError("");
    try {
      const response = await fetch("/api/imports/" + summary.import.id + "/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mapping }),
      });
      const data = (await response.json()) as { import?: ImportSummary; error?: string };
      if (!response.ok || !data.import) {
        setError(data.error || "Could not validate the mapping.");
        return;
      }
      setSummary(data.import);
      setDirty(false);
    } catch {
      setError("Could not reach the server while validating.");
    } finally {
      setValidating(false);
    }
  }

  async function create() {
    if (!template || !summary) return;
    if (!name.trim()) return setError("Name the campaign.");
    if (validRows === 0) return setError("There are no valid recipients to send to.");
    let scheduledIso = "";
    if (scheduleMode) {
      const target = new Date(scheduledAt);
      if (!scheduledAt || Number.isNaN(target.getTime())) return setError("Choose a valid schedule date and time.");
      if (target.getTime() <= Date.now()) return setError("Schedule time must be in the future.");
      scheduledIso = target.toISOString();
    }
    setCreating(true);
    setError("");
    try {
      const response = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          templateId: template.id,
          importId: summary.import.id,
          rate,
          start: startNow && !scheduleMode,
        }),
      });
      const data = (await response.json()) as { campaign?: { id: string }; error?: string };
      if (!response.ok || !data.campaign) {
        setError(data.error || "Could not create the campaign.");
        return;
      }
      if (scheduleMode) {
        const scheduleResponse = await fetch("/api/schedules", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Launch " + name.trim(),
            kind: "whatsapp.campaign.action",
            targetId: data.campaign.id,
            payload: { action: "start" },
            runAt: scheduledIso,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
            scheduleType: "once",
          }),
        });
        const scheduleData = (await scheduleResponse.json()) as { error?: string };
        if (!scheduleResponse.ok) {
          setError(scheduleData.error || "Campaign created, but the schedule could not be saved. Schedule it from the campaign page.");
          return;
        }
      }
      router.push("/campaigns/" + data.campaign.id);
      router.refresh();
    } catch {
      setError("Could not reach the server while creating the campaign.");
    } finally {
      setCreating(false);
    }
  }

  const canNext = step === 1 ? Boolean(template) : step === 2 ? Boolean(summary && validRows > 0 && !dirty) : true;

  return (
    <div className="fade-up">
      <Link href="/campaigns" className="mb-5 inline-flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500 hover:text-slate-800">
        <ArrowLeft size={13} /> Campaigns
      </Link>

      <div className="mb-6">
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.15em] text-emerald-600">Campaign builder</p>
        <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-slate-900">Launch a WhatsApp campaign</h1>
        <p className="mt-1.5 max-w-xl text-[12.5px] leading-relaxed text-slate-500">
          Three steps: choose an approved template, validate your Excel audience, then review and send.
        </p>
      </div>

      <div className="mb-5 flex items-center gap-2 overflow-x-auto pb-1">
        {STEPS.map((item, index) => {
          const active = step === item.number;
          const done = step > item.number;
          return (
            <div key={item.number} className="flex items-center gap-2">
              <button
                type="button"
                disabled={item.number > step}
                onClick={() => item.number < step && setStep(item.number)}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition",
                  active ? "border-emerald-300 bg-emerald-50/80" : done ? "border-slate-200 bg-white" : "border-transparent bg-transparent"
                )}
              >
                <span className={cn("grid h-6 w-6 place-items-center rounded-full text-[10px] font-semibold", active ? "bg-emerald-500 text-white" : done ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-400")}>
                  {done ? <Check size={11} strokeWidth={3} /> : item.number}
                </span>
                <div>
                  <p className={cn("text-[11px] font-semibold", active ? "text-emerald-800" : done ? "text-slate-700" : "text-slate-400")}>{item.label}</p>
                  <p className="hidden text-[9.5px] text-slate-400 sm:block">{item.note}</p>
                </div>
              </button>
              {index < STEPS.length - 1 ? <div className={cn("h-px w-4 sm:w-8", step > item.number ? "bg-slate-300" : "bg-slate-200")} /> : null}
            </div>
          );
        })}
      </div>

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[12px] text-rose-700">
          <Info size={15} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError("")} aria-label="Dismiss"><X size={14} /></button>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.8fr)]">
        <div className="space-y-4">
          {step === 1 ? (
            <StepHeader step="1" title="Choose an approved template" description="Only Meta-approved templates can be sent. Utility templates are best for transactional updates.">
              <div className="space-y-2">
                {templates.map((item) => {
                  const selected = item.id === templateId;
                  const count = extractVariables(item.body_text).length;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => chooseTemplate(item.id)}
                      className={cn(
                        "flex w-full items-start gap-3 rounded-xl border p-3.5 text-left transition",
                        selected ? "border-emerald-400 bg-emerald-50/50 ring-1 ring-emerald-300" : "border-slate-200 bg-white hover:border-slate-300"
                      )}
                    >
                      <span className={cn("mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full border", selected ? "border-emerald-500 bg-emerald-500 text-white" : "border-slate-300 bg-white")}>
                        {selected ? <Check size={9} strokeWidth={3} /> : null}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="mono text-[12px] font-semibold text-slate-800">{item.name}</span>
                          <CategoryBadge category={item.category} />
                          <span className="rounded bg-white/80 px-1.5 py-0.5 text-[9px] text-slate-400 ring-1 ring-slate-200">{item.language}</span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{item.body_text.replace(/\n+/g, " ")}</p>
                        <div className="mt-2 flex items-center gap-3 text-[9.5px] text-slate-400">
                          <span>{count} variable{count === 1 ? "" : "s"}</span>
                          <span>{item.buttons.length} button{item.buttons.length === 1 ? "" : "s"}</span>
                          {item.header_type !== "NONE" ? <span>{item.header_type.toLowerCase()} header</span> : null}
                        </div>
                      </div>
                      {selected ? <span className="shrink-0 rounded-full bg-emerald-500 px-2 py-0.5 text-[9px] font-semibold text-white">Selected</span> : null}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-3.5 py-3">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-emerald-500" />
                <p className="text-[10.5px] leading-relaxed text-slate-500">
                  Every recipient must have opted in. ap_flow removes numbers from your audience that previously replied STOP.
                </p>
              </div>
            </StepHeader>
          ) : null}

          {step === 2 ? (
            <>
              <StepHeader step="2" title="Upload your audience" description="Use .xlsx or .csv. The first row must contain headers; one row per recipient.">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/60 px-3.5 py-2.5">
                  <div className="flex items-center gap-2 text-[11px] text-slate-500">
                    <FileSpreadsheet size={14} className="text-emerald-600" />
                    Need the right columns?
                  </div>
                  <a href={"/api/sample-excel" + (template ? "?templateId=" + template.id : "")} className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-700 hover:text-emerald-800">
                    <Download size={11} /> Download sample
                  </a>
                </div>

                <label className={cn("flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-5 py-8 text-center transition", file ? "border-emerald-300 bg-emerald-50/40" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50/50")}>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".xlsx,.csv"
                    className="sr-only"
                    onChange={(event) => {
                      const selected = event.target.files?.[0] || null;
                      setFile(selected);
                      setError("");
                    }}
                  />
                  <div className={cn("grid h-10 w-10 place-items-center rounded-xl", file ? "bg-emerald-100 text-emerald-600" : "bg-slate-100 text-slate-400")}>
                    <UploadCloud size={19} />
                  </div>
                  <p className="mt-2.5 text-[12px] font-medium text-slate-700">{file ? file.name : "Drop your Excel file here, or click to browse"}</p>
                  <p className="mt-1 text-[10px] text-slate-400">{file ? (file.size / 1024).toFixed(1) + " KB · ready to process" : "Up to 50,000 rows · .xlsx and .csv"}</p>
                </label>

                <div className="flex items-center justify-between gap-3">
                  <p className="hint">Phone, variables, media URL and opt-in are mapped automatically.</p>
                  <button type="button" onClick={upload} disabled={!file || uploading} className="btn btn-dark btn-sm shrink-0">
                    {uploading ? <Loader2 size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                    {uploading ? "Reading file..." : summary ? "Replace file" : "Upload & map"}
                  </button>
                </div>
              </StepHeader>

              {summary ? (
                <>
                  <section className="app-card overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                      <div>
                        <h2 className="text-[12.5px] font-semibold text-slate-900">Audience quality</h2>
                        <p className="mt-0.5 text-[10.5px] text-slate-400">{summary.import.filename}</p>
                      </div>
                      <span className={cn("rounded-full px-2 py-0.5 text-[9.5px] font-semibold", progress >= 80 ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700")}>{progress}% valid</span>
                    </div>
                    <div className="grid grid-cols-2 divide-x divide-slate-100 border-b border-slate-100 sm:grid-cols-4">
                      {[
                        { label: "Total rows", value: summary.import.total_rows, tone: "text-slate-900" },
                        { label: "Ready", value: summary.import.valid_rows, tone: "text-emerald-600" },
                        { label: "Needs fixing", value: summary.import.invalid_rows, tone: "text-rose-600" },
                        { label: "Opted out", value: summary.import.suppressed_rows, tone: "text-amber-600" },
                      ].map((item) => (
                        <div key={item.label} className="px-4 py-3.5">
                          <p className="text-[9.5px] uppercase tracking-wide text-slate-400">{item.label}</p>
                          <p className={cn("mt-0.5 text-[18px] font-semibold tabular-nums", item.tone)}>{formatNumber(item.value)}</p>
                        </div>
                      ))}
                    </div>
                    <div className="px-5 py-3">
                      <p className="hint">
                        Rows that are invalid or opted out are excluded automatically. You can download the full error report after validation.
                      </p>
                    </div>
                  </section>

                  <StepHeader step="2b" title="Map columns" description="Auto-mapping is usually right. Adjust anything before validating.">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <MappingSelect
                        label="Phone number"
                        value={mapping.phone}
                        options={summary.import.headers}
                        placeholder="Choose the phone column"
                        onChange={(value) => { setMapping((current) => ({ ...current, phone: value })); setDirty(true); }}
                        required
                      />
                      {variables.map((variable, index) => (
                        <MappingSelect
                          key={variable}
                          label={"Variable {{" + variable + "}}"}
                          value={mapping.vars?.[variable] || ""}
                          options={summary.import.headers}
                          placeholder={"Column " + (index + 1)}
                          onChange={(value) => { setMapping((current) => ({ ...current, vars: { ...(current.vars || {}), [variable]: value } })); setDirty(true); }}
                          required
                        />
                      ))}
                      {hasMediaHeader ? (
                        <MappingSelect
                          label="Media URL"
                          value={mapping.media || ""}
                          options={summary.import.headers}
                          placeholder="Use template default"
                          onChange={(value) => { setMapping((current) => ({ ...current, media: value || undefined })); setDirty(true); }}
                        />
                      ) : null}
                      <MappingSelect
                        label="Opt-in column"
                        value={mapping.optIn || ""}
                        options={summary.import.headers}
                        placeholder="Assume opted in"
                        onChange={(value) => { setMapping((current) => ({ ...current, optIn: value || undefined })); setDirty(true); }}
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className={cn("text-[10.5px]", dirty ? "font-medium text-amber-600" : "text-slate-400")}>
                        {dirty ? "Mapping changed — validate again to refresh counts." : "Mapping is up to date."}
                      </p>
                      <div className="flex items-center gap-2">
                        <a href={"/api/imports/" + summary.import.id + "/export"} className="btn btn-ghost btn-sm"><Download size={12} /> Error report</a>
                        <button type="button" onClick={applyMapping} disabled={validating || !dirty} className="btn btn-dark btn-sm">
                          {validating ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                          {validating ? "Validating..." : "Validate mapping"}
                        </button>
                      </div>
                    </div>
                  </StepHeader>

                  <section className="app-card overflow-hidden">
                    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
                      <div>
                        <h2 className="text-[12.5px] font-semibold text-slate-900">Recipient preview</h2>
                        <p className="mt-0.5 text-[10.5px] text-slate-400">First {summary.preview.length} rows after validation</p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-[10px] text-slate-400"><Users size={11} /> {formatNumber(summary.import.valid_rows)} ready</span>
                    </div>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead><tr><th>Row</th><th>Phone</th><th>Variables</th><th>Status</th></tr></thead>
                        <tbody>
                          {summary.preview.map((row) => (
                            <tr key={row.row_number}>
                              <td className="text-[10.5px] text-slate-400">{row.row_number}</td>
                              <td className="mono text-[10.5px]">{row.phone || "—"}</td>
                              <td className="max-w-[220px] truncate text-[10.5px] text-slate-500">{Object.values(row.params || {}).join(" · ") || "—"}</td>
                              <td>
                                <span className={cn("inline-flex rounded-full px-1.5 py-0.5 text-[9px] font-semibold", row.status === "VALID" ? "bg-emerald-50 text-emerald-700" : row.status === "SUPPRESSED" ? "bg-amber-50 text-amber-700" : "bg-rose-50 text-rose-700")}>
                                  {row.status.charAt(0) + row.status.slice(1).toLowerCase()}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {summary.errors.length > 0 ? (
                    <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 px-4 py-3.5">
                      <p className="text-[11px] font-semibold text-rose-800">{summary.errors.length} row{summary.errors.length === 1 ? "" : "s"} need attention</p>
                      <ul className="mt-1.5 space-y-0.5 text-[10.5px] text-rose-700">
                        {summary.errors.slice(0, 4).map((item) => <li key={item.row_number}>Row {item.row_number}: {item.error}</li>)}
                      </ul>
                      {summary.errors.length > 4 ? <p className="mt-1 text-[10px] text-rose-500">+ {summary.errors.length - 4} more in the error report</p> : null}
                    </div>
                  ) : null}
                </>
              ) : null}
            </>
          ) : null}

          {step === 3 ? (
            <>
              <StepHeader step="3" title="Name, pace and launch" description="Choose a comfortable sending rate. WhatsApp throughput limits still apply.">
                <div>
                  <label className="label" htmlFor="campaign-name">Campaign name</label>
                  <input id="campaign-name" value={name} onChange={(event) => setName(event.target.value)} className="input" placeholder="November order updates" />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="label mb-0" htmlFor="rate">Sending rate</label>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">{rate} msg/sec</span>
                  </div>
                  <input id="rate" type="range" min={1} max={50} step={1} value={rate} onChange={(event) => setRate(Number(event.target.value))} className="w-full accent-emerald-500" />
                  <div className="mt-1 flex justify-between text-[9px] text-slate-400"><span>1 · cautious</span><span>50 · maximum</span></div>
                  <p className="hint mt-1.5">A slower start protects quality if your audience is cold. Meta's default throughput is 80 messages/sec.</p>
                </div>
                <div>
                  <span className="label">When to send</span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <button type="button" onClick={() => { setStartNow(true); setScheduleMode(false); }} className={cn("rounded-xl border px-3.5 py-3 text-left", startNow && !scheduleMode ? "border-emerald-400 bg-emerald-50/60" : "border-slate-200 bg-white")}>
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold text-slate-800"><Play size={13} className="text-emerald-600" /> Start immediately</div>
                      <p className="mt-1 text-[10px] text-slate-400">Queue the campaign and begin sending now.</p>
                    </button>
                    <button type="button" onClick={() => { setStartNow(false); setScheduleMode(false); }} className={cn("rounded-xl border px-3.5 py-3 text-left", !startNow && !scheduleMode ? "border-emerald-400 bg-emerald-50/60" : "border-slate-200 bg-white")}>
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold text-slate-800"><FileSpreadsheet size={13} className="text-slate-500" /> Save as draft</div>
                      <p className="mt-1 text-[10px] text-slate-400">Create it now and launch from the campaign page.</p>
                    </button>
                    <button type="button" onClick={() => { setStartNow(false); setScheduleMode(true); }} className={cn("rounded-xl border px-3.5 py-3 text-left", scheduleMode ? "border-emerald-400 bg-emerald-50/60" : "border-slate-200 bg-white")}>
                      <div className="flex items-center gap-2 text-[11.5px] font-semibold text-slate-800"><CalendarClock size={13} className="text-sky-600" /> Schedule launch</div>
                      <p className="mt-1 text-[10px] text-slate-400">Create as draft and start automatically at a chosen time.</p>
                    </button>
                  </div>
                  {scheduleMode ? (
                    <div className="mt-3 max-w-xs">
                      <label className="label" htmlFor="campaign-schedule-at">Launch date and time (your timezone)</label>
                      <input
                        id="campaign-schedule-at"
                        type="datetime-local"
                        className="input"
                        value={scheduledAt}
                        onChange={(event) => setScheduledAt(event.target.value)}
                      />
                    </div>
                  ) : null}
                </div>
              </StepHeader>

              <section className="app-card overflow-hidden">
                <div className="border-b border-slate-100 px-5 py-3.5"><h2 className="text-[12.5px] font-semibold text-slate-900">Final check</h2></div>
                <dl className="divide-y divide-slate-100 text-[11.5px]">
                  {[
                    ["Template", template?.name || "—"],
                    ["Category", template?.category || "—"],
                    ["Audience", formatNumber(validRows) + " valid recipients"],
                    ["Estimated cost", formatCurrency(cost)],
                    ["Rate", rate + " messages / second"],
                    ["Estimated duration", validRows > 0 ? Math.max(1, Math.ceil(validRows / rate / 60)) + " min" : "—"],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-4 px-5 py-2.5">
                      <dt className="text-slate-400">{label}</dt>
                      <dd className="text-right font-medium text-slate-700">{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>

              <div className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3.5">
                <ShieldCheck size={15} className="mt-0.5 shrink-0 text-amber-600" />
                <p className="text-[10.5px] leading-relaxed text-amber-800">
                  <span className="font-semibold">Before you launch:</span> every contact must have opted in to receive
                  messages from your business. Marketing templates can only be sent to users who consented.
                </p>
              </div>
            </>
          ) : null}

          <div className="flex items-center justify-between gap-3 pt-1">
            <button type="button" onClick={() => setStep((value) => Math.max(1, value - 1))} disabled={step === 1 || creating} className="btn btn-ghost">
              <ArrowLeft size={14} /> Back
            </button>
            {step < 3 ? (
              <button type="button" onClick={() => setStep((value) => value + 1)} disabled={!canNext} className="btn btn-primary">
                Continue <ArrowRight size={14} />
              </button>
            ) : (
              <button type="button" onClick={create} disabled={creating || validRows === 0} className="btn btn-primary">
                {creating ? <Loader2 size={14} className="animate-spin" /> : <Rocket size={14} />}
                {creating ? "Creating..." : scheduleMode ? "Create & schedule launch" : startNow ? "Create & start sending" : "Create draft"}
              </button>
            )}
          </div>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-6 xl:self-start">
          {template ? (
            <div className="app-card overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <div>
                  <p className="text-[11.5px] font-semibold text-slate-800">Template preview</p>
                  <p className="mt-0.5 text-[10px] text-slate-400">{template.name}</p>
                </div>
                <CategoryBadge category={template.category} />
              </div>
              <div className="flex justify-center bg-[#e9edf2] px-3 py-5">
                <TemplatePreview template={template} />
              </div>
            </div>
          ) : null}

          <div className="app-card overflow-hidden">
            <div className="border-b border-slate-100 px-4 py-3.5">
              <p className="text-[11.5px] font-semibold text-slate-800">Campaign summary</p>
            </div>
            <div className="space-y-3 px-4 py-4 text-[11px]">
              <div className="flex items-center justify-between"><span className="text-slate-400">Template</span><span className="max-w-[150px] truncate font-medium text-slate-700">{template?.name || "Not chosen"}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">Audience</span><span className="font-medium tabular-nums text-slate-700">{summary ? formatNumber(validRows) : "—"}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">Excluded</span><span className="font-medium tabular-nums text-slate-700">{summary ? formatNumber(summary.import.invalid_rows + summary.import.suppressed_rows) : "—"}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">Estimated cost</span><span className="font-medium text-slate-700">{summary ? formatCurrency(cost) : "—"}</span></div>
              <div className="flex items-center justify-between"><span className="text-slate-400">Rate</span><span className="font-medium text-slate-700">{rate} / sec</span></div>
              <div className="border-t border-slate-100 pt-3">
                <div className="flex items-center justify-between text-[10px] text-slate-400"><span>Audience readiness</span><span>{summary ? progress : 0}%</span></div>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: (summary ? progress : 0) + "%" }} />
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3">
            <MessageSquare size={13} className="mt-0.5 shrink-0 text-slate-400" />
            <p className="text-[10px] leading-relaxed text-slate-400">
              Sends run in the background. You can pause or cancel any time from the campaign page.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
