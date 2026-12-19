import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { ApiSettings } from "@/components/settings/api-settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "API & Webhooks — ap_flow" };

export default function ApiSettingsPage() {
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Configuration"
        title="API & Webhooks"
        description="Create workspace API keys for /api/v1, subscribe outbound webhook endpoints to events, and inspect delivery attempts."
      />
      <ApiSettings />
    </div>
  );
}
