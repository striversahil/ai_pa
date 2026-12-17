"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  Check,
  Clipboard,
  Inbox,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  Webhook,
} from "lucide-react";
import type { PublicLeadSource } from "@/lib/lead-source-types";
import { formatNumber, relativeTime } from "@/lib/format";
import { cn } from "../ui";

export function LeadSourceCard({
  source,
  onChanged,
  onEdit,
}: {
  source: PublicLeadSource;
  onChanged: () => Promise<void> | void;
  onEdit: (source: PublicLeadSource) => void;
}) {
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function copy() {
    if (!source.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(source.webhookUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Clipboard access was blocked by the browser.");
    }
  }

  async function call(path: string, init: RequestInit, key: string) {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch(path, init);
      const data = (await response.json()) as { source?: PublicLeadSource; archived?: boolean; error?: string };
      if (!response.ok) {
        setError(data.error || "Could not update the lead source.");
        return;
      }
      if (data.archived) setNotice("Source disabled and archived because it already has leads.");
      await onChanged();
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy("");
    }
  }

  async function rotate() {
    if (!window.confirm("Rotate the webhook secret? The current URL stops working immediately.")) return;
    await call("/api/lead-sources/" + source.id + "/rotate", { method: "POST" }, "rotate");
  }

  async function toggle() {
    await call(
      "/api/lead-sources/" + source.id,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !source.enabled }),
      },
      "toggle"
    );
  }

  async function remove() {
    if (!window.confirm("Delete " + source.name + "? Sources with leads are archived instead of deleted.")) return;
    await call("/api/lead-sources/" + source.id, { method: "DELETE" }, "delete");
  }

  return (
    <section className="app-card overflow-hidden">
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[12.5px] font-semibold text-slate-900">{source.name}</h3>
            <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[9.5px] font-semibold text-sky-700 ring-1 ring-inset ring-sky-200/70">
              {source.channel}
            </span>
            {source.archived ? (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9.5px] font-semibold text-slate-500 ring-1 ring-inset ring-slate-200">
                Archived
              </span>
            ) : source.enabled ? (
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9.5px] font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200/70">
                Receiving
              </span>
            ) : (
              <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[9.5px] font-semibold text-amber-700 ring-1 ring-inset ring-amber-200/70">
                Disabled
              </span>
            )}
          </div>
          {source.description ? <p className="mt-1 text-[10.5px] text-slate-500">{source.description}</p> : null}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-400">
            <span>{formatNumber(source.leadCount)} leads</span>
            <span>Last received {source.lastReceivedAt ? relativeTime(source.lastReceivedAt) : "never"}</span>
            <span>Preset {source.preset}</span>
          </div>
        </div>
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-lg", source.enabled && !source.archived ? "bg-emerald-50 text-emerald-600" : "bg-slate-100 text-slate-400")}>
          <Webhook size={15} />
        </span>
      </div>

      {error ? (
        <p className="mx-4 mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10.5px] text-rose-700">{error}</p>
      ) : null}
      {notice ? (
        <p className="mx-4 mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10.5px] text-amber-800">{notice}</p>
      ) : null}
      {source.lastError ? (
        <p className="mx-4 mt-3 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-relaxed text-amber-800">
          <AlertTriangle size={11} className="mt-0.5 shrink-0" /> Last delivery error: {source.lastError}
        </p>
      ) : null}

      <div className="px-4 py-3.5">
        <p className="mb-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-400">Webhook URL</p>
        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
          <code className="mono flex-1 truncate text-[9.5px] text-slate-600">
            {source.webhookUrl || (source.enabled ? "Unavailable" : "Enable the source to receive submissions")}
          </code>
          <button
            type="button"
            onClick={() => void copy()}
            disabled={!source.webhookUrl}
            aria-label="Copy webhook URL"
            className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700 disabled:opacity-40"
          >
            {copied ? <Check size={11} className="text-emerald-600" /> : <Clipboard size={11} />}
          </button>
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-400">
          POST JSON or form-encoded data here. Common field names are auto-detected; extra fields are kept on the lead.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 px-4 py-3">
        <Link href={"/inbox?source=" + source.id} className="btn btn-ghost btn-sm">
          <Inbox size={12} /> View leads
        </Link>
        <button type="button" onClick={() => onEdit(source)} className="btn btn-ghost btn-sm">
          <Pencil size={12} /> Edit
        </button>
        <button type="button" onClick={() => void rotate()} disabled={busy === "rotate"} className="btn btn-ghost btn-sm">
          {busy === "rotate" ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />} Rotate secret
        </button>
        <button type="button" onClick={() => void toggle()} disabled={busy === "toggle"} className="btn btn-ghost btn-sm">
          {busy === "toggle" ? <Loader2 size={12} className="animate-spin" /> : <Archive size={12} />}
          {source.enabled ? "Disable" : "Enable"}
        </button>
        <button type="button" onClick={() => void remove()} disabled={busy === "delete"} className="btn btn-ghost btn-sm text-rose-600">
          {busy === "delete" ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />} Delete
        </button>
      </div>
    </section>
  );
}
