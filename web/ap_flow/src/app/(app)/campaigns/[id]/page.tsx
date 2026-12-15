import { notFound } from "next/navigation";
import { campaignStats, listRecipients } from "@/lib/campaigns";
import { one, q } from "@/lib/db";
import type { CampaignRecord, TemplateRecord } from "@/lib/types";
import { CampaignLive } from "@/components/campaign-live";

export default async function CampaignDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await q<CampaignRecord & { template_name: string; category: string }>(
    "SELECT c.*, t.name AS template_name, t.category FROM campaigns c JOIN templates t ON t.id = c.template_id WHERE c.id = $1",
    [id]
  );
  const campaign = result.rows[0];
  if (!campaign) notFound();
  const template = await one<TemplateRecord>("SELECT * FROM templates WHERE id = $1", [campaign.template_id]);
  if (!template) notFound();
  const [stats, recipients] = await Promise.all([
    campaignStats(id),
    listRecipients(id, 1, "ALL", 25),
  ]);
  return (
    <CampaignLive
      initialCampaign={campaign}
      initialStats={stats}
      initialRecipients={recipients.rows}
      initialTotal={recipients.total}
      template={template}
    />
  );
}
