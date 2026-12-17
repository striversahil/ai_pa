import { getPublicSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui";
import { IntegrationsHub } from "@/components/settings/integrations-hub";

export const dynamic = "force-dynamic";

export const metadata = { title: "Integrations — ap_flow" };

export default async function IntegrationsPage() {
  const settings = await getPublicSettings();
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Configuration"
        title="Integrations"
        description="Connect the channels ap_flow captures leads from and sends through. Credentials are encrypted at rest."
      />
      <IntegrationsHub settings={settings} />
    </div>
  );
}
