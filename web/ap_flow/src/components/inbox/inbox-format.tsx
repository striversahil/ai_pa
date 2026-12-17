"use client";

import { AlertCircle, Check, CheckCheck, Clock3, UserRound } from "lucide-react";
import {
  CHANNEL_META,
  LEAD_STATUS_META,
  channelLabel,
  isChannel,
  isLeadStatus,
} from "@/lib/lead-utils";
import type { Channel, ConversationRecord, LeadStatus, MessageRecord } from "@/lib/types";
import { cn } from "../ui";

export function timeLabel(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  if (date.toDateString() === now.toDateString()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  const diff = now.getTime() - date.getTime();
  if (diff < 7 * 24 * 60 * 60 * 1000) {
    return date.toLocaleDateString([], { weekday: "short" });
  }
  return date.toLocaleDateString([], { day: "2-digit", month: "short" });
}

export function messageTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function dayKey(value: string): string {
  return new Date(value).toDateString();
}

export function dayLabel(value: string): string {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

export function fullDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Never";
  return date.toLocaleString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function windowLabel(value: string | null, now: number): string {
  if (!value) return "Closed";
  const diff = new Date(value).getTime() - now;
  if (!Number.isFinite(diff) || diff <= 0) return "Closed";
  const minutes = Math.ceil(diff / 60000);
  if (minutes < 60) return "Open · " + minutes + "m left";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return "Open · " + hours + "h" + (rest ? " " + rest + "m" : "") + " left";
}

export function initials(conversation: ConversationRecord): string {
  const name = (conversation.name || "").trim();
  if (name && !name.startsWith("+")) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }
  return (conversation.phone || "?").slice(-2);
}

export function Avatar({
  conversation,
  size = "md",
}: {
  conversation: ConversationRecord;
  size?: "sm" | "md" | "lg";
}) {
  const sizes = { sm: "h-8 w-8 text-[10px]", md: "h-9 w-9 text-[11px]", lg: "h-10 w-10 text-[12px]" };
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center rounded-full bg-[#ecece3] font-semibold uppercase text-[#4f5638] ring-1 ring-black/[0.04]",
        sizes[size]
      )}
    >
      {initials(conversation) || <UserRound size={14} />}
    </div>
  );
}

export function ChannelBadge({ channel, compact = false }: { channel: Channel; compact?: boolean }) {
  if (!isChannel(channel)) return null;
  const meta = CHANNEL_META[channel];
  return (
    <span
      title={channelLabel(channel)}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-[0.08em] ring-1 ring-inset",
        meta.tone
      )}
    >
      {compact ? meta.short : meta.label}
    </span>
  );
}

export function StatusBadge({ status }: { status: LeadStatus | null | undefined }) {
  if (!status || !isLeadStatus(status)) return null;
  const meta = LEAD_STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.06em] ring-1 ring-inset",
        meta.tone
      )}
    >
      {meta.label}
    </span>
  );
}

export function DeliveryStatus({ message }: { message: MessageRecord }) {
  if (message.direction !== "OUTBOUND") return null;
  if (message.status === "FAILED") {
    return <AlertCircle size={12} className="text-rose-400" aria-label="Failed" />;
  }
  if (message.status === "READ") {
    return <CheckCheck size={13} className="text-sky-300" aria-label="Read" />;
  }
  if (message.status === "DELIVERED") {
    return <CheckCheck size={13} className="text-white/55" aria-label="Delivered" />;
  }
  if (message.status === "PENDING") {
    return <Clock3 size={11} className="text-white/45" aria-label="Pending" />;
  }
  return <Check size={13} className="text-white/55" aria-label="Sent" />;
}
