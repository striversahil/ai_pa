"use client";

import Link from "next/link";
import { useMemo } from "react";
import {
  Clock3,
  Inbox,
  LockKeyhole,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Webhook,
} from "lucide-react";
import { isWindowOpen } from "@/lib/inbox-utils";
import type {
  ConversationRecord,
  InboxCounts,
  LeadSourceRecord,
  UserRecord,
} from "@/lib/types";
import { cn } from "../ui";
import { InboxFilters, type InboxFilterState } from "./inbox-filters";
import { Avatar, ChannelBadge, StatusBadge, timeLabel } from "./inbox-format";

export function ConversationList({
  conversations,
  counts,
  selectedId,
  onSelect,
  filters,
  onFiltersChange,
  searchInput,
  onSearchInputChange,
  onRefresh,
  refreshing,
  sources,
  users,
  webhookAt,
  onNewChat,
  onClearFilters,
}: {
  conversations: ConversationRecord[];
  counts: InboxCounts;
  selectedId: string | null;
  onSelect: (id: string) => void;
  filters: InboxFilterState;
  onFiltersChange: (next: Partial<InboxFilterState>) => void;
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onRefresh: () => void;
  refreshing: boolean;
  sources: LeadSourceRecord[];
  users: Array<Pick<UserRecord, "id" | "name" | "email">>;
  webhookAt: string | null;
  onNewChat: () => void;
  onClearFilters: () => void;
}) {
  const now = useMemo(() => Date.now(), [conversations]);
  const filtered =
    Boolean(searchInput.trim()) ||
    filters.filter !== "all" ||
    filters.channel !== "all" ||
    filters.status !== "all" ||
    filters.source !== "all" ||
    filters.assignee !== "all";

  return (
    <aside
      className={cn(
        "flex min-h-0 flex-col border-r border-[var(--line)] bg-[#fcfcf8]",
        selectedId ? "hidden lg:flex" : "flex"
      )}
    >
      <div className="border-b border-[var(--line)] px-4 pb-3 pt-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6b7f1a]">All channels</p>
            <h1 className="mt-1 flex items-baseline gap-2 text-[24px] font-semibold tracking-[-0.045em] text-[var(--ink)]">
              Global Inbox
              <span className="rounded-full bg-[#efefe6] px-2 py-0.5 text-[10px] font-semibold tracking-normal text-[var(--muted)]">
                {counts.all}
              </span>
            </h1>
          </div>
          <button
            type="button"
            onClick={onNewChat}
            className="btn btn-primary h-9 px-3 text-[11px]"
            title="Start a new WhatsApp chat (N)"
          >
            <MessageSquarePlus size={14} /> <span className="hidden xl:inline">New chat</span>
          </button>
        </div>

        <div className="relative mt-3">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={searchInput}
            onChange={(event) => onSearchInputChange(event.target.value)}
            placeholder="Search name, number, company, source"
            className="h-9 w-full rounded-xl border border-[var(--line)] bg-white pl-9 pr-9 text-[12px] text-[var(--ink)] outline-none transition placeholder:text-slate-400 focus:border-[#c8e85a] focus:ring-2 focus:ring-[#d9ff57]/30"
          />
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            aria-label="Refresh inbox"
            title="Refresh inbox"
            className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
          </button>
        </div>

        <InboxFilters
          value={filters}
          counts={counts}
          sources={sources}
          users={users}
          onChange={onFiltersChange}
        />
      </div>

      {!webhookAt ? (
        <Link
          href="/settings/integrations/whatsapp"
          className="mx-3 mt-3 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2.5 text-[10px] leading-relaxed text-amber-800 transition hover:border-amber-300"
        >
          <Webhook size={13} className="mt-0.5 shrink-0 text-amber-600" />
          <span>
            <span className="font-semibold">No webhook events yet.</span> Finish the Meta callback in Settings so
            incoming WhatsApp chats appear here.
          </span>
        </Link>
      ) : null}

      <div className="inbox-scroll min-h-0 flex-1 overflow-y-auto">
        {conversations.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-[#f1f1e9] text-[#7c8360]">
              <Inbox size={21} />
            </div>
            <p className="mt-3 text-[13px] font-semibold text-[var(--ink)]">
              {filtered ? "No leads match these filters" : "No conversations yet"}
            </p>
            <p className="mt-1 max-w-[235px] text-[11.5px] leading-relaxed text-[var(--muted)]">
              {filtered
                ? "Try a different search, channel, stage or source."
                : "Customer replies and incoming marketplace or ad leads show up here automatically."}
            </p>
            {filtered ? (
              <button
                type="button"
                onClick={onClearFilters}
                className="mt-3 text-[11px] font-semibold text-[#6b7f1a] hover:underline"
              >
                Clear filters
              </button>
            ) : (
              <button type="button" onClick={onNewChat} className="btn btn-primary mt-4 h-8 text-[11px]">
                <MessageSquarePlus size={13} /> New chat
              </button>
            )}
          </div>
        ) : (
          <ul className="p-1.5">
            {conversations.map((item) => {
              const active = item.id === selectedId;
              const whatsapp = item.channel === "WHATSAPP";
              const open = whatsapp && isWindowOpen(item.service_window_expires_at, now);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(item.id)}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2.5 text-left transition",
                      active
                        ? "bg-[#efefe6] shadow-[inset_0_0_0_1px_rgba(20,20,18,0.04)]"
                        : "hover:bg-[#f4f4ed]"
                    )}
                  >
                    <div className="relative">
                      <Avatar conversation={item} />
                      {open ? (
                        <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#fcfcf8] bg-emerald-500" />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="truncate text-[12.5px] font-semibold text-[var(--ink)]">
                          {item.name || item.contact_phone || item.phone}
                        </p>
                        <span className="shrink-0 text-[9.5px] text-[var(--muted)]">
                          {timeLabel(item.last_message_at)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5">
                        <ChannelBadge channel={item.channel} compact />
                        <p
                          className={cn(
                            "min-w-0 flex-1 truncate text-[11px]",
                            item.unread_count > 0 ? "font-medium text-[var(--ink)]" : "text-[var(--muted)]"
                          )}
                        >
                          {item.last_message_direction === "OUTBOUND" ? "You: " : ""}
                          {item.last_message_preview || "No messages yet"}
                        </p>
                        {item.opted_out ? (
                          <LockKeyhole size={10} className="shrink-0 text-rose-400" aria-label="Opted out" />
                        ) : whatsapp && !open ? (
                          <Clock3 size={10} className="shrink-0 text-amber-500" aria-label="Template only" />
                        ) : null}
                        {item.unread_count > 0 ? (
                          <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[var(--brand)] px-1 text-[9px] font-bold text-[#141412]">
                            {item.unread_count > 9 ? "9+" : item.unread_count}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5">
                        <StatusBadge status={item.lead_status} />
                        <span className="min-w-0 truncate text-[9px] text-[var(--muted)]">
                          {item.source_name || "No source"}
                          {item.assignee_name ? " · " + item.assignee_name : ""}
                        </span>
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-[var(--line)] px-3 py-2.5">
        <div className="flex items-center gap-2 text-[9.5px] text-[var(--muted)]">
          <span className={cn("h-1.5 w-1.5 rounded-full", webhookAt ? "bg-emerald-500" : "bg-amber-500")} />
          <span className="min-w-0 flex-1 truncate">
            {webhookAt
              ? "Live · incoming replies arrive automatically"
              : "Waiting for the first webhook event"}
          </span>
          <Link href="/settings/integrations/whatsapp" className="shrink-0 font-semibold text-[#6b7f1a] hover:underline">
            Settings
          </Link>
        </div>
      </div>
    </aside>
  );
}
