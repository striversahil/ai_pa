import Link from "next/link";
import { Plug } from "lucide-react";
import { getPublicSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui";
import { EmailSettings } from "@/components/email-settings";

export const dynamic = "force-dynamic";

export const metadata = { title: "Email sending — ap_flow" };

export default async function EmailIntegrationPage() {
  const settings = await getPublicSettings();
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Configuration · Integrations"
        title="Email sending"
        description="Sender identity, authentication domain, warmup ramp and per-minute limits for email campaigns."
        actions={
          <Link href="/settings/integrations" className="btn btn-ghost">
            <Plug size={14} /> All integrations
          </Link>
        }
      />
      <EmailSettings initial={settings.email} />
    </div>
  );
}
