import type { Metadata } from "next";
import { getConversation, getInboxCounts, getLastWebhookAt, listConversations, listMessages } from "@/lib/inbox";
import { getSendingSettings } from "@/lib/settings";
import { listTemplates } from "@/lib/templates";
import { InboxWorkspace } from "@/components/inbox/inbox-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Inbox — ap_flow",
};

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ c?: string }>;
}) {
  const params = await searchParams;
  const [conversations, counts, templates, sending, lastWebhookAt] = await Promise.all([
    listConversations(),
    getInboxCounts(),
    listTemplates("APPROVED"),
    getSendingSettings(),
    getLastWebhookAt(),
  ]);
  const requested = typeof params.c === "string" ? params.c : null;
  const selectedId =
    (requested && conversations.some((conversation) => conversation.id === requested) ? requested : null) ||
    conversations[0]?.id ||
    null;
  const conversation = selectedId ? await getConversation(selectedId) : null;
  const messages = selectedId ? await listMessages(selectedId) : [];

  return (
    <InboxWorkspace
      initialConversations={conversations}
      initialCounts={counts}
      initialConversation={conversation}
      initialMessages={messages}
      templates={templates}
      initialSelectedId={selectedId}
      defaultCountry={sending.defaultCountry}
      lastWebhookAt={lastWebhookAt}
    />
  );
}
