"use client";

// OrgBadge — a data-org marker on telecalling projection rows.
// The old label registry lived in the retired Zoho UI; without it the badge
// can only show a neutral suffix. Renders only when 2+ orgs are present in the
// loaded data — single-org views stay exactly as before.
export function OrgBadge({ orgId, orgs }: { orgId?: string | null; orgs: string[] }) {
  if (!orgId || orgs.length < 2) return null;
  return (
    <span title={`Organization (${orgId})`} className="inline-flex items-center shrink-0 rounded border font-bold bg-sky-500/10 text-sky-600 dark:text-sky-400 border-sky-500/30 px-1.5 py-0.5 text-[10px] uppercase">
      Org •••{orgId.slice(-4)}
    </span>
  );
}
