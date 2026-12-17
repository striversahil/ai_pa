import type { Metadata } from "next";
import {
  getConversation,
  getInboxCounts,
  getLastWebhookAt,
  listConversations,
  listMessages,
} from "@/lib/inbox";
import { getLeadDetail } from "@/lib/leads";
import { listLeadSources, listUsers } from "@/lib/lead-sources";
import { getSendingSettings } from "@/lib/settings";
import { listTemplates } from "@/lib/templates";
import { InboxWorkspace } from "@/components/inbox/inbox-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Global Inbox — ap_flow",
};

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string; source?: string }>;
}) {
  const params = await searchParams;
  const [conversations, counts, templates, sending, lastWebhookAt, sources, users] = await Promise.all([
    listConversations(),
    getInboxCounts(),
    listTemplates("APPROVED"),
    getSendingSettings(),
    getLastWebhookAt(),
    listLeadSources(),
    listUsers(),
  ]);
  const requested = typeof params.c === "string" ? params.c : null;
  const selectedId =
    (requested && conversations.some((conversation) => conversation.id === requested) ? requested : null) ||
    conversations[0]?.id ||
    null;
  const conversation = selectedId ? await getConversation(selectedId) : null;
  const [messages, lead] = await Promise.all([
    selectedId ? listMessages(selectedId) : Promise.resolve([]),
    conversation?.lead_id ? getLeadDetail(conversation.lead_id) : Promise.resolve(null),
  ]);

  return (
    <InboxWorkspace
      initialConversations={conversations}
      initialCounts={counts}
      initialConversation={conversation}
      initialMessages={messages}
      initialLead={lead}
      templates={templates}
      initialSelectedId={selectedId}
      defaultCountry={sending.defaultCountry}
      lastWebhookAt={lastWebhookAt}
      initialSources={sources}
      initialUsers={users}
      initialSource={typeof params.source === "string" ? params.source : "all"}
    />
  );
}
