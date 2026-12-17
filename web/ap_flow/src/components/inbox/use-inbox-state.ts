"use client";

import type { LeadSourceRecord, TemplateRecord, UserRecord } from "@/lib/types";
import type { ConversationRecord, InboxCounts, LeadDetail, MessageRecord } from "@/lib/types";
import { useInboxActions } from "./use-inbox-actions";
import { useInboxData } from "./use-inbox-data";

export interface InboxWorkspaceProps {
  initialConversations: ConversationRecord[];
  initialCounts: InboxCounts;
  initialConversation: ConversationRecord | null;
  initialMessages: MessageRecord[];
  initialLead: LeadDetail | null;
  templates: TemplateRecord[];
  initialSelectedId: string | null;
  defaultCountry: string;
  lastWebhookAt: string | null;
  initialSources: LeadSourceRecord[];
  initialUsers: Array<Pick<UserRecord, "id" | "name" | "email">>;
  initialSource?: string | "all";
}

export function useInboxState(props: InboxWorkspaceProps) {
  const data = useInboxData(props);
  const actions = useInboxActions(data);
  return {
    ...data,
    ...actions,
    templates: props.templates,
    defaultCountry: props.defaultCountry,
  };
}
