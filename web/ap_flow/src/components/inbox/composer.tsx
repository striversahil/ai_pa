"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarClock, Clock3, Hand, LockKeyhole, Send, Sparkles, Undo2 } from "lucide-react";
import { COMMAND_HINTS } from "@/lib/inbox-commands";
import { isWindowOpen } from "@/lib/inbox-utils";
import type { ConversationRecord } from "@/lib/types";
import { cn } from "../ui";
import { ScheduleDialog } from "../scheduler/schedule-dialog";

function remainingLabel(expiresAt: string | null, now: number): string {
  if (!expiresAt) return "Customer service window closed";
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return "Customer service window closed";
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "Free-form window closes in under a minute";
  if (minutes < 60) return "Free-form window closes in " + minutes + "m";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return "Free-form window closes in " + hours + "h" + (rest ? " " + rest + "m" : "");
}

export function Composer({
  conversation,
  text,
  onTextChange,
  onSend,
  onMode,
  onOpenTemplates,
  busy,
  error,
  notice,
  now,
  focusToken,
}: {
  conversation: ConversationRecord;
  text: string;
  onTextChange: (value: string) => void;
  onSend: () => void;
  onMode: (mode: "AUTO" | "HUMAN") => void;
  onOpenTemplates: () => void;
  busy: boolean;
  error: string | null;
  notice: string | null;
  now: number;
  focusToken: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleNotice, setScheduleNotice] = useState("");
  const open = isWindowOpen(conversation.service_window_expires_at, now);
  const optedOut = Boolean(conversation.opted_out);

  useEffect(() => {
    if (focusToken > 0 && open && !optedOut) ref.current?.focus();
  }, [focusToken, open, optedOut]);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.style.height = "0px";
    node.style.height = Math.min(150, Math.max(44, node.scrollHeight)) + "px";
  }, [text]);

  function insertCommand(command: string) {
    onTextChange(command === "/intervene <message>" ? "/intervene " : command);
    ref.current?.focus();
  }

  return (
    <div className="border-t border-[var(--line)] bg-white p-3 sm:p-4">
      {notice ? (
        <div className="mb-2.5 flex items-start justify-between gap-3 rounded-xl bg-[var(--brand-soft)] px-3 py-2 text-[11.5px] leading-relaxed text-[#4b5d12]">
          <span>{notice}</span>
        </div>
      ) : null}
      {scheduleNotice ? (
        <div className="mb-2.5 flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] leading-relaxed text-emerald-800">
          <span className="flex-1">{scheduleNotice}</span>
          <button type="button" onClick={() => setScheduleNotice("")} aria-label="Dismiss schedule notice">
            ×
          </button>
        </div>
      ) : null}
      {error ? (
        <div className="mb-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-[11.5px] leading-relaxed text-rose-700">
          {error}
        </div>
      ) : null}

      {optedOut ? (
        <div className="flex items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <LockKeyhole size={18} className="mt-0.5 shrink-0 text-rose-600" />
          <div>
            <p className="text-[13px] font-semibold text-rose-900">This contact opted out</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-rose-700">
              Sending is disabled for this number. Remove the suppression in Audience before continuing.
            </p>
          </div>
        </div>
      ) : !open ? (
        <div className="rounded-2xl border border-[var(--line)] bg-[#fbfbf7] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white text-[#6b7f1a] ring-1 ring-[var(--line)]">
                <Clock3 size={16} />
              </div>
              <div>
                <p className="text-[13px] font-semibold text-[var(--ink)]">Free-form replies are paused</p>
                <p className="mt-0.5 max-w-xl text-[11.5px] leading-relaxed text-[var(--muted)]">
                  WhatsApp only allows plain text inside 24 hours of the customer&apos;s last message. Send an
                  approved template, then continue here when they reply.
                </p>
              </div>
            </div>
            <button type="button" className="btn btn-primary shrink-0" onClick={onOpenTemplates}>
              <Sparkles size={14} /> Send template
            </button>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border border-[var(--line)] bg-white shadow-[0_12px_35px_-30px_rgba(20,20,18,0.7)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-3.5 py-2">
            <div className="flex items-center gap-2 text-[10.5px] font-medium text-[var(--muted)]">
              <span className={cn("h-1.5 w-1.5 rounded-full", conversation.mode === "HUMAN" ? "bg-amber-500" : "bg-emerald-500")} />
              {conversation.mode === "HUMAN" ? "You are handling this chat" : "Automatic mode"}
              <span className="text-[var(--line)]">/</span>
              <span className="inline-flex items-center gap-1">
                <Clock3 size={11} /> {remainingLabel(conversation.service_window_expires_at, now)}
              </span>
            </div>
            {conversation.mode === "HUMAN" ? (
              <button
                type="button"
                onClick={() => onMode("AUTO")}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[var(--muted)] transition hover:bg-slate-100 hover:text-[var(--ink)]"
              >
                <Undo2 size={12} /> Release
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onMode("HUMAN")}
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] font-semibold text-[#6b7f1a] transition hover:bg-[var(--brand-soft)]"
              >
                <Hand size={12} /> Intervene
              </button>
            )}
          </div>

          <textarea
            ref={ref}
            value={text}
            onChange={(event) => onTextChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                if (!busy && text.trim()) onSend();
              }
            }}
            rows={1}
            maxLength={4096}
            placeholder="Write a reply, or type /intervene"
            className="min-h-[52px] w-full resize-none border-0 bg-transparent px-3.5 py-3 text-[13px] leading-relaxed text-[var(--ink)] outline-none placeholder:text-slate-400"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 pb-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {COMMAND_HINTS.slice(0, 3).map((item) => (
                <button
                  key={item.command}
                  type="button"
                  onClick={() => insertCommand(item.command)}
                  className="rounded-md px-1.5 py-1 font-mono text-[9.5px] text-[var(--muted)] transition hover:bg-slate-100 hover:text-[var(--ink)]"
                  title={item.description}
                >
                  {item.command}
                </button>
              ))}
              <span className="ml-1 text-[9.5px] text-slate-400">{text.length}/4096</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={onOpenTemplates} className="btn btn-ghost h-8 px-2.5 text-[11px]">
                Template
              </button>
              <button
                type="button"
                onClick={() => setScheduleOpen(true)}
                disabled={busy || !text.trim()}
                className="btn btn-ghost h-8 px-2.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
                title="Schedule this message"
              >
                <CalendarClock size={12} /> Schedule
              </button>
              <button
                type="button"
                onClick={onSend}
                disabled={busy || !text.trim()}
                className="btn btn-primary h-8 px-3 text-[11px] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Send size={13} /> Send
              </button>
            </div>
          </div>
        </div>
      )}

      <p className="mt-2 px-1 text-[9.5px] leading-relaxed text-slate-400">
        Enter sends · Shift + Enter adds a line · <span className="font-medium text-slate-500">/help</span> shows commands
      </p>

      {scheduleOpen ? (
        <ScheduleDialog
          open={scheduleOpen}
          onClose={() => setScheduleOpen(false)}
          title="Schedule WhatsApp message"
          kind="whatsapp.message"
          payload={{ to: conversation.phone, type: "text", text }}
          defaultName={"Message to " + (conversation.name || conversation.phone)}
          allowRecurrence
          onCreated={() => {
            setScheduleNotice("Message scheduled. Manage it in Schedules.");
            onTextChange("");
          }}
        />
      ) : null}
    </div>
  );
}
