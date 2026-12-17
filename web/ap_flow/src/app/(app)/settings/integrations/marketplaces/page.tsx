import type { Metadata } from "next";
import { headers } from "next/headers";
import { q } from "@/lib/db";
import { listMarketplaceConnectors } from "@/lib/marketplaces";
import { ConnectorsManager } from "@/components/connectors/connectors-manager";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Marketplaces — ap_flow",
};

export default async function MarketplaceIntegrationPage() {
  const headerList = await headers();
  const host = headerList.get("host");
  const origin = host
    ? (headerList.get("x-forwarded-proto") || "https") + "://" + host
    : undefined;
  const [connectors, counts] = await Promise.all([
    listMarketplaceConnectors(origin),
    q<{ source_id: string; count: number }>(
      "SELECT source_id, COUNT(*) AS count FROM leads WHERE source_id IS NOT NULL GROUP BY source_id"
    ),
  ]);
  const leadCounts: Record<string, number> = {};
  for (const row of counts.rows) {
    leadCounts[row.source_id] = Number(row.count || 0);
  }
  return <ConnectorsManager initial={connectors} leadCounts={leadCounts} />;
}
