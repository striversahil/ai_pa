// campaign-send.ts — persist WhatsApp campaign template sends into the Global
// Inbox conversation/message thread and link the campaign recipient row.
import { randomUUID } from "node:crypto";
import { execute, one } from "./db";
import { ensureConversationForPhone } from "./inbox";
import { previewBody } from "./template-payload";
import { createLeadEvent } from "./leads";
import type { CampaignRecord, CampaignRecipient, MessageRecord, TemplateRecord } from "./types";

export async function recordCampaignSend(args: {
  campaign: CampaignRecord;
  template: TemplateRecord;
  recipient: CampaignRecipient;
  wamid: string;
  status?: string;
}): Promise<void> {
  const body = previewBody(args.template.body_text, args.recipient.params || {});
  const conversation = await ensureConversationForPhone(args.recipient.phone, null, { createLead: false });
  const raw = {
    campaign_id: args.campaign.id,
    campaign_name: args.campaign.name,
    template_id: args.template.id,
    template_name: args.template.name,
    media_url: args.recipient.media_url || null,
    params: args.recipient.params || {},
  };
  let message = await one<MessageRecord>("SELECT * FROM messages WHERE wamid = $1", [args.wamid]);
  if (!message) {
    await execute(
      `INSERT OR IGNORE INTO messages
         (id, conversation_id, channel, direction, type, body, template_id, wamid, status, raw,
          created_at, updated_at, campaign_id, campaign_recipient_id)
       VALUES ($1,$2,$3,'OUTBOUND','TEMPLATE',$4,$5,$6,$7,$8,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,$9,$10)`,
      [
        randomUUID(),
        conversation.id,
        conversation.channel || "WHATSAPP",
        body,
        args.template.id,
        args.wamid,
        args.status || "SENT",
        JSON.stringify(raw),
        args.campaign.id,
        args.recipient.id,
      ]
    );
    message = await one<MessageRecord>("SELECT * FROM messages WHERE wamid = $1", [args.wamid]);
  }
  await execute(
    `UPDATE conversations
        SET last_message_at = CURRENT_TIMESTAMP,
            last_message_preview = $2,
            last_message_direction = 'OUTBOUND',
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [conversation.id, body.slice(0, 200)]
  );
  await execute(
    `UPDATE campaign_recipients
        SET conversation_id = $2,
            contact_id = $3,
            message_id = $4,
            sent_at = COALESCE(sent_at, CURRENT_TIMESTAMP),
            updated_at = CURRENT_TIMESTAMP
      WHERE id = $1`,
    [args.recipient.id, conversation.id, conversation.contact_id || null, message?.id || null]
  );
  if (conversation.lead_id) {
    await createLeadEvent({
      leadId: conversation.lead_id,
      contactId: conversation.contact_id || null,
      conversationId: conversation.id,
      type: "CAMPAIGN_SENT",
      channel: conversation.channel || "WHATSAPP",
      actor: "campaign",
      summary: `Campaign: ${args.campaign.name} · ${args.template.name}`,
      detail: body.slice(0, 500),
      payload: {
        campaign_id: args.campaign.id,
        campaign_name: args.campaign.name,
        template_id: args.template.id,
        template_name: args.template.name,
        message_id: message?.id || null,
        wamid: args.wamid,
      },
    });
  }
}
