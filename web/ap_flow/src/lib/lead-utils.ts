import type {
  Channel,
  InboxQuery,
  LeadPriority,
  LeadStatus,
  LeadTimelineItem,
  MessageRecord,
  LeadEventRecord,
} from "./types";

export const CHANNELS: Channel[] = [
  "WHATSAPP",
  "EMAIL",
  "INDIAMART",
  "TRADEINDIA",
  "ALIBABA",
  "JUSTDIAL",
  "META_ADS",
  "WEB",
  "MANUAL",
  "OTHER",
];

export const CHANNEL_META: Record<Channel, { label: string; short: string; tone: string }> = {
  WHATSAPP: { label: "WhatsApp", short: "WA", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  EMAIL: { label: "Email", short: "EM", tone: "bg-sky-50 text-sky-700 ring-sky-200" },
  INDIAMART: { label: "IndiaMART", short: "IM", tone: "bg-orange-50 text-orange-700 ring-orange-200" },
  TRADEINDIA: { label: "TradeIndia", short: "TI", tone: "bg-amber-50 text-amber-700 ring-amber-200" },
  ALIBABA: { label: "Alibaba.com", short: "AL", tone: "bg-red-50 text-red-700 ring-red-200" },
  JUSTDIAL: { label: "JustDial", short: "JD", tone: "bg-violet-50 text-violet-700 ring-violet-200" },
  META_ADS: { label: "Meta Ads", short: "AD", tone: "bg-blue-50 text-blue-700 ring-blue-200" },
  WEB: { label: "Web", short: "WEB", tone: "bg-slate-100 text-slate-700 ring-slate-200" },
  MANUAL: { label: "Manual", short: "MAN", tone: "bg-slate-100 text-slate-700 ring-slate-200" },
  OTHER: { label: "Other", short: "OT", tone: "bg-slate-100 text-slate-700 ring-slate-200" },
};

export const LEAD_STATUSES: LeadStatus[] = ["NEW", "CONTACTED", "QUALIFIED", "QUOTED", "WON", "LOST", "SPAM"];

export const LEAD_STATUS_META: Record<LeadStatus, { label: string; tone: string }> = {
  NEW: { label: "New", tone: "bg-[var(--brand-soft)] text-[#4b5d12] ring-[#d9e6a0]" },
  CONTACTED: { label: "Contacted", tone: "bg-sky-50 text-sky-700 ring-sky-200" },
  QUALIFIED: { label: "Qualified", tone: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  QUOTED: { label: "Quoted", tone: "bg-violet-50 text-violet-700 ring-violet-200" },
  WON: { label: "Won", tone: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  LOST: { label: "Lost", tone: "bg-slate-100 text-slate-600 ring-slate-200" },
  SPAM: { label: "Spam", tone: "bg-rose-50 text-rose-700 ring-rose-200" },
};

export const LEAD_PRIORITIES: LeadPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];

export const LEAD_PRIORITY_META: Record<LeadPriority, { label: string; tone: string }> = {
  LOW: { label: "Low", tone: "bg-slate-100 text-slate-600" },
  NORMAL: { label: "Normal", tone: "bg-slate-100 text-slate-700" },
  HIGH: { label: "High", tone: "bg-amber-100 text-amber-800" },
  URGENT: { label: "Urgent", tone: "bg-rose-100 text-rose-800" },
};

export const INBOX_FILTERS: Array<{ id: "all" | "unread" | "open" | "needs_template"; label: string; key: "all" | "unread" | "open" | "needs_template" }> = [
  { id: "all", label: "All", key: "all" },
  { id: "unread", label: "Unread", key: "unread" },
  { id: "open", label: "Open", key: "open" },
  { id: "needs_template", label: "Needs template", key: "needs_template" },
];

export function isChannel(value: unknown): value is Channel {
  return typeof value === "string" && (CHANNELS as string[]).includes(value);
}

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (LEAD_STATUSES as string[]).includes(value);
}

export function isLeadPriority(value: unknown): value is LeadPriority {
  return typeof value === "string" && (LEAD_PRIORITIES as string[]).includes(value);
}

export function builtinSourceId(channel: Channel): string {
  return "builtin:" + channel.toLowerCase();
}

/** Normalizes how an identifier is indexed per channel. */
export function normalizeIdentity(channel: Channel, identifier: string): string {
  const clean = identifier.trim();
  if (channel === "EMAIL") return clean.toLowerCase();
  if (channel === "WHATSAPP") return clean.replace(/[\s\-()]/g, "");
  return clean;
}

export function channelLabel(channel: Channel | null | undefined): string {
  return channel && isChannel(channel) ? CHANNEL_META[channel].label : "Channel";
}

/** Parses query-string filters without trusting their shape. */
export function parseInboxQuery(params: URLSearchParams): InboxQuery {
  const filter = params.get("filter") || "all";
  const channel = (params.get("channel") || "all").toUpperCase();
  const status = (params.get("status") || "all").toUpperCase();
  const source = (params.get("source") || "all").trim();
  const assignee = (params.get("assignee") || "all").trim();
  return {
    filter: INBOX_FILTERS.some((item) => item.id === filter)
      ? (filter as InboxQuery["filter"])
      : "all",
    search: params.get("q") || "",
    channel: isChannel(channel) ? channel : "all",
    status: isLeadStatus(status) ? status : "all",
    source: source && source !== "all" ? source : "all",
    assignee: assignee && assignee !== "all" ? assignee : "all",
  };
}

export function leadEventSummary(
  kind: "status" | "priority" | "assignee" | "note" | "updated",
  from: string | null | undefined,
  to: string | null | undefined
): string {
  if (kind === "status") return `Stage changed from ${(from || "NEW").toUpperCase()} to ${(to || "NEW").toUpperCase()}`;
  if (kind === "priority") return `Priority changed from ${from || "NORMAL"} to ${to || "NORMAL"}`;
  if (kind === "assignee") return to ? `Assigned to ${to}` : "Returned to unassigned";
  if (kind === "note") return "Note added";
  return "Lead details updated";
}

/** Recomputes orders so an old message cannot move the inbox preview backwards. */
export function mergeTimeline(
  events: LeadEventRecord[],
  messages: MessageRecord[]
): LeadTimelineItem[] {
  const items: LeadTimelineItem[] = [
    ...events.map((event) => ({
      id: event.id,
      kind: "event" as const,
      type: event.type,
      summary: event.summary || "Lead updated",
      detail: event.detail,
      actor: event.actor_name || event.actor,
      channel: event.channel,
      direction: null,
      created_at: event.created_at,
    })),
    ...messages.map((message) => ({
      id: message.id,
      kind: "message" as const,
      type: message.type,
      summary:
        (message.direction === "OUTBOUND" ? "You: " : "") + (message.body || "[" + message.type.toLowerCase() + "]"),
      detail: message.error_message,
      actor: null,
      channel: null,
      direction: message.direction,
      created_at: message.created_at,
    })),
  ];
  return items.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function leadTitleFallback(input: {
  title?: string | null;
  description?: string | null;
  contactName?: string | null;
  identifier?: string | null;
}): string {
  const title = input.title?.trim();
  if (title) return title.slice(0, 120);
  const description = input.description?.trim();
  if (description) return description.slice(0, 120);
  const name = input.contactName?.trim();
  if (name) return name.slice(0, 120);
  return input.identifier?.trim().slice(0, 120) || "New lead";
}
