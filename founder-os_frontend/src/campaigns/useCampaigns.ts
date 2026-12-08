// campaigns/useCampaigns.ts — live data for the Campaigns tab. Every dialer
// sync and campaign write broadcasts `device-calls`, so KPIs move as agents call.
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchCampaign, fetchCampaignOptions, fetchCampaigns } from "./api";

export function useCampaigns() {
  return useLiveQuery(fetchCampaigns, { events: ["device-calls"], pollMs: 60_000 });
}

export function useCampaignDetail(id: string) {
  return useLiveQuery(() => fetchCampaign(id), { events: ["device-calls"], deps: [id] });
}

export function useCampaignOptions() {
  // Roster + client types: fetched once per open form, never on live events.
  return useLiveQuery(fetchCampaignOptions, { events: () => false });
}
