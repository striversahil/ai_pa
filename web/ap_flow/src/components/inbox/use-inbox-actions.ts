"use client";

import { useEffect, useState } from "react";
import { parseInboxCommand, COMMAND_HINTS } from "@/lib/inbox-commands";
import type { ConversationMode, ConversationRecord, LeadDetail, MessageRecord } from "@/lib/types";
import { ALL_FILTERS } from "./inbox-query";
import type { InboxDataState } from "./use-inbox-data";

export function useInboxActions(data: InboxDataState) {
  const {
    selectedId,
    conversation,
    setConversation,
    setMessages,
    setLead,
    setSelectedId,
    setFilters,
    setSearchInput,
    setQuery,
    setError,
    setNotice,
    loadList,
    loadThread,
    updateConversation,
    refreshCounts,
  } = data;

  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatError, setNewChatError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [focusToken, setFocusToken] = useState(0);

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
      const result = (await response.json()) as { conversation?: ConversationRecord; error?: string };
      if (!response.ok || !result.conversation) {
        setError(result.error || "Could not change the conversation mode.");
        return;
      }
      updateConversation(result.conversation);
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
      const result = (await response.json()) as {
        message?: MessageRecord;
        conversation?: ConversationRecord;
        error?: string;
        code?: string;
      };
      if (!response.ok || !result.message || !result.conversation) {
        setError(result.error || "Could not send the message.");
        if (result.code === "WINDOW_CLOSED") setPickerOpen(true);
        return;
      }
      setMessages((current) => [...current, result.message as MessageRecord]);
      updateConversation(result.conversation);
      setText("");
      void refreshCounts();
      void loadThread(selectedId, false).catch(() => undefined);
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
      const result = (await response.json()) as {
        message?: MessageRecord;
        conversation?: ConversationRecord;
        error?: string;
      };
      if (!response.ok || !result.message || !result.conversation) {
        setPickerError(result.error || "Could not send the template.");
        return;
      }
      setMessages((current) => [...current, result.message as MessageRecord]);
      updateConversation(result.conversation);
      setPickerOpen(false);
      setNotice("Template sent. Free-form replies unlock when the customer replies.");
      void refreshCounts();
      void loadThread(selectedId, false).catch(() => undefined);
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
      const result = (await response.json()) as {
        conversation?: ConversationRecord;
        created?: boolean;
        error?: string;
      };
      if (!response.ok || !result.conversation) {
        setNewChatError(result.error || "Could not start that conversation.");
        return;
      }
      setNewChatOpen(false);
      setFilters(ALL_FILTERS);
      setSearchInput("");
      setQuery("");
      await loadList({ filters: ALL_FILTERS, query: "" });
      setSelectedId(result.conversation.id);
      setConversation(result.conversation);
      setMessages([]);
      setLead(null);
      setError(null);
      const open = result.conversation.service_window_expires_at
        ? new Date(result.conversation.service_window_expires_at).getTime() > Date.now()
        : Boolean(result.conversation.window_open);
      if (!open) {
        setPickerError(null);
        setPickerOpen(true);
        setNotice(
          result.created
            ? "Conversation created. Send an approved template to start it."
            : "This number has no open 24-hour window. Send a template to reopen the chat."
        );
      } else {
        setNotice(result.created ? "Conversation created. Type your first reply below." : "Conversation opened.");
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
      const result = (await response.json()) as { conversation?: ConversationRecord; error?: string };
      if (!response.ok || !result.conversation) return result.error || "Could not rename this contact.";
      updateConversation(result.conversation);
      return null;
    } catch {
      return "Could not reach the server.";
    }
  }

  async function patchLead(patch: Record<string, unknown>): Promise<string | null> {
    const leadId = data.lead?.lead.id;
    if (!leadId) return "No lead selected.";
    try {
      const response = await fetch("/api/leads/" + leadId, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const result = (await response.json()) as { lead?: LeadDetail; error?: string };
      if (!response.ok || !result.lead) return result.error || "Could not update the lead.";
      setLead(result.lead);
      const updated = result.lead.lead;
      if (conversation) {
        updateConversation({
          ...conversation,
          lead_status: updated.status,
          lead_priority: updated.priority,
          lead_assignee: updated.assignee,
          assignee_name: updated.assignee_name || null,
          lead_title: updated.title,
          source_id: updated.source_id,
          source_name: updated.source_name || null,
          source_channel: updated.channel || null,
        });
      }
      void loadList();
      return null;
    } catch {
      return "Could not reach the server.";
    }
  }

  return {
    text,
    setText,
    busy,
    pickerOpen,
    setPickerOpen,
    pickerError,
    setPickerError,
    newChatOpen,
    setNewChatOpen,
    newChatError,
    setNewChatError,
    creating,
    contactOpen,
    setContactOpen,
    now,
    focusToken,
    changeMode,
    handleSend,
    sendTemplate,
    createConversation,
    renameContact,
    patchLead,
  };
}

export type InboxActionState = ReturnType<typeof useInboxActions>;
