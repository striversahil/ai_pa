import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { ApiDocs } from "@/components/api-docs";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "API Documentation — ap_flow" };

export default function ApiDocsPage() {
  return (
    <div className="fade-up">
      <PageHeader
        eyebrow="Developers"
        title="API Documentation"
        description="The complete ap_flow API: WhatsApp Cloud API messaging and marketing, inbox, leads, lead sources, marketplaces, Meta Ads, email and webhooks."
      />
      <ApiDocs />
    </div>
  );
}
