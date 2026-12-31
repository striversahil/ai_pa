// ap-flow/merge-pure.ts — merge new Global Inbox messages into an unattended
// digital Quick Capture lead (sync-only). Core_lead.rawText is capped at 2000
// chars; when the merged transcript grows past that, keep the original lead
// head and the latest message tail so the new words are never silently cut.

export const CAPTURE_RAW_MAX = 2000;
const MERGE_MARKER = '\n…\n';
const HEAD_RATIO = 0.6;

function normaliseText(value: unknown): string {
  return String(value ?? '').replace(/\r\n/g, '\n').trim();
}

export function mergeCaptureRawText(
  existingRaw: unknown,
  incomingBody: unknown,
  max = CAPTURE_RAW_MAX,
): string {
  const existing = normaliseText(existingRaw);
  const incoming = normaliseText(incomingBody);
  if (!incoming) return existing.slice(0, max);
  if (!existing) return incoming.slice(0, max);
  if (existing === incoming || existing.endsWith(`\n\n${incoming}`)) return existing.slice(0, max);
  const combined = `${existing}\n\n${incoming}`;
  if (combined.length <= max) return combined;
  const headBudget = Math.max(0, Math.floor(max * HEAD_RATIO));
  const head = existing.slice(0, headBudget).trimEnd();
  const tailBudget = Math.max(0, max - head.length - MERGE_MARKER.length);
  const tail = combined.slice(-tailBudget);
  const out = `${head}${MERGE_MARKER}${tail}`;
  return out.length <= max ? out : out.slice(-max);
}

/** Fill only blank contact/company fields on the existing capture lead. */
export function blankCaptureContactPatch(
  existing: Record<string, any>,
  incoming: Record<string, any>,
): { clientCompany?: string; contactName?: string; contactPhone?: string; contactEmail?: string } {
  const patch: { clientCompany?: string; contactName?: string; contactPhone?: string; contactEmail?: string } = {};
  for (const field of ['clientCompany', 'contactName', 'contactPhone', 'contactEmail'] as const) {
    const current = String(existing?.[field] ?? '').trim();
    const next = String(incoming?.[field] ?? '').trim();
    if (!current && next) patch[field] = next;
  }
  return patch;
}
