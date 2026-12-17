"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Info, Loader2, Save, X } from "lucide-react";
import { lintEmail } from "@/lib/email-utils";
import type { EmailCampaignRecord, PublicEmailSettings } from "@/lib/email-types";
import { cn } from "../ui";

export function EmailComposer({
  defaults,
  onClose,
  onCreated,
}: {
  defaults: PublicEmailSettings;
  onClose: () => void;
  onCreated: (campaign: EmailCampaignRecord) => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [preheader, setPreheader] = useState("");
  const [fromName, setFromName] = useState(defaults.fromName);
  const [fromEmail, setFromEmail] = useState(defaults.fromEmail);
  const [replyTo, setReplyTo] = useState(defaults.replyTo);
  const [htmlBody, setHtmlBody] = useState("");
  const [textBody, setTextBody] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const linter = useMemo(
    () => lintEmail({ subject, preheader, htmlBody, textBody }),
    [subject, preheader, htmlBody, textBody]
  );

  async function submit() {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/email/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          subject,
          preheader,
          fromName,
          fromEmail,
          replyTo,
          htmlBody,
          textBody,
        }),
      });
      const data = (await response.json()) as { campaign?: EmailCampaignRecord; error?: string };
      if (!response.ok || !data.campaign) {
        setError(data.error || "Could not save the email campaign.");
        return;
      }
      await onCreated(data.campaign);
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
          <h2 className="text-[13px] font-semibold text-slate-900">New email campaign</h2>
          <p className="mt-0.5 text-[10.5px] text-slate-400">
            Draft first. Checks below are advisory and never block saving or sending.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close composer" className="btn btn-ghost btn-sm">
          <X size={13} /> Close
        </button>
      </div>

      {error ? (
        <div className="mx-5 mt-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[11.5px] text-rose-700">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" />
          <span className="flex-1">{error}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 px-5 py-4 xl:grid-cols-[1fr_300px]">
        <div className="space-y-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="block">
              <span className="label">Campaign name</span>
              <input value={name} onChange={(event) => setName(event.target.value)} className="input" placeholder="Diwali offer — warm leads" />
            </label>
            <label className="block">
              <span className="label">Subject</span>
              <input value={subject} onChange={(event) => setSubject(event.target.value)} className="input" placeholder="A faster way to quote your customers" />
            </label>
            <label className="block sm:col-span-2">
              <span className="label">Preheader</span>
              <input value={preheader} onChange={(event) => setPreheader(event.target.value)} className="input" placeholder="Short inbox preview text" />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
            <label className="block">
              <span className="label">From name</span>
              <input value={fromName} onChange={(event) => setFromName(event.target.value)} className="input" placeholder="ap_flow" />
            </label>
            <label className="block">
              <span className="label">From email</span>
              <input value={fromEmail} onChange={(event) => setFromEmail(event.target.value)} className="input mono" placeholder="hello@yourdomain.com" />
            </label>
            <label className="block">
              <span className="label">Reply-to</span>
              <input value={replyTo} onChange={(event) => setReplyTo(event.target.value)} className="input mono" placeholder="sales@yourdomain.com" />
            </label>
          </div>

          <label className="block">
            <span className="label">HTML body</span>
            <textarea
              value={htmlBody}
              onChange={(event) => setHtmlBody(event.target.value)}
              rows={9}
              className="input mono text-[11px] leading-relaxed"
              placeholder={"<h2>Hi there</h2>\n<p>Write your email HTML here.</p>"}
            />
          </label>
          <label className="block">
            <span className="label">Plain-text body (fallback when HTML is empty)</span>
            <textarea
              value={textBody}
              onChange={(event) => setTextBody(event.target.value)}
              rows={5}
              className="input text-[11.5px] leading-relaxed"
              placeholder="Write a plain-text version, or leave blank to generate one from HTML."
            />
          </label>
        </div>

        <aside className="space-y-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-3">
            <div className="flex items-center gap-2">
              <Info size={13} className="text-slate-400" />
              <h3 className="text-[11.5px] font-semibold text-slate-700">Content linter</h3>
              <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-[9.5px] font-semibold text-slate-500 ring-1 ring-slate-200">
                Advisory only
              </span>
            </div>
            {linter.length === 0 ? (
              <p className="mt-2 text-[10.5px] leading-relaxed text-slate-500">
                No advisory notes right now. Nothing here ever blocks a save or send.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {linter.map((warning) => (
                  <li key={warning.code} className="flex items-start gap-2 text-[10.5px] leading-relaxed">
                    <span
                      className={cn(
                        "mt-0.5 rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-wide",
                        warning.level === "warning" ? "bg-amber-100 text-amber-700" : "bg-sky-100 text-sky-700"
                      )}
                    >
                      {warning.level}
                    </span>
                    <span className="flex-1 text-slate-600">{warning.message}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-[10.5px] leading-relaxed text-slate-500">
            Every email automatically includes an unsubscribe link, <span className="mono">List-Unsubscribe</span>{" "}
            and <span className="mono">List-Unsubscribe-Post: One-Click</span> headers, plus your footer address from
            Settings.
          </div>
        </aside>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-3.5">
        <p className="text-[10.5px] text-slate-400">
          A draft won&apos;t send anything until you press Start.
        </p>
        <div className="flex items-center gap-2">
          <button type="button" onClick={onClose} className="btn btn-ghost">
            Cancel
          </button>
          <button type="button" onClick={submit} disabled={saving} className="btn btn-primary">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
            {saving ? "Saving..." : "Save draft"}
          </button>
        </div>
      </div>
    </section>
  );
}
