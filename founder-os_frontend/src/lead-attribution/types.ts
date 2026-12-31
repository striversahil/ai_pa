// lead-attribution/types.ts — mirror of backend dm-leads/attribution-pure.ts.
export type AttributionKind = "whatsapp" | "meta" | "email" | "none";
export type AttributionMatchKind = Exclude<AttributionKind, "none">;

export interface LeadAttributionMatch {
  kind: AttributionMatchKind;
  channelLabel: string;
  campaignId: string;
  campaignName: string;
  adId: string;
  adName: string;
  templateName: string;
  subject: string;
  sentAt: string;
  matchedBy: string;
  details?: Record<string, string>;
}

export interface LeadAttribution {
  kind: AttributionKind;
  primary: LeadAttributionMatch | null;
  matches: LeadAttributionMatch[];
  resolvedAt: string;
}
