import type { Metadata } from "next";
import { AdsWorkspace } from "@/components/ads/ads-workspace";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Meta Ads — ap_flow",
};

export default function AdsPage() {
  return <AdsWorkspace />;
}
