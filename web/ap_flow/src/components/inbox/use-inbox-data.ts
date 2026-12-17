"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ConversationRecord,
  InboxCounts,
  LeadDetail,
  LeadSourceRecord,
  MessageRecord,
  UserRecord,
} from "@/lib/types";
import type { InboxFilterState } from "./inbox-query";
import { ALL_FILTERS, buildQuery } from "./inbox-query";

export interface InboxDataProps {
  initialConversations: ConversationRecord[];
  initialCounts: InboxCounts;
  initialConversation: ConversationRecord | null;
  initialMessages: MessageRecord[];
  initialLead: LeadDetail | null;
  initialSelectedId: string | null;
  lastWebhookAt: string | null;
  initialSources: LeadSourceRecord[];
  initialUsers: Array<Pick<UserRecord, "id" | "name" | "email">>;
  initialSource?: string | "all";
}

export function useInboxData(props: InboxDataProps) {
  const [conversations, setConversations] = useState(props.initialConversations);
  const [counts, setCounts] = useState(props.initialCounts);
  const [sources, setSources] = useState(props.initialSources);
  const [users, setUsers] = useState(props.initialUsers);
  const [selectedId, setSelectedId] = useState(props.initialSelectedId);
  const [conversation, setConversation] = useState(props.initialConversation);
  const [messages, setMessages] = useState(props.initialMessages);
  const [lead, setLead] = useState<LeadDetail | null>(props.initialLead);
  const [filters, setFilters] = useState<InboxFilterState>({
    ...ALL_FILTERS,
    source: props.initialSource && props.initialSource !== "all" ? props.initialSource : "all",
  });
  const [searchInput, setSearchInput] = useState("");
  const [query, setQuery] = useState("");
  const [loadingThread, setLoadingThread] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [webhookAt] = useState(props.lastWebhookAt);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchInput), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const refreshCounts = useCallback(async () => {
    try {
      const response = await fetch("/api/inbox/counts");
      if (response.ok) setCounts((await response.json()) as InboxCounts);
    } catch {
      // The next poll will recover.
    }
  }, []);

  const loadList = useCallback(
    async (override?: { filters?: InboxFilterState; query?: string }) => {
      const activeFilters = override?.filters ?? filters;
      const activeQuery = override?.query ?? query;
      try {
        const response = await fetch("/api/inbox?" + buildQuery(activeFilters, activeQuery));
        if (!response.ok) return;
        const data = (await response.json()) as {
          conversations: ConversationRecord[];
          counts: InboxCounts;
          sources?: LeadSourceRecord[];
          users?: Array<Pick<UserRecord, "id" | "name" | "email">>;
        };
        setConversations(data.conversations);
        setCounts(data.counts);
        if (data.sources) setSources(data.sources);
        if (data.users) setUsers(data.users);
      } catch {
        // Keep the current list while the connection recovers.
      }
    },
    [filters, query]
  );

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
        lead?: LeadDetail | null;
      };
      setConversation(data.conversation);
      setMessages(data.messages);
      setLead(data.lead || null);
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
      setLead(null);
      return;
    }
    let cancelled = false;
    setLoadingThread(true);
    void loadThread(selectedId, true)
      .catch(() => setError("Could not load this conversation."))
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    const timer = setInterval(() => {
      if (!cancelled) void loadThread(selectedId, true).catch(() => undefined);
    }, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [selectedId, loadThread]);

  function updateConversation(next: ConversationRecord) {
    setConversation(next);
    setConversations((current) => current.map((item) => (item.id === next.id ? { ...item, ...next } : item)));
  }

  function selectConversation(id: string) {
    setSelectedId(id);
    setError(null);
    setNotice(null);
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

  const selectedConversation =
    (conversation && conversation.id === selectedId ? conversation : null) ||
    conversations.find((item) => item.id === selectedId) ||
    null;
  const activeLead = lead && lead.lead.conversation_id === selectedId ? lead : null;

  return {
    conversations,
    counts,
    sources,
    users,
    selectedId,
    setSelectedId,
    selectedConversation,
    conversation,
    setConversation,
    messages,
    setMessages,
    activeLead,
    lead,
    setLead,
    filters,
    setFilters,
    searchInput,
    setSearchInput,
    query,
    setQuery,
    loadingThread,
    refreshing,
    error,
    setError,
    notice,
    setNotice,
    webhookAt,
    refreshCounts,
    loadList,
    loadThread,
    updateConversation,
    selectConversation,
    refreshAll,
  };
}

export type InboxDataState = ReturnType<typeof useInboxData>;
