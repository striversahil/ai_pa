import Link from "next/link";
import { Plug } from "lucide-react";
import { getPublicSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui";
import { MetaAdsSettings } from "@/components/meta-ads-settings";

export const dynamic = "force-dynamic";

export const metadata = { title: "Meta Ads connection — ap_flow" };

export default async function MetaAdsIntegrationPage() {
  const settings = await getPublicSettings();
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Configuration · Integrations"
        title="Meta Ads"
        description="Ad account, Facebook Page, pixel and an optional dedicated access token for campaign creation and lead sync."
        actions={
          <Link href="/settings/integrations" className="btn btn-ghost">
            <Plug size={14} /> All integrations
          </Link>
        }
      />
      <MetaAdsSettings initial={settings.metaAds} />
    </div>
  );
}
