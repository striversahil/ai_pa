"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock3,
  Hand,
  Inbox,
  Info,
  LockKeyhole,
  MessageSquare,
  MessageSquarePlus,
  RefreshCw,
  Search,
  Sparkles,
  Undo2,
  UserRound,
  Webhook,
} from "lucide-react";
import { COMMAND_HINTS, parseInboxCommand } from "@/lib/inbox-commands";
import { isWindowOpen, mediaFilename } from "@/lib/inbox-utils";
import type {
  ConversationMode,
  ConversationRecord,
  InboxCounts,
  InboxFilter,
  MessageRecord,
  TemplateRecord,
} from "@/lib/types";
import { cn } from "../ui";
import { Composer } from "./composer";
import { ContactPanel } from "./contact-panel";
import { InboxMessageMedia, SharedContactCard, SharedLocationCard } from "./inbox-message-content";
import { NewChatDialog } from "./new-chat-dialog";
import { TemplatePicker } from "./template-picker";

const FILTERS: Array<{ id: InboxFilter; label: string; key: keyof InboxCounts }> = [
  { id: "all", label: "All", key: "all" },
  { id: "unread", label: "Unread", key: "unread" },
  { id: "open", label: "Open", key: "open" },
  { id: "needs_template", label: "Needs template", key: "needs_template" },
];

function initials(conversation: ConversationRecord): string {
  const name = (conversation.name || "").trim();
  if (name && !name.startsWith("+")) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || "")
      .join("");
  }
  return conversation.phone.slice(-2);
}

