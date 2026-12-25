// digital-marketing/api.ts — DM lead capture HTTP surface.
import type { DmCaptureSource } from "./sources";

export interface DigitalLeadCaptureInput {
  sourceName: DmCaptureSource | string;
  rawText: string;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  clientCompany?: string;
}

export async function createDigitalLeadCapture(
  input: DigitalLeadCaptureInput,
): Promise<{ ok: boolean; id: string }> {
  const res = await fetch("/api/digital-marketing/lead-capture", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw Object.assign(new Error(String((body as any)?.error ?? `request failed (${res.status})`)), { status: res.status, body });
  }
  return body as { ok: boolean; id: string };
}
