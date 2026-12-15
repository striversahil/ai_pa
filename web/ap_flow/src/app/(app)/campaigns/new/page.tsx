import Link from "next/link";
import { LayoutTemplate, Plus } from "lucide-react";
import { listTemplates } from "@/lib/templates";
import { getSendingSettings } from "@/lib/settings";
import { CampaignWizard } from "@/components/campaign-wizard";
import { EmptyState } from "@/components/ui";

export default async function NewCampaignPage() {
  const [templates, settings] = await Promise.all([
    listTemplates("APPROVED"),
    getSendingSettings(),
  ]);
  if (templates.length === 0) {
    return (
      <div className="fade-up">
        <EmptyState
          icon={LayoutTemplate}
          title="An approved template comes first"
          description="Campaigns can only send content that Meta has reviewed. Create a template and submit it for approval, then come back here."
          action={
            <Link href="/templates/new" className="btn btn-primary">
              <Plus size={15} /> Create a template
            </Link>
          }
        />
      </div>
    );
  }
  return <CampaignWizard templates={templates} defaultRate={settings.maxRate} />;
}