function timeLabel(value: string | null): string {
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

function messageTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function dayKey(value: string): string {
  return new Date(value).toDateString();
}

function dayLabel(value: string): string {
  const date = new Date(value);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return "Today";
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" });
}

function DeliveryStatus({ message }: { message: MessageRecord }) {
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

function Avatar({ conversation, size = "md" }: { conversation: ConversationRecord; size?: "sm" | "md" | "lg" }) {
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

export function InboxWorkspace({
  initialConversations,
  initialCounts,
  initialConversation,
  initialMessages,
  templates,
  initialSelectedId,
  defaultCountry,
  lastWebhookAt,
}: {
  initialConversations: ConversationRecord[];
  initialCounts: InboxCounts;
  initialConversation: ConversationRecord | null;
  initialMessages: MessageRecord[];
  templates: TemplateRecord[];
  initialSelectedId: string | null;
  defaultCountry: string;
  lastWebhookAt: string | null;
}) {
  const [conversations, setConversations] = useState(initialConversations);
  const [counts, setCounts] = useState(initialCounts);
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [conversation, setConversation] = useState(initialConversation);
  const [messages, setMessages] = useState(initialMessages);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatError, setNewChatError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [focusToken, setFocusToken] = useState(0);
  const [webhookAt] = useState(lastWebhookAt);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchInput), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        Boolean(target?.isContentEditable);
      if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        setNewChatError(null);
        setNewChatOpen(true);
      }
      if (event.key === "Escape") setContactOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const refreshCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/inbox/counts");
      if (response.ok) setCounts((await response.json()) as InboxCounts);
    } catch {
      // The next poll will recover.
    }
  }, []);

  const loadList = useCallback(async (nextFilter: InboxFilter = filter, nextQuery: string = query) => {
    try {
      const response = await fetch(
        "/api/inbox?filter=" + nextFilter + "&q=" + encodeURIComponent(nextQuery)
      );
      if (!response.ok) return;
      const data = (await response.json()) as { conversations: ConversationRecord[]; counts: InboxCounts };
      setConversations(data.conversations);
      setCounts(data.counts);
    } catch {
      // Keep the current list while the connection recovers.
    }
  }, [filter, query]);

  useEffect(() => {
    void loadList();
    const timer = setInterval(() => void loadList(), 15000);
    return () => clearInterval(timer);
  }, [loadList]);

  const loadThread = useCallback(
    async (id: string, markRead = true) => {
      const response = await fetch("/api/inbox/" + id);
      if (!response.ok) return;
      const data = (await response.json()) as {
        conversation: ConversationRecord;
        messages: MessageRecord[];
      };
      setConversation(data.conversation);
      setMessages(data.messages);
      if (markRead && data.conversation.unread_count > 0) {
        const readResponse = await fetch("/api/inbox/" + id + "/read", { method: "POST" });
        if (readResponse.ok) {
          const readData = (await readResponse.json()) as { conversation: ConversationRecord };
          setConversation(readData.conversation);
          setConversations((current) =>
            current.map((item) => (item.id === id ? { ...item, unread_count: 0 } : item))
          );
          await refreshCounts();
          window.dispatchEvent(new Event("inbox:changed"));
        }
      }
    },
    [refreshCounts]
  );

  useEffect(() => {
    if (!selectedId) {
      setConversation(null);
      setMessages([]);
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    void loadThread(selectedId)
      .catch(() => setError("Could not load this conversation."))
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    const timer = setInterval(() => {
      if (!cancelled) void loadThread(selectedId, false).catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedId, loadThread]);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages.length, selectedId]);

  function updateConversation(next: ConversationRecord) {
    setConversation(next);
    setConversations((current) =>
      current.map((item) => (item.id === next.id ? { ...item, ...next } : item))
    );
  }

  function selectConversation(id: string) {
    setSelectedId(id);
    setError(null);
    setNotice(null);
  }

  async function changeMode(mode: ConversationMode) {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/inbox/" + selectedId + "/mode", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode }),
      });
      const data = (await response.json()) as { conversation?: ConversationRecord; error?: string };
      if (!response.ok || !data.conversation) {
        setError(data.error || "Could not change the conversation mode.");
        return;
      }
      updateConversation(data.conversation);
      setNotice(
        mode === "HUMAN"
          ? "You are handling this chat. Type a custom reply below."
          : "Conversation released to automatic mode."
      );
      if (mode === "HUMAN") setFocusToken((value) => value + 1);
      window.dispatchEvent(new Event("inbox:changed"));
    } catch {
      setError("Could not change the conversation mode.");
    } finally {
      setBusy(false);
    }
  }

  async function sendText(value: string) {
    if (!selectedId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/inbox/" + selectedId + "/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "text", text: value }),
      });
      const data = (await response.json()) as {
        message?: MessageRecord;
        conversation?: ConversationRecord;
        error?: string;
        code?: string;
      };
      if (!response.ok || !data.message || !data.conversation) {
        setError(data.error || "Could not send the message.");
        if (data.code === "WINDOW_CLOSED") setPickerOpen(true);
        return;
      }
      setMessages((current) => [...current, data.message as MessageRecord]);
      updateConversation(data.conversation);
      setText("");
      void refreshCounts();
      window.dispatchEvent(new Event("inbox:changed"));
    } catch {
      setError("Could not send the message.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSend() {
    if (!conversation) return;
    const command = parseInboxCommand(text);
    if (command.type === "help") {
      setNotice(COMMAND_HINTS.map((item) => item.command + " — " + item.description).join("  ·  "));
      return;
    }
    if (command.type === "unknown") {
      setError("Unknown command " + command.command + ". Try /intervene, /release or /help.");
      return;
    }
    if (command.type === "release") {
      await changeMode("AUTO");
      setText("");
      return;
    }
    if (command.type === "intervene") {
      if (conversation.mode !== "HUMAN") await changeMode("HUMAN");
      if (!command.body) {
        setText("");
        setFocusToken((value) => value + 1);
        return;
      }
      await sendText(command.body);
      return;
    }
    if (!command.body) return;
    await sendText(command.body);
  }

  async function sendTemplate(templateId: string, params: Record<string, string>) {
    if (!selectedId) return;
    setBusy(true);
    setPickerError(null);
    try {
      const response = await fetch("/api/inbox/" + selectedId + "/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "template", templateId, params }),
      });
      const data = (await response.json()) as {
        message?: MessageRecord;
        conversation?: ConversationRecord;
        error?: string;
      };
      if (!response.ok || !data.message || !data.conversation) {
        setPickerError(data.error || "Could not send the template.");
        return;
      }
      setMessages((current) => [...current, data.message as MessageRecord]);
      updateConversation(data.conversation);
      setPickerOpen(false);
      setNotice("Template sent. Free-form replies unlock when the customer replies.");
      void refreshCounts();
      window.dispatchEvent(new Event("inbox:changed"));
    } catch {
      setPickerError("Could not send the template.");
    } finally {
      setBusy(false);
    }
  }

  async function createConversation(phone: string, name: string) {
    setCreating(true);
    setNewChatError(null);
    try {
      const response = await fetch("/api/inbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, name }),
      });
      const data = (await response.json()) as {
        conversation?: ConversationRecord;
        created?: boolean;
        error?: string;
      };
      if (!response.ok || !data.conversation) {
        setNewChatError(data.error || "Could not start that conversation.");
        return;
      }
      setNewChatOpen(false);
      setFilter("all");
      setSearchInput("");
      setQuery("");
      await loadList("all", "");
      setSelectedId(data.conversation.id);
      setConversation(data.conversation);
      setMessages([]);
      setError(null);
      const open = isWindowOpen(data.conversation.service_window_expires_at);
      if (!open) {
        setPickerError(null);
        setPickerOpen(true);
        setNotice(
          data.created
            ? "Conversation created. Send an approved template to start it."
            : "This number has no open 24-hour window. Send a template to reopen the chat."
        );
      } else {
        setNotice(data.created ? "Conversation created. Type your first reply below." : "Conversation opened.");
        setFocusToken((value) => value + 1);
      }
    } catch {
      setNewChatError("Could not reach the server.");
    } finally {
      setCreating(false);
    }
  }

  async function renameContact(name: string): Promise<string | null> {
    if (!selectedId) return "No conversation selected.";
    try {
      const response = await fetch("/api/inbox/" + selectedId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await response.json()) as { conversation?: ConversationRecord; error?: string };
      if (!response.ok || !data.conversation) return data.error || "Could not rename this contact.";
      updateConversation(data.conversation);
      return null;
    } catch {
      return "Could not reach the server.";
    }
  }

  async function refreshAll() {
    setRefreshing(true);
    try {
      await Promise.all([loadList(), selectedId ? loadThread(selectedId, false) : Promise.resolve()]);
    } catch {
      setError("Could not refresh the inbox.");
    } finally {
      setRefreshing(false);
    }
  }

  function openTemplates() {
    setPickerError(null);
    setPickerOpen(true);
  }

  const selectedConversation =
    (conversation && conversation.id === selectedId ? conversation : null) ||
    conversations.find((item) => item.id === selectedId) ||
    null;
  const windowOpen = selectedConversation
    ? isWindowOpen(selectedConversation.service_window_expires_at, now)
    : false;
  const activeFilter = useMemo(() => FILTERS.find((item) => item.id === filter) || FILTERS[0], [filter]);

  return (
    <div className="relative grid h-[calc(100dvh-118px)] min-h-[560px] overflow-hidden rounded-[22px] border border-[var(--line)] bg-white shadow-[0_24px_70px_-58px_rgba(20,20,18,0.55)] lg:h-[calc(100dvh-134px)] lg:grid-cols-[330px_minmax(0,1fr)]">
      <aside
        className={cn(
          "flex min-h-0 flex-col border-r border-[var(--line)] bg-[#fcfcf8]",
          selectedId ? "hidden lg:flex" : "flex"
        )}
      >
        <div className="border-b border-[var(--line)] px-4 pb-3 pt-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#6b7f1a]">Conversations</p>
              <h1 className="mt-1 flex items-baseline gap-2 text-[24px] font-semibold tracking-[-0.045em] text-[var(--ink)]">
                Inbox
                <span className="rounded-full bg-[#efefe6] px-2 py-0.5 text-[10px] font-semibold tracking-normal text-[var(--muted)]">
                  {counts.all}
                </span>
              </h1>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewChatError(null);
                setNewChatOpen(true);
              }}
              className="btn btn-primary h-9 px-3 text-[11px]"
              title="Start a new chat (N)"
            >
              <MessageSquarePlus size={14} /> <span className="hidden xl:inline">New chat</span>
            </button>
          </div>

          <div className="relative mt-3">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              value={searchInput}
              onChange={(event) => setSearchInput(event.target.value)}
              placeholder="Search name or number"
              className="h-9 w-full rounded-xl border border-[var(--line)] bg-white pl-9 pr-9 text-[12px] text-[var(--ink)] outline-none transition placeholder:text-slate-400 focus:border-[#c8e85a] focus:ring-2 focus:ring-[#d9ff57]/30"
            />
            <button
              type="button"
              onClick={() => void refreshAll()}
              disabled={refreshing}
              aria-label="Refresh inbox"
              title="Refresh inbox"
              className="absolute right-1 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-[var(--ink)]"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
            </button>
          </div>

          <div className="mt-2 flex items-center gap-1 overflow-x-auto pb-0.5 scroll-thin">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold transition",
                  filter === item.id ? "bg-[#141412] text-white" : "text-[var(--muted)] hover:bg-[#f1f1e9]"
                )}
              >
                {item.label}
                {counts[item.key] > 0 ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[8.5px] tabular-nums",
                      filter === item.id ? "bg-[var(--brand)] text-[#141412]" : "bg-[#e9e9de] text-[var(--muted)]"
                    )}
                  >
                    {counts[item.key] > 99 ? "99+" : counts[item.key]}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>

        {!webhookAt ? (
          <Link
            href="/settings"
            className="mx-3 mt-3 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2.5 text-[10px] leading-relaxed text-amber-800 transition hover:border-amber-300"
          >
            <Webhook size={13} className="mt-0.5 shrink-0 text-amber-600" />
            <span>
              <span className="font-semibold">No webhook events yet.</span> Finish the Meta callback in Settings so
              incoming chats appear here.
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
                {query || filter !== "all" ? "No chats found" : "No conversations yet"}
              </p>
              <p className="mt-1 max-w-[235px] text-[11.5px] leading-relaxed text-[var(--muted)]">
                {query || filter !== "all"
                  ? "Try a different search or filter."
                  : "Customer replies show up here automatically. You can also start a chat with any number."}
              </p>
              {!query && filter === "all" ? (
                <div className="mt-4 flex flex-col items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewChatError(null);
                      setNewChatOpen(true);
                    }}
                    className="btn btn-primary h-8 text-[11px]"
                  >
                    <MessageSquarePlus size={13} /> New chat
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput("");
                    setFilter("all");
                  }}
                  className="mt-3 text-[11px] font-semibold text-[#6b7f1a] hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>
          ) : (
            <ul className="p-1.5">
              {conversations.map((item) => {
                const active = item.id === selectedId;
                const open = isWindowOpen(item.service_window_expires_at, now);
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => selectConversation(item.id)}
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
                            {item.name || item.phone}
                          </p>
                          <span className="shrink-0 text-[9.5px] text-[var(--muted)]">
                            {timeLabel(item.last_message_at)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5">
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
                          ) : !open ? (
                            <Clock3 size={10} className="shrink-0 text-amber-500" aria-label="Template only" />
                          ) : null}
                          {item.unread_count > 0 ? (
                            <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[var(--brand)] px-1 text-[9px] font-bold text-[#141412]">
                              {item.unread_count > 9 ? "9+" : item.unread_count}
                            </span>
                          ) : null}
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
            <span
              className={cn(
                "h-1.5 w-1.5 rounded-full",
                webhookAt ? "bg-emerald-500" : "bg-amber-500"
              )}
            />
            <span className="min-w-0 flex-1 truncate">
              {webhookAt
                ? "Live · incoming replies arrive automatically"
                : "Live · waiting for the first webhook event"}
            </span>
            <Link href="/settings" className="shrink-0 font-semibold text-[#6b7f1a] hover:underline">
              Settings
            </Link>
          </div>
        </div>
      </aside>

      <section className={cn("relative flex min-h-0 min-w-0 flex-col bg-white", selectedId ? "flex" : "hidden lg:flex")}>
        {selectedConversation ? (
          <>
            <header className="flex items-center gap-2.5 border-b border-[var(--line)] px-3 py-3 sm:gap-3 sm:px-4">
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[var(--muted)] transition hover:bg-[#f3f3ec] lg:hidden"
                aria-label="Back to conversations"
              >
                <ArrowLeft size={17} />
              </button>
              <Avatar conversation={selectedConversation} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-[14px] font-semibold tracking-[-0.02em] text-[var(--ink)]">
                    {selectedConversation.name || selectedConversation.phone}
                  </h2>
                  <span className="hidden rounded-full bg-[#f1f1e9] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-[var(--muted)] sm:inline-flex">
                    {selectedConversation.mode === "HUMAN" ? "Human" : "Auto"}
                  </span>
                  <span
                    className={cn(
                      "hidden items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-semibold sm:inline-flex",
                      windowOpen ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", windowOpen ? "bg-emerald-500" : "bg-amber-500")} />
                    {windowOpen ? "Window open" : "Template only"}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]">{selectedConversation.phone}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => setContactOpen((value) => !value)}
                  className={cn("btn btn-ghost h-8 px-2.5 text-[10.5px]", contactOpen && "border-[#c8e85a] bg-[var(--brand-soft)]")}
                  title="Contact details"
                >
                  <Info size={13} /> <span className="hidden xl:inline">Details</span>
                </button>
                <button type="button" onClick={openTemplates} disabled={busy} className="btn btn-primary h-8 px-2.5 text-[10.5px]">
                  <Sparkles size={12} /> <span className="hidden sm:inline">Template</span>
                </button>
                {selectedConversation.mode === "HUMAN" ? (
                  <button
                    type="button"
                    onClick={() => void changeMode("AUTO")}
                    disabled={busy}
                    className="btn btn-ghost h-8 px-2.5 text-[10.5px]"
                    title="Release to automatic"
                  >
                    <Undo2 size={12} /> <span className="hidden xl:inline">Release</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void changeMode("HUMAN")}
                    disabled={busy || selectedConversation.opted_out}
                    className="btn btn-ghost h-8 px-2.5 text-[10.5px]"
                    title="Take over this chat"
                  >
                    <Hand size={12} /> <span className="hidden xl:inline">Intervene</span>
                  </button>
                )}
              </div>
            </header>

            <div ref={scrollRef} className="chat-canvas inbox-scroll min-h-0 flex-1 overflow-y-auto px-3 py-4 sm:px-6">
              {selectedConversation.opted_out ? (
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
                  <p className="mt-3 text-[14px] font-semibold text-[var(--ink)]">No messages yet</p>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-[var(--muted)]">
                    {windowOpen
                      ? "This customer has an open conversation window. Send a reply below."
                      : "Send an approved template to start this conversation. The customer's reply will open the 24-hour window."}
                  </p>
                  {!windowOpen ? (
                    <button type="button" onClick={openTemplates} disabled={selectedConversation.opted_out} className="btn btn-primary mt-4 h-8 text-[11px]">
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
                          <div className={cn("max-w-[88%] px-3.5 py-2.5 sm:max-w-[78%]", outbound ? "message-out" : "message-in")}>
                            {message.type !== "TEXT" ? (
                              <p
                                className={cn(
                                  "mb-1 text-[8.5px] font-semibold uppercase tracking-[0.12em]",
                                  outbound ? "text-white/45" : "text-[var(--muted)]"
                                )}
                              >
                                {message.type}
                                {message.template_id ? " · template" : ""}
                              </p>
                            ) : null}
                            {message.type === "CONTACTS" ? (
                              <SharedContactCard raw={message.raw} />
                            ) : message.type === "LOCATION" ? (
                              <SharedLocationCard raw={message.raw} />
                            ) : (
                              <>
                                {message.media_id && ["IMAGE", "STICKER", "VIDEO", "AUDIO", "DOCUMENT"].includes(message.type) ? (
                                  <InboxMessageMedia message={message} conversationId={selectedConversation.id} />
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
                              <p className={cn("mt-1 text-[9.5px] leading-relaxed", outbound ? "text-rose-200" : "text-rose-600")}>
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
                  <div ref={bottomRef} />
                </div>
              )}
            </div>

            <Composer
              conversation={selectedConversation}
              text={text}
              onTextChange={setText}
              onSend={() => void handleSend()}
              onMode={(mode) => void changeMode(mode)}
              onOpenTemplates={openTemplates}
              busy={busy}
              error={error}
              notice={notice}
              now={now}
              focusToken={focusToken}
            />
          </>
        ) : (
          <div className="flex h-full min-h-[560px] flex-col items-center justify-center px-8 text-center">
            <div className="grid h-14 w-14 place-items-center rounded-[18px] bg-[var(--brand-soft)] text-[#5e7015]">
              <Inbox size={25} />
            </div>
            <h2 className="mt-4 text-[18px] font-semibold tracking-[-0.03em] text-[var(--ink)]">
              {activeFilter.id === "all" ? "Pick a conversation" : activeFilter.label}
            </h2>
            <p className="mt-1.5 max-w-[300px] text-[12px] leading-relaxed text-[var(--muted)]">
              Open any chat to see customer replies, send a template or take over inside the 24-hour window.
            </p>
            <button
              type="button"
              onClick={() => {
                setNewChatError(null);
                setNewChatOpen(true);
              }}
              className="btn btn-primary mt-5"
            >
              <MessageSquarePlus size={14} /> New chat
            </button>
            <Link href="/templates" className="mt-3 text-[11px] font-semibold text-[#6b7f1a] hover:underline">
              Browse approved templates
            </Link>
          </div>
        )}
      </section>

      {contactOpen && selectedConversation ? (
        <>
          <button
            type="button"
            aria-label="Close contact details"
            onClick={() => setContactOpen(false)}
            className="absolute inset-0 z-20 bg-slate-950/20 backdrop-blur-[1px] lg:hidden"
          />
          <ContactPanel
            open={contactOpen}
            conversation={selectedConversation}
            onClose={() => setContactOpen(false)}
            onMode={(mode) => void changeMode(mode)}
            onOpenTemplates={() => {
              setContactOpen(false);
              openTemplates();
            }}
            onRename={renameContact}
            busy={busy}
          />
        </>
      ) : null}

      {pickerOpen && selectedConversation ? (
        <TemplatePicker
          templates={templates}
          onClose={() => setPickerOpen(false)}
          onSend={(templateId, params) => void sendTemplate(templateId, params)}
          busy={busy}
          error={pickerError}
        />
      ) : null}

      <NewChatDialog
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onSubmit={(phone, name) => void createConversation(phone, name)}
        busy={creating}
        error={newChatError}
        defaultCountry={defaultCountry}
      />
    </div>
  );
}
