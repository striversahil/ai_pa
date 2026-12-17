import type {
  MarketplaceProvider,
  MarketplaceProviderInfo,
} from "./marketplace-types";

export const MARKETPLACE_PROVIDERS: MarketplaceProviderInfo[] = [
  {
    id: "indiamart",
    sourceId: "builtin:indiamart",
    channel: "INDIAMART",
    name: "IndiaMART",
    description: "Buyer enquiries, buy-leads, PNS calls and WhatsApp enquiries from your IndiaMART seller account.",
    modes: ["PUSH", "PULL"],
    push: { label: "IndiaMART CRM Push API" },
    pull: {
      fields: [
        {
          key: "crmKey",
          label: "Pull API key",
          secret: true,
          required: true,
          placeholder: "glusr_crm_key from Lead Manager → Pull API",
          help: "The key expires if unused for 7 days. Polling uses a 5-minute overlap and dedupes by UNIQUE_QUERY_ID.",
        },
      ],
      minMinutes: 5,
      defaultEveryMinutes: 10,
      maxWindowDays: 7,
      historyDays: 365,
    },
    notes: [
      "Copy the webhook URL into IndiaMART's CRM Push API settings; no request signing is needed because the URL carries a secret path.",
      "Pull fetches at most 7 days per call, keeps the last 365 days available and never polls more than once every 5 minutes.",
    ],
  },
  {
    id: "tradeindia",
    sourceId: "builtin:tradeindia",
    channel: "TRADEINDIA",
    name: "TradeIndia",
    description: "Buyer inquiries pulled from TradeIndia's My Inquiry API on a 5-minute schedule.",
    modes: ["PULL"],
    pull: {
      fields: [
        {
          key: "userId",
          label: "User ID",
          secret: false,
          required: true,
          placeholder: "From Inquiries & Contacts → My Inquiry API",
        },
        {
          key: "profileId",
          label: "Profile ID",
          secret: false,
          required: true,
          placeholder: "From My Inquiry API",
        },
        {
          key: "apiKey",
          label: "API key",
          secret: true,
          required: true,
          placeholder: "Key from My Inquiry API",
        },
      ],
      minMinutes: 5,
      defaultEveryMinutes: 5,
      maxWindowDays: 7,
      historyDays: 365,
    },
    notes: [
      "TradeIndia is pull-only; it does not send webhooks. All three seller-panel credentials are encrypted at rest.",
      "Each pull re-reads an overlapping window and dedupes by rfi_id so a slow sync never loses or duplicates an inquiry.",
    ],
  },
  {
    id: "alibaba",
    sourceId: "builtin:alibaba",
    channel: "ALIBABA",
    name: "Alibaba.com",
    description: "Alibaba.com (ICBU) buyer inquiries via webhook bridge, CSV or API import.",
    modes: ["PUSH", "IMPORT"],
    approvalGated: true,
    push: { label: "Alibaba inquiry bridge webhook" },
    notes: [
      "Direct Alibaba.com ICBU auto-sync requires an approved International Open Platform (ISV) app with seller OAuth.",
      "Until that approval lands, forward inquiry payloads to this webhook or import them through the leads API.",
    ],
  },
  {
    id: "justdial",
    sourceId: "builtin:justdial",
    channel: "JUSTDIAL",
    name: "JustDial",
    description: "JustDial lead notifications pushed straight into the global inbox.",
    modes: ["PUSH"],
    push: { label: "JustDial lead push webhook" },
    notes: [
      "Add the webhook URL in your JustDial lead notification settings. Common JustDial field names are mapped automatically.",
    ],
  },
  {
    id: "generic",
    sourceId: "builtin:other",
    channel: "OTHER",
    name: "Other marketplaces",
    description: "Webhook bridge for any other B2B marketplace or custom lead form.",
    modes: ["PUSH", "IMPORT"],
    push: { label: "Generic marketplace webhook" },
    notes: [
      "Send JSON with common field names (name, phone, email, company, title, description, externalId) to this webhook.",
      "Use POST /api/leads with sourceId=builtin:other for CSV or scripted imports.",
    ],
  },
];

export function isMarketplaceProvider(value: unknown): value is MarketplaceProvider {
  return typeof value === "string" && MARKETPLACE_PROVIDERS.some((item) => item.id === value);
}

export function marketplaceInfo(id: MarketplaceProvider): MarketplaceProviderInfo {
  const info = MARKETPLACE_PROVIDERS.find((item) => item.id === id);
  if (!info) throw new Error("Unknown marketplace provider.");
  return info;
}

export function marketplaceProviderBySource(sourceId: string): MarketplaceProviderInfo | null {
  return MARKETPLACE_PROVIDERS.find((item) => item.sourceId === sourceId) || null;
}
