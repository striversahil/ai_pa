"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Plus } from "lucide-react";

interface LeadFormOption {
  id: string;
  name: string;
  status?: string;
}

export function AdsLeadFormPicker({
  configured,
  value,
  onChange,
}: {
  configured: boolean;
  value: string;
  onChange: (id: string) => void;
}) {
  const [forms, setForms] = useState<LeadFormOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [newFormName, setNewFormName] = useState("");
  const [newFormQuestion, setNewFormQuestion] = useState("");
  const [privacyPolicyUrl, setPrivacyPolicyUrl] = useState("");
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (loaded || !configured) return;
    let active = true;
    setLoading(true);
    setError("");
    fetch("/api/ads/lead-forms", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json()) as { forms?: LeadFormOption[]; error?: string };
        if (!active) return;
        if (!response.ok) {
          setError(data.error || "Could not load lead forms from Meta.");
          return;
        }
        setForms(data.forms || []);
        if (!value && data.forms?.[0]) onChange(data.forms[0].id);
      })
      .catch(() => {
        if (active) setError("Could not reach the server for lead forms.");
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, loaded]);

  async function createLeadForm() {
    if (!newFormName.trim()) {
      setError("Add a name for the new lead form.");
      return;
    }
    setCreating(true);
    setError("");
    try {
      const response = await fetch("/api/ads/lead-forms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newFormName,
          customQuestion: newFormQuestion,
          privacyPolicyUrl: privacyPolicyUrl || undefined,
        }),
      });
      const data = (await response.json()) as { form?: LeadFormOption; error?: string };
      if (!response.ok || !data.form) {
        setError(data.error || "Could not create the lead form.");
        return;
      }
      setForms((current) => [data.form as LeadFormOption, ...current]);
      onChange(data.form.id);
      setNewFormName("");
      setNewFormQuestion("");
    } catch {
      setError("Could not reach the server.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-3">
      <div>
        <span className="label">Lead form</span>
        {loading ? (
          <div className="input flex items-center gap-2 text-[11px] text-slate-400">
            <Loader2 size={12} className="animate-spin" /> Loading forms...
          </div>
        ) : forms.length > 0 ? (
          <select value={value} onChange={(event) => onChange(event.target.value)} className="select">
            <option value="">Select a lead form</option>
            {forms.map((form) => (
              <option key={form.id} value={form.id}>
                {form.name} ({form.id})
              </option>
            ))}
          </select>
        ) : (
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            placeholder="Paste an existing Meta lead form ID"
            className="input mono"
          />
        )}
        <p className="hint mt-1">Existing lead forms from your Facebook Page, or paste a form ID.</p>
      </div>
      {error ? (
        <p className="flex items-start gap-1.5 text-[10.5px] text-amber-700">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" /> {error}
        </p>
      ) : null}
      <div className="rounded-xl border border-[var(--line)] bg-[#fafaf7] p-3.5">
        <p className="label mb-1.5">Create a new lead form (name + optional question)</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            value={newFormName}
            onChange={(event) => setNewFormName(event.target.value)}
            placeholder="Form name, e.g. Quote request"
            className="input text-[11.5px]"
          />
          <input
            value={newFormQuestion}
            onChange={(event) => setNewFormQuestion(event.target.value)}
            placeholder="Custom question (optional)"
            className="input text-[11.5px]"
          />
          <input
            value={privacyPolicyUrl}
            onChange={(event) => setPrivacyPolicyUrl(event.target.value)}
            placeholder="Privacy policy URL (recommended)"
            className="input text-[11.5px]"
          />
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" onClick={createLeadForm} disabled={creating || !configured} className="btn btn-ghost btn-sm">
            {creating ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Create lead form
          </button>
          <span className="text-[10px] text-slate-400">
            Includes full name, phone and email fields. Needs pages_manage_ads permission.
          </span>
        </div>
      </div>
    </div>
  );
}
