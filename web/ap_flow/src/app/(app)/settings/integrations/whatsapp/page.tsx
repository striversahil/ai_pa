import { getPublicSettings } from "@/lib/settings";
import { WhatsAppSettings } from "@/components/settings/whatsapp-settings";

export const dynamic = "force-dynamic";

export const metadata = { title: "WhatsApp Cloud API — ap_flow" };

export default async function WhatsAppIntegrationPage() {
  const settings = await getPublicSettings();
  return <WhatsAppSettings initial={settings} />;
}
