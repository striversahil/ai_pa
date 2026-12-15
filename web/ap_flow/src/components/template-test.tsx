"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowUpRight, CheckCircle2, FlaskConical, Send, ShieldAlert } from "lucide-react";
import type { TemplateRecord } from "@/lib/types";
import { extractVariables, previewBody } from "@/lib/template-payload";

interface TestResult {
  conversationId: string;
  wamid: string;
  status: string;
}

export function TemplateTest({ template }: { template: TemplateRecord }) {
  const variables = extractVariables(template.body_text);
  const [to, setTo] = useState("");
  const [params, setParams] = useState<Record<string, string>>(
    Object.fromEntries(variables.map((key) => [key, template.samples?.[key] || ""]))
  );
  const [mediaUrl, setMediaUrl] = useState(template.header_media_url || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const mediaHeader = ["IMAGE", "VIDEO", "DOCUMENT"].includes(template.header_type);
  const complete = Boolean(to.trim()) && variables.every((key) => params[key]?.trim());

  async function sendTest() {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const response = await fetch("/api/templates/" + template.id + "/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, params, mediaUrl }),
      });
      const data = (await response.json()) as TestResult & { error?: string };
      if (!response.ok) {
        setError(data.error || "Could not send the test template.");
        return;
      }
      setResult(data);
    } catch {
      setError("Could not send the test template.");
    } finally {
      setBusy(false);
    }
  }

  if (template.status !== "APPROVED") {
    return (
      <section className="app-card overflow-hidden">
        <div className="flex items-start gap-3 p-4">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-600">
            <ShieldAlert size={16} />
          </div>
          <div>
            <h2 className="text-[12.5px] font-semibold text-[var(--ink)]">Test this template</h2>
            <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
              Test sends unlock after Meta approves this template. Current status: {template.status.toLowerCase()}.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="app-card overflow-hidden">
      <div className="border-b border-[var(--line)] px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--ink)]">
            <FlaskConical size={14} className="text-[#71861d]" /> Test this template
          </h2>
          <span className="rounded-full bg-[var(--brand-soft)] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[#596b13]">
            Live send
          </span>
        </div>
        <p className="mt-1 text-[10.5px] leading-relaxed text-[var(--muted)]">
          Send the approved template to a WhatsApp number and view it in the inbox.
        </p>
      </div>

      <div className="space-y-3 p-4">
        <label className="block">
          <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
            Recipient number
          </span>
          <input
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder="+91 98765 43210"
            className="input h-9 w-full text-[12px]"
            inputMode="tel"
          />
        </label>

        {variables.map((key) => (
          <label key={key} className="block">
            <span className="mb-1.5 block font-mono text-[10px] text-[var(--muted)]">{"{{" + key + "}}"}</span>
            <input
              value={params[key] || ""}
              onChange={(event) => setParams((current) => ({ ...current, [key]: event.target.value }))}
              className="input h-9 w-full text-[12px]"
              placeholder={"Sample: " + (template.samples?.[key] || "")}
            />
          </label>
        ))}

        {mediaHeader ? (
          <label className="block">
            <span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
              {template.header_type.toLowerCase()} header URL
            </span>
            <input
              value={mediaUrl}
              onChange={(event) => setMediaUrl(event.target.value)}
              placeholder="https://…"
              className="input h-9 w-full text-[11px]"
            />
          </label>
        ) : null}

        {variables.length > 0 ? (
          <p className="rounded-lg bg-[#f7f7f2] px-2.5 py-2 text-[10px] leading-relaxed text-[var(--muted)]">
            Preview: {previewBody(template.body_text, params)}
          </p>
        ) : null}

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-2 text-[10.5px] leading-relaxed text-rose-700">
            {error}
          </div>
        ) : null}

        {result ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800">
              <CheckCircle2 size={14} /> Template sent
            </p>
            <p className="mt-1 text-[10px] leading-relaxed text-emerald-700">
              Status {result.status.toLowerCase()} · {result.wamid.slice(0, 24)}…
            </p>
            <Link
              href={"/inbox?c=" + result.conversationId}
              className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-emerald-800 hover:underline"
            >
              Open in inbox <ArrowUpRight size={11} />
            </Link>
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => void sendTest()}
          disabled={busy || !complete}
          className="btn btn-primary h-9 w-full text-[11.5px] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send size={13} /> {busy ? "Sending…" : "Send test message"}
        </button>
        <p className="text-[9.5px] leading-relaxed text-slate-400">
          This sends a real WhatsApp message and may count toward your conversation pricing.
        </p>
      </div>
    </section>
  );
}
