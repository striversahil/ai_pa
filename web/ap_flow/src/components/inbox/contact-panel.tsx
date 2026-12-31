"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  Check,
  Clock3,
  Copy,
  Hand,
  Loader2,
  LockKeyhole,
  Pencil,
  Sparkles,
  Undo2,
  X,
} from "lucide-react";
import { isWindowOpen } from "@/lib/inbox-utils";
import type { ConversationRecord, LeadDetail, UserRecord } from "@/lib/types";
import { cn } from "../ui";
import { fullDate, windowLabel } from "./inbox-format";
import { LeadSection } from "./lead-panel";

export function ContactPanel({
  open,
  conversation,
  lead,
  users,
  onClose,
  onMode,
  onOpenTemplates,
  onRename,
  onPatchLead,
  busy,
}: {
  open: boolean;
  conversation: ConversationRecord;
  lead: LeadDetail | null;
  users: Array<Pick<UserRecord, "id" | "name" | "email">>;
  onClose: () => void;
  onMode: (mode: "AUTO" | "HUMAN") => void;
  onOpenTemplates: () => void;
  onRename: (name: string) => Promise<string | null>;
  onPatchLead: (patch: Record<string, unknown>) => Promise<string | null>;
  busy: boolean;
}) {
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(conversation.name || "");
  const [saving, setSaving] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    setName(conversation.name || "");
    setEditing(false);
    setRenameError(null);
  }, [conversation.id, conversation.name]);

  const whatsapp = conversation.channel === "WHATSAPP";
  const openWindow = useMemo(
    () => whatsapp && isWindowOpen(conversation.service_window_expires_at, now),
    [conversation.service_window_expires_at, now, whatsapp]
  );
  const displayPhone = whatsapp ? conversation.phone : conversation.contact_phone || conversation.phone;

  if (!open) return null;

  async function copyNumber() {
    try {
      await navigator.clipboard.writeText(displayPhone);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  async function saveName() {
    const clean = name.trim();
    if (!clean) {
      setRenameError("Add a name before saving.");
      return;
    }
    setSaving(true);
    setRenameError(null);
    const error = await onRename(clean);
    setSaving(false);
    if (error) {
      setRenameError(error);
      return;
    }
    setEditing(false);
  }

  const attribution = conversation.attribution || lead?.lead.attribution || null;
  const campaignLabel = attribution
    ? [attribution.channelLabel, attribution.campaignName || attribution.adName || attribution.subject || "Campaign"].filter(Boolean).join(" · ")
    : "";
  const facts: Array<[string, string]> = whatsapp
    ? [
        ["Free-form window", windowLabel(conversation.service_window_expires_at, now)],
        ["Last customer message", fullDate(conversation.last_inbound_at)],
        ["Window expires", fullDate(conversation.service_window_expires_at)],
        ["First seen", fullDate(conversation.created_at)],
        ["Profile name", conversation.profile_name || "Not shared"],
        ...(campaignLabel ? ([["Campaign", campaignLabel]] as Array<[string, string]>) : []),
      ]
    : ([
        ["Source", conversation.source_name || "Unknown"],
        ["Company", conversation.contact_company || "Not shared"],
        ["Email", conversation.contact_email || "Not shared"],
        ["First seen", fullDate(conversation.created_at)],
        ["Last activity", fullDate(conversation.last_message_at)],
        ...(campaignLabel ? ([["Campaign", campaignLabel]] as Array<[string, string]>) : []),
      ] as Array<[string, string]>);

  return (
    <aside className="absolute inset-y-0 right-0 z-30 flex w-full max-w-[400px] flex-col border-l border-[var(--line)] bg-white shadow-[-24px_0_60px_-45px_rgba(20,20,18,0.6)]">
      <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-4">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#6b7f1a]">
            {whatsapp ? "Contact details" : "Lead details"}
          </p>
          <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
            {whatsapp ? "About this chat" : "About this lead"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close contact details"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
        >
          <X size={16} />
        </button>
      </div>

      <div className="inbox-scroll min-h-0 flex-1 overflow-y-auto px-4 py-5">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#ecece3] text-[13px] font-semibold uppercase text-[#4f5638] ring-1 ring-black/[0.04]">
            {(conversation.name || displayPhone).slice(0, 2).replace(/^\+/, "")}
          </div>
          <div className="min-w-0 flex-1">
            {editing ? (
              <div className="flex items-center gap-1.5">
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void saveName();
                    if (event.key === "Escape") setEditing(false);
                  }}
                  maxLength={80}
                  className="input h-8 min-w-0 flex-1 text-[12px]"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => void saveName()}
                  disabled={saving}
                  aria-label="Save contact name"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#141412] text-[var(--brand)]"
                >
                  {saving ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  disabled={saving}
                  aria-label="Cancel rename"
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
                >
                  <X size={13} />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[14px] font-semibold text-[var(--ink)]">
                  {conversation.name || displayPhone}
                </p>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label="Rename contact"
                  className="grid h-6 w-6 shrink-0 place-items-center rounded text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
                >
                  <Pencil size={11} />
                </button>
              </div>
            )}
            <div className="mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
              <span className="mono truncate">{displayPhone}</span>
              {whatsapp ? (
                <button
                  type="button"
                  onClick={() => void copyNumber()}
                  aria-label="Copy phone number"
                  className="grid h-5 w-5 shrink-0 place-items-center rounded text-slate-400 hover:bg-slate-100 hover:text-[var(--ink)]"
                >
                  {copied ? <Check size={10} className="text-emerald-600" /> : <Copy size={10} />}
                </button>
              ) : null}
            </div>
          </div>
        </div>

        {renameError ? (
          <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[10.5px] text-rose-700">
            {renameError}
          </p>
        ) : null}

        {whatsapp ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[9.5px] font-semibold",
                openWindow ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
              )}
            >
              <Clock3 size={10} /> {openWindow ? "Window open" : "Template only"}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-1 text-[9.5px] font-semibold text-slate-600">
              {conversation.mode === "HUMAN" ? <Hand size={10} /> : <Undo2 size={10} />}
              {conversation.mode === "HUMAN" ? "Human takeover" : "Automatic mode"}
            </span>
            {conversation.opted_out ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-2.5 py-1 text-[9.5px] font-semibold text-rose-700">
                <LockKeyhole size={10} /> Opted out
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="mt-4 overflow-hidden rounded-2xl border border-[var(--line)]">
          {facts.map(([label, value]) => (
            <div
              key={label}
              className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-3.5 py-2.5 last:border-b-0"
            >
              <span className="text-[10.5px] text-[var(--muted)]">{label}</span>
              <span className="max-w-[58%] text-right text-[10.5px] font-medium leading-snug text-slate-700">
                {value}
              </span>
            </div>
          ))}
        </div>

        <LeadSection lead={lead} users={users} busy={busy} onPatch={onPatchLead} />

        {whatsapp ? (
          <div className="mt-4 rounded-2xl bg-[#f7f7f2] px-3.5 py-3">
            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6b7f1a]">
              <CalendarClock size={11} /> Compliance note
            </p>
            <p className="mt-1.5 text-[10.5px] leading-relaxed text-[var(--muted)]">
              Free-form replies are allowed only while the window is open. Templates remain available outside it and
              reopen the window after the customer replies.
            </p>
          </div>
        ) : null}
      </div>

      {whatsapp ? (
        <div className="space-y-2 border-t border-[var(--line)] px-4 py-4">
          <button
            type="button"
            onClick={onOpenTemplates}
            disabled={busy || conversation.opted_out}
            className="btn btn-primary w-full"
          >
            <Sparkles size={14} /> Send template
          </button>
          {conversation.mode === "HUMAN" ? (
            <button type="button" onClick={() => onMode("AUTO")} disabled={busy} className="btn btn-ghost w-full">
              <Undo2 size={14} /> Release to automatic
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onMode("HUMAN")}
              disabled={busy || conversation.opted_out}
              className="btn btn-ghost w-full"
            >
              <Hand size={14} /> Take over this chat
            </button>
          )}
        </div>
      ) : null}
    </aside>
  );
}
