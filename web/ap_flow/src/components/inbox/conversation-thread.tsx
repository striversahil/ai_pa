"use client";

import {
  ArrowLeft,
  Hand,
  Info,
  LockKeyhole,
  MessageSquare,
  Sparkles,
  Undo2,
} from "lucide-react";
import { isWindowOpen, mediaFilename } from "@/lib/inbox-utils";
import { channelLabel } from "@/lib/lead-utils";
import type { ConversationMode, ConversationRecord, MessageRecord } from "@/lib/types";
import { cn } from "../ui";
import { Composer } from "./composer";
import {
  dayKey,
  dayLabel,
  DeliveryStatus,
  Avatar,
  ChannelBadge,
  messageTime,
  StatusBadge,
} from "./inbox-format";
import { InboxMessageMedia, SharedContactCard, SharedLocationCard } from "./inbox-message-content";

export function ConversationThread({
  conversation,
  messages,
  loadingThread,
  now,
  contactOpen,
  onBack,
  onToggleContact,
  onOpenTemplates,
  onMode,
  busy,
  text,
  onTextChange,
  onSend,
  error,
  notice,
  focusToken,
}: {
  conversation: ConversationRecord;
  messages: MessageRecord[];
  loadingThread: boolean;
  now: number;
  contactOpen: boolean;
  onBack: () => void;
  onToggleContact: () => void;
  onOpenTemplates: () => void;
  onMode: (mode: ConversationMode) => void;
  busy: boolean;
  text: string;
  onTextChange: (value: string) => void;
  onSend: () => void;
  error: string | null;
  notice: string | null;
  focusToken: number;
}) {
  const whatsapp = conversation.channel === "WHATSAPP";
  const openWindow = whatsapp && isWindowOpen(conversation.service_window_expires_at, now);
  const subtitle = whatsapp
    ? conversation.phone
    : [conversation.source_name, conversation.contact_phone, conversation.contact_email]
        .filter(Boolean)
        .join(" · ") || conversation.phone;

  return (
    <>
      <header className="flex items-center gap-2.5 border-b border-[var(--line)] px-3 py-3 sm:gap-3 sm:px-4">
        <button
          type="button"
          onClick={onBack}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[#f3f3ec] lg:hidden"
          aria-label="Back to conversations"
        >
          <ArrowLeft size={17} />
        </button>
        <Avatar conversation={conversation} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
              {conversation.name || conversation.contact_phone || conversation.phone}
            </h2>
            <ChannelBadge channel={conversation.channel} />
            <StatusBadge status={conversation.lead_status} />
            {whatsapp ? (
              <>
                <span className="hidden rounded-full bg-[#f1f1e9] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)] sm:inline-flex">
                  {conversation.mode === "HUMAN" ? "Human" : "Auto"}
                </span>
                <span
                  className={cn(
                    "hidden items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold sm:inline-flex",
                    openWindow ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                  )}
                >
                  <span className={cn("h-1.5 w-1.5 rounded-full", openWindow ? "bg-emerald-500" : "bg-amber-500")} />
                  {openWindow ? "Window open" : "Template only"}
                </span>
              </>
            ) : null}
          </div>
          <p className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{subtitle}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleContact}
            className={cn(
              "btn btn-ghost h-8 px-2.5 text-[10.5px]",
              contactOpen && "border-[#c8e85a] bg-[var(--brand-soft)]"
            )}
            title="Lead and contact details"
          >
            <Info size={13} /> <span className="hidden xl:inline">Details</span>
          </button>
          {whatsapp ? (
            <>
              <button
                type="button"
                onClick={onOpenTemplates}
                disabled={busy}
                className="btn btn-primary h-8 px-2.5 text-[10.5px]"
              >
                <Sparkles size={12} /> <span className="hidden sm:inline">Template</span>
              </button>
              {conversation.mode === "HUMAN" ? (
                <button
                  type="button"
                  onClick={() => onMode("AUTO")}
                  disabled={busy}
                  className="btn btn-ghost h-8 px-2.5 text-[10.5px]"
                  title="Release to automatic"
                >
                  <Undo2 size={12} /> <span className="hidden xl:inline">Release</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onMode("HUMAN")}
                  disabled={busy || conversation.opted_out}
                  className="btn btn-ghost h-8 px-2.5 text-[10.5px]"
                  title="Take over this chat"
                >
                  <Hand size={12} /> <span className="hidden xl:inline">Intervene</span>
                </button>
              )}
            </>
          ) : null}
        </div>
      </header>

      <div className="chat-canvas inbox-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
        {conversation.opted_out ? (
          <div className="mx-auto mb-4 flex max-w-2xl items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-rose-800">
            <LockKeyhole size={14} className="mt-0.5 shrink-0" />
            <span>This contact opted out. Sending is disabled until you remove the suppression in Audience.</span>
          </div>
        ) : null}

        {loadingThread && messages.length === 0 ? (
          <div className="flex h-full items-center justify-center gap-2 text-[12px] text-[var(--muted)]">
            Loading conversation…
          </div>
        ) : messages.length === 0 ? (
          <div className="mx-auto mt-12 max-w-sm rounded-2xl border border-[var(--line)] bg-white/85 px-5 py-6 text-center shadow-sm">
            <div className="mx-auto grid h-11 w-11 place-items-center rounded-2xl bg-[var(--brand-soft)] text-[#596b13]">
              <MessageSquare size={20} />
            </div>
            <p className="mt-3 text-[14px] font-semibold text-[var(--ink)]">
              {whatsapp ? "No messages yet" : "No messages recorded yet"}
            </p>
            <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--muted)]">
              {whatsapp
                ? openWindow
                  ? "This customer has an open conversation window. Send a reply below."
                  : "Send an approved template to start this conversation. The customer's reply will open the 24-hour window."
                : "This lead arrived from " +
                  channelLabel(conversation.channel) +
                  ". Open Details to see its source payload, update its stage or add a note."}
            </p>
            {whatsapp && !openWindow ? (
              <button
                type="button"
                onClick={onOpenTemplates}
                disabled={conversation.opted_out}
                className="btn btn-primary mt-4 h-8 text-[11px]"
              >
                <Sparkles size={13} /> Send a template
              </button>
            ) : null}
          </div>
        ) : (
          <div className="mx-auto max-w-3xl space-y-1.5">
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const showDay = !previous || dayKey(previous.created_at) !== dayKey(message.created_at);
              const outbound = message.direction === "OUTBOUND";
              return (
                <div key={message.id}>
                  {showDay ? (
                    <div className="my-4 flex justify-center">
                      <span className="rounded-full border border-[var(--line)] bg-white/80 px-2.5 py-1 text-[9px] font-medium text-[var(--muted)]">
                        {dayLabel(message.created_at)}
                      </span>
                    </div>
                  ) : null}
                  <div className={cn("flex", outbound ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[88%] px-3.5 py-2.5 sm:max-w-[78%]",
                        outbound ? "message-out" : "message-in"
                      )}
                    >
                      {message.type !== "TEXT" || message.campaign_id ? (
                        <p
                          className={cn(
                            "mb-1 text-[8.5px] font-semibold uppercase tracking-[0.12em]",
                            outbound ? "text-white/45" : "text-[var(--muted)]"
                          )}
                        >
                          {message.type !== "TEXT" ? message.type : "CAMPAIGN"}
                          {message.template_id ? " · " + (message.template_name || "template") : ""}
                          {message.campaign_id ? " · " + (message.campaign_name || "Campaign") : ""}
                        </p>
                      ) : null}
                      {message.type === "CONTACTS" ? (
                        <SharedContactCard raw={message.raw} />
                      ) : message.type === "LOCATION" ? (
                        <SharedLocationCard raw={message.raw} />
                      ) : (
                        <>
                          {message.media_id &&
                          ["IMAGE", "STICKER", "VIDEO", "AUDIO", "DOCUMENT"].includes(message.type) ? (
                            <InboxMessageMedia message={message} conversationId={conversation.id} />
                          ) : null}
                          {message.body &&
                          !(
                            message.media_id &&
                            ((message.type === "DOCUMENT" &&
                              (message.body === "[Document]" || message.body === mediaFilename(message.raw))) ||
                              ["AUDIO", "STICKER"].includes(message.type) ||
                              (["IMAGE", "VIDEO"].includes(message.type) &&
                                ["[Image]", "[Video]"].includes(message.body.trim())))
                          ) ? (
                            <p
                              className={cn(
                                "whitespace-pre-wrap break-words text-[12.5px] leading-relaxed",
                                outbound ? "text-white" : "text-[var(--ink)]",
                                message.media_id && message.type !== "TEXT" ? "mt-1 block" : ""
                              )}
                            >
                              {message.body}
                            </p>
                          ) : null}
                        </>
                      )}
                      {message.error_message ? (
                        <p
                          className={cn(
                            "mt-1 text-[9.5px] leading-relaxed",
                            outbound ? "text-rose-200" : "text-rose-600"
                          )}
                        >
                          {message.error_message}
                        </p>
                      ) : null}
                      <div
                        className={cn(
                          "mt-1 flex items-center justify-end gap-1 text-[9px]",
                          outbound ? "text-white/45" : "text-[var(--muted)]"
                        )}
                      >
                        <span>{messageTime(message.created_at)}</span>
                        <DeliveryStatus message={message} />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {whatsapp ? (
        <Composer
          conversation={conversation}
          text={text}
          onTextChange={onTextChange}
          onSend={onSend}
          onMode={onMode}
          onOpenTemplates={onOpenTemplates}
          busy={busy}
          error={error}
          notice={notice}
          now={now}
          focusToken={focusToken}
        />
      ) : (
        <div className="border-t border-[var(--line)] bg-[#fbfbf7] px-4 py-3.5">
          {notice || error ? (
            <p
              className={cn(
                "mb-2 rounded-lg px-3 py-2 text-[11px]",
                error ? "bg-rose-50 text-rose-700" : "bg-[var(--brand-soft)] text-[#4b5d12]"
              )}
            >
              {error || notice}
            </p>
          ) : null}
          <p className="text-[11.5px] leading-relaxed text-[var(--muted)]">
            This lead arrived via <span className="font-semibold text-[var(--ink)]">{channelLabel(conversation.channel)}</span>.
            Replies are sent from the source channel — use Details to move its stage, assign it or add a note.
          </p>
        </div>
      )}
    </>
  );
}
