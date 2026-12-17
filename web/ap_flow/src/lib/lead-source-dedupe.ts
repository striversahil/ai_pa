import { createHash } from "node:crypto";
import { parseCustomLead, stableStringify } from "./lead-source-utils";
import type { LeadSourceMapping } from "./lead-source-types";

/** Fingerprint used to absorb webhook retries inside the dedupe window. */
export function leadDedupeHash(sourceId: string, raw: Record<string, unknown>, mapping: LeadSourceMapping): string {
  const parsed = parseCustomLead(raw, mapping);
  const identity = (parsed.contact.email || parsed.contact.phone || parsed.contact.name || "").toLowerCase();
  return createHash("sha256").update(sourceId + "|" + identity + "|" + stableStringify(raw)).digest("hex");
}
