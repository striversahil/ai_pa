// dm-leads/sources.ts — digital-marketing capture source lists.
//
// Mirror: founder-os_frontend/src/digital-marketing/sources.ts
// Change both together, never drift (guard `dm-leads`).
// Pure module: no I/O, no imports.
export const MARKETING_SOURCES = ["Email", "WhatsApp", "Meta"] as const;

export const B2B_SOURCES = [
  "IndiaMART",
  "TradeIndia",
  "JustDial",
  "Alibaba",
  "ExportersIndia",
  "Other B2B",
] as const;

export const DM_CAPTURE_SOURCES = [...MARKETING_SOURCES, ...B2B_SOURCES] as const;

export type DmCaptureSource = (typeof DM_CAPTURE_SOURCES)[number];

export function isDmCaptureSource(value: unknown): value is DmCaptureSource {
  return (DM_CAPTURE_SOURCES as readonly string[]).includes(String(value ?? "").trim());
}

/** Map a capture source (ap_flow source name or DM capture selection) to a
 *  stored Enquiry source so the Enquiry label stays valid. Unknown digital
 *  sources fall to Incoming; already-valid sales sources pass through. */
export function enquirySourceForCapture(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (["TL", "Incoming", "B2B", "Field Staff", "Email", "WhatsApp", "Meta"].includes(s)) return s;
  const low = s.toLowerCase();
  if (low === "whatsapp") return "WhatsApp";
  if (["meta", "meta ads", "meta_ads", "facebook", "instagram", "fb", "ig"].includes(low)) return "Meta";
  if (["email", "gmail", "mail"].includes(low)) return "Email";
  if (low === "b2b" || (B2B_SOURCES as readonly string[]).some((b) => b.toLowerCase() === low)) return "B2B";
  return s ? "Incoming" : "TL";
}
