"use client";

import { useState } from "react";
import { AlertTriangle, FlaskConical, Loader2, Save, X } from "lucide-react";
import type {
  CustomLeadPreview,
  LeadSourceMapping,
  LeadSourceInput,
  PublicLeadSource,
} from "@/lib/lead-source-types";
import { CUSTOM_SOURCE_PRESETS, MAPPING_LABELS } from "@/lib/lead-source-utils";
import { cn } from "../ui";

const SAMPLE = JSON.stringify(
  {
    name: "Asha Verma",
    email: "asha@example.com",
    phone: "+91 98765 43210",
    company: "Verma Foods",
    subject: "Packaging enquiry",
    message: "Need 500 boxes delivered to Pune",
    submission_id: "form-1024",
  },
  null,
  2
);

const MAPPING_FIELDS: Array<keyof LeadSourceMapping> = [
  "externalId",
  "name",
  "phone",
  "email",
  "company",
  "message",
  "title",
  "occurredAt",
];

function presetMapping(preset: string): LeadSourceMapping {
  return { ...(CUSTOM_SOURCE_PRESETS.find((item) => item.id === preset)?.mapping || {}) };
}

export function LeadSourceForm({
  initial,
  onCancel,
  onSaved,
}: {
  initial?: PublicLeadSource;
  onCancel: () => void;
  onSaved: (source: PublicLeadSource) => void;
}) {
  const [name, setName] = useState(initial?.name || "");
  const [description, setDescription] = useState(initial?.description || "");
  const [preset, setPreset] = useState(initial?.preset || "custom");
  const [mapping, setMapping] = useState<LeadSourceMapping>(
    initial?.mapping && Object.keys(initial.mapping).length > 0 ? initial.mapping : {}
  );
  const [allowedIps, setAllowedIps] = useState((initial?.allowedIps || []).join(", "));
  const [dedupeWindowMinutes, setDedupeWindowMinutes] = useState(initial?.dedupeWindowMinutes ?? 10);
  const [cors, setCors] = useState(Boolean(initial?.cors));
  const [sample, setSample] = useState(SAMPLE);
  const [preview, setPreview] = useState<CustomLeadPreview | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function applyPreset(next: string) {
    setPreset(next);
    setMapping(presetMapping(next));
  }

  function setField(field: keyof LeadSourceMapping, value: string) {
    setMapping((current) => ({ ...current, [field]: value }));
  }

  async function runPreview() {
    setPreviewError("");
    setPreview(null);
    let payload: unknown;
    try {
      payload = JSON.parse(sample);
    } catch {
      setPreviewError("Sample must be valid JSON.");
      return;
    }
    try {
      const response = await fetch("/api/lead-sources/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload, mapping }),
      });
      const data = (await response.json()) as { preview?: CustomLeadPreview; error?: string };
      if (!response.ok || !data.preview) {
        setPreviewError(data.error || "Could not preview the payload.");
        return;
      }
      setPreview(data.preview);
    } catch {
      setPreviewError("Could not reach the server.");
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    const body: LeadSourceInput = {
      name,
      description,
      preset,
      mapping,
      allowedIps: allowedIps
        .split(/[,\n]/)
        .map((entry) => entry.trim())
        .filter(Boolean),
      dedupeWindowMinutes: Number(dedupeWindowMinutes),
      cors,
    };
    try {
      const response = await fetch(initial ? "/api/lead-sources/" + initial.id : "/api/lead-sources", {
        method: initial ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as { source?: PublicLeadSource; error?: string };
      if (!response.ok || !data.source) {
        setError(data.error || "Could not save the lead source.");
        return;
      }
      onSaved(data.source);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="app-card mb-5 overflow-hidden">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="text-[13px] font-semibold text-slate-900">
            {initial ? "Edit " + initial.name : "New lead source"}
          </h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            Every source gets its own webhook, so three forms stay three distinct sources in the inbox.
          </p>
        </div>
        <button type="button" onClick={onCancel} className="btn btn-ghost btn-sm">
          <X size={13} /> Close
        </button>
      </div>

      {error ? (
        <p className="mx-5 mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-[11px] text-rose-700">{error}</p>
      ) : null}

      <div className="grid grid-cols-1 gap-4 px-5 py-4 xl:grid-cols-[1fr_360px]">
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block">
              <span className="label">Source name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} className="input" placeholder="Pricing page form" />
            </label>
            <label className="block">
              <span className="label">Form preset</span>
              <select value={preset} onChange={(event) => applyPreset(event.target.value)} className="select">
                {CUSTOM_SOURCE_PRESETS.map((item) => (
                  <option key={item.id} value={item.id}>{item.label}</option>
                ))}
              </select>
            </label>
            <label className="block sm:col-span-2">
              <span className="label">Description (optional)</span>
              <input value={description} onChange={(event) => setDescription(event.target.value)} className="input" placeholder="Contact form on the pricing page" />
            </label>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[11px] font-semibold text-slate-700">Field mapping</p>
              <p className="text-[10px] text-slate-400">Blank = auto-detect from common field names</p>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {MAPPING_FIELDS.map((field) => (
                <label key={field} className="block">
                  <span className="text-[10px] text-slate-500">{MAPPING_LABELS[field]}</span>
                  <input
                    value={mapping[field] || ""}
                    onChange={(event) => setField(field, event.target.value)}
                    className="input mono text-[11px]"
                    placeholder="auto-detect"
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block">
              <span className="label">IP allowlist (optional)</span>
              <input value={allowedIps} onChange={(event) => setAllowedIps(event.target.value)} className="input mono text-[11px]" placeholder="203.0.113.4, 198.51.100.0/24" />
            </label>
            <label className="block">
              <span className="label">Duplicate window (minutes)</span>
              <input
                type="number"
                min={0}
                max={1440}
                value={dedupeWindowMinutes}
                onChange={(event) => setDedupeWindowMinutes(Number(event.target.value))}
                className="input mono"
              />
              <p className="hint mt-1">Retries of the same submission inside this window are ignored. 0 disables it.</p>
            </label>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3">
            <input type="checkbox" checked={cors} onChange={(event) => setCors(event.target.checked)} className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-emerald-500" />
            <span className="text-[10.5px] leading-relaxed text-slate-600">
              Allow browser (CORS) submissions. Only enable this when the form must post straight from the page —
              the webhook secret then becomes visible to anyone who can view the page source.
            </span>
          </label>
        </div>

        <aside className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold text-slate-700">Sample payload</p>
              <button type="button" onClick={() => void runPreview()} className="btn btn-ghost btn-sm">
                <FlaskConical size={12} /> Preview lead
              </button>
            </div>
            <textarea
              value={sample}
              onChange={(event) => setSample(event.target.value)}
              rows={9}
              className="input mono mt-2 text-[10.5px] leading-relaxed"
            />
            {previewError ? <p className="mt-2 text-[10.5px] text-rose-700">{previewError}</p> : null}
            {preview ? (
              <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Lead preview</p>
                <div className="mt-1.5 space-y-0.5 text-[10.5px] text-slate-600">
                  <p><span className="text-slate-400">Name:</span> {preview.contact.name || "—"}</p>
                  <p><span className="text-slate-400">Phone:</span> {preview.contact.phone || "—"}</p>
                  <p><span className="text-slate-400">Email:</span> {preview.contact.email || "—"}</p>
                  <p><span className="text-slate-400">Title:</span> {preview.title || "—"}</p>
                  <p><span className="text-slate-400">ID:</span> {preview.externalId || "auto"}</p>
                </div>
                {preview.warnings.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {preview.warnings.map((warning) => (
                      <li key={warning} className="flex items-start gap-1.5 text-[10px] leading-relaxed text-amber-700">
                        <AlertTriangle size={11} className="mt-0.5 shrink-0" /> {warning}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3 text-[10.5px] leading-relaxed text-slate-500">
            The webhook URL is generated after saving. Each submission creates a lead in the Global Inbox under this
            source and unifies the contact by phone or email.
          </div>
        </aside>
      </div>

      <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3.5">
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
        <button type="button" onClick={save} disabled={saving || !name.trim()} className={cn("btn btn-primary")}>
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? "Saving..." : initial ? "Save changes" : "Create source"}
        </button>
      </div>
    </section>
  );
}
