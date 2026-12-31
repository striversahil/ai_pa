"use client";

import { useEffect, useState } from "react";
import {
  CircleDot,
  Loader2,
  MessageSquare,
  Send,
  Sparkles,
  StickyNote,
  UserRound,
} from "lucide-react";
import {
  LEAD_PRIORITIES,
  LEAD_PRIORITY_META,
  LEAD_STATUSES,
  LEAD_STATUS_META,
} from "@/lib/lead-utils";
import { fullDate } from "./inbox-format";
import type { LeadDetail, LeadPriority, LeadStatus, UserRecord } from "@/lib/types";
import { cn } from "../ui";

const SELECT_CLASS =
  "select h-8 w-full rounded-lg bg-white px-2 text-[10.5px] font-medium text-[var(--ink)] outline-none";

function eventIcon(type: string) {
  if (type === "LEAD_CREATED") return <Sparkles size={11} />;
  if (type === "NOTE") return <StickyNote size={11} />;
  if (type === "ASSIGNED") return <UserRound size={11} />;
  return <CircleDot size={11} />;
}

export function LeadSection({
  lead,
  users,
  busy,
  onPatch,
}: {
  lead: LeadDetail | null;
  users: Array<Pick<UserRecord, "id" | "name" | "email">>;
  busy: boolean;
  onPatch: (patch: Record<string, unknown>) => Promise<string | null>;
}) {
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNote("");
    setError(null);
  }, [lead?.lead.id]);

  if (!lead) {
    return (
      <div className="mt-5 rounded-2xl border border-dashed border-[var(--line)] px-3.5 py-4 text-[10.5px] leading-relaxed text-[var(--muted)]">
        This conversation is not linked to a lead yet.
      </div>
    );
  }

  const item = lead.lead;

  async function patch(value: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    const failure = await onPatch(value);
    setSaving(false);
    if (failure) {
      setError(failure);
      return false;
    }
    return true;
  }

  async function addNote() {
    const clean = note.trim();
    if (!clean) {
      setError("Write a note before saving.");
      return;
    }
    const saved = await patch({ note: clean });
    if (saved) setNote("");
  }

  return (
    <div className="mt-5 space-y-4">
      <div>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">Lead</p>
          <span className="truncate text-[9.5px] text-[var(--muted)]">{lead.lead.source_name || "No source"}</span>
        </div>
        <p className="mt-1 text-[12px] font-semibold leading-snug text-[var(--ink)]">
          {item.title || item.contact_name || "Untitled lead"}
        </p>
        {item.description ? (
          <p className="mt-1 line-clamp-3 text-[10.5px] leading-relaxed text-[var(--muted)]">{item.description}</p>
        ) : null}
        {item.assignee_name || item.channel || item.attribution ? (
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9px]">
            {item.channel ? (
              <span className="rounded-md bg-[#f1f1e9] px-1.5 py-0.5 font-semibold uppercase tracking-[0.08em] text-[var(--muted)]">
                {item.channel}
              </span>
            ) : null}
            {item.attribution ? (
              <span className="rounded-md bg-[var(--brand-soft)] px-1.5 py-0.5 font-semibold text-[#4b5d12]">
                Campaign · {item.attribution.campaignName || item.attribution.adName || item.attribution.subject || "Campaign"}
              </span>
            ) : null}
            {item.assignee_name ? (
              <span className="rounded-md bg-[#f1f1e9] px-1.5 py-0.5 font-medium text-[var(--muted)]">
                Owner · {item.assignee_name}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
            Stage
          </span>
          <select
            value={item.status}
            disabled={busy || saving}
            onChange={(event) => void patch({ status: event.target.value as LeadStatus })}
            className={SELECT_CLASS}
          >
            {LEAD_STATUSES.map((status) => (
              <option key={status} value={status}>
                {LEAD_STATUS_META[status].label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
            Priority
          </span>
          <select
            value={item.priority}
            disabled={busy || saving}
            onChange={(event) => void patch({ priority: event.target.value as LeadPriority })}
            className={SELECT_CLASS}
          >
            {LEAD_PRIORITIES.map((priority) => (
              <option key={priority} value={priority}>
                {LEAD_PRIORITY_META[priority].label}
              </option>
            ))}
          </select>
        </label>
        <label className="col-span-2 block">
          <span className="mb-1 block text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)]">
            Assigned to
          </span>
          <select
            value={item.assignee || ""}
            disabled={busy || saving}
            onChange={(event) => void patch({ assignee: event.target.value || null })}
            className={SELECT_CLASS}
          >
            <option value="">Unassigned</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error ? (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700">
          {error}
        </p>
      ) : null}

      <div>
        <span className="mb-1 block text-[9px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
          Add a note
        </span>
        <div className="flex items-end gap-1.5">
          <textarea
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={2}
            maxLength={4000}
            placeholder="Call summary, requirement, follow-up date…"
            className="min-h-[52px] flex-1 resize-none rounded-lg border border-[var(--line)] bg-white px-2.5 py-2 text-[10.5px] leading-relaxed text-[var(--ink)] outline-none placeholder:text-slate-400 focus:border-[#c8e85a]"
          />
          <button
            type="button"
            onClick={() => void addNote()}
            disabled={busy || saving || !note.trim()}
            className="btn btn-primary h-8 shrink-0 px-2.5 text-[10.5px] disabled:opacity-40"
            aria-label="Save note"
          >
            {saving ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
          </button>
        </div>
      </div>

      {lead.identities.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {lead.identities.map((identity) => (
            <span
              key={identity.id}
              className="inline-flex max-w-full items-center gap-1 rounded-md border border-[var(--line)] bg-white px-1.5 py-1 text-[9px] text-[var(--muted)]"
            >
              <span className="font-semibold uppercase tracking-[0.06em]">{identity.channel}</span>
              <span className="truncate">{identity.identifier}</span>
            </span>
          ))}
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-[9px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
          Interaction timeline
        </p>
        {lead.timeline.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[var(--line)] px-3 py-3 text-[10.5px] text-[var(--muted)]">
            No interactions yet.
          </p>
        ) : (
          <ol className="max-h-72 space-y-2 overflow-y-auto pr-1 inbox-scroll">
            {lead.timeline.map((entry) => (
              <li key={entry.kind + entry.id} className="flex gap-2">
                <span
                  className={cn(
                    "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md",
                    entry.kind === "message" ? "bg-[var(--brand-soft)] text-[#596b13]" : "bg-[#f1f1e9] text-[#6b7f1a]"
                  )}
                >
                  {entry.kind === "message" ? <MessageSquare size={11} /> : eventIcon(entry.type)}
                </span>
                <div className="min-w-0 flex-1 rounded-lg border border-[var(--line)] bg-white px-2.5 py-1.5">
                  <p className="break-words text-[10.5px] leading-relaxed text-[var(--ink)]">{entry.summary}</p>
                  {entry.detail && entry.kind === "event" ? (
                    <p className="mt-0.5 whitespace-pre-wrap break-words text-[10px] leading-relaxed text-[var(--muted)]">
                      {entry.detail}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[8.5px] text-[var(--muted)]">
                    {fullDate(entry.created_at)}
                    {entry.actor ? " · " + entry.actor : ""}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
