import { getPublicSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui";
import { GeneralSettings } from "@/components/settings/general-settings";
import { IntegrationsHub } from "@/components/settings/integrations-hub";

export const dynamic = "force-dynamic";

export const metadata = { title: "Settings — ap_flow" };

export default async function SettingsPage() {
  const settings = await getPublicSettings();
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Workspace defaults, plus the status of every channel connection. Open an integration to edit its credentials."
      />
      <div className="space-y-5">
        <IntegrationsHub settings={settings} />
        <GeneralSettings initial={settings} />
      </div>
    </div>
  );
}
