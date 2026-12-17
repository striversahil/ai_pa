import type { Metadata } from "next";
import { headers } from "next/headers";
import { listPublicLeadSources } from "@/lib/lead-source-custom";
import { LeadSourcesManager } from "@/components/lead-sources/lead-sources-manager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lead Sources — ap_flow",
};

export default async function LeadSourcesPage({
  searchParams,
}: {
  searchParams: Promise<{ new?: string }>;
}) {
  const params = await searchParams;
  const headerList = await headers();
  const host = headerList.get("host");
  const origin = host ? (headerList.get("x-forwarded-proto") || "https") + "://" + host : undefined;
  const sources = await listPublicLeadSources(origin);
  return <LeadSourcesManager initialSources={sources} startNew={params.new === "1"} />;
}
