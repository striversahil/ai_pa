"use client";

// AttributionChip — compact campaign label + details modal for a digital lead.
// Shared by Digital Marketing Dashboard and Sales Quick Capture. Pure UI:
// callers supply load/refresh requests (domain api), so no fetch lives here.
import { useEffect, useRef, useState } from "react";
import Modal from "@/components/Modal";
import { fmtIstDateTime } from "@/lib/format";
import type { LeadAttribution, LeadAttributionMatch } from "@/lead-attribution/types";

export interface AttributionChipProps {
  attribution?: LeadAttribution | null;
  leadId?: string;
  leadLabel?: string;
  /** Auto-resolve a missing snapshot (GET; cached or resolved server-side). */
  onLoad?: () => Promise<{ attribution: LeadAttribution | null }>;
  /** Force-refresh the snapshot from the modal button (POST). */
  onRefresh?: () => Promise<{ attribution: LeadAttribution | null }>;
  interactive?: boolean;
  className?: string;
}

function chipText(attribution: LeadAttribution | null | undefined, loading: boolean): string {
  const primary = attribution?.primary;
  if (primary) {
    const campaign = primary.campaignName || primary.adName || primary.subject || "Campaign";
    return `${primary.channelLabel} · ${campaign}`;
  }
  if (loading) return "Loading campaign…";
  return "No campaign match";
}

function matchRows(match: LeadAttributionMatch): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ["Channel", match.channelLabel],
    ["Campaign", match.campaignName || match.subject || "—"],
  ];
  if (match.adName) rows.push(["Ad", match.adName]);
  if (match.templateName) rows.push(["Template", match.templateName]);
  if (match.subject) rows.push(["Subject", match.subject]);
  if (match.sentAt) rows.push(["Sent", fmtIstDateTime(match.sentAt) || match.sentAt]);
  if (match.matchedBy) rows.push(["Matched by", match.matchedBy.replace(/_/g, " ")]);
  return rows;
}

function MatchCard({ match }: { match: LeadAttributionMatch }) {
  return (
    <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2">
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {matchRows(match).map(([label, value]) => (
          <div key={label} className="min-w-0">
            <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</dt>
            <dd className="break-words text-[var(--text-primary)]">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export default function AttributionChip({
  attribution,
  leadId,
  leadLabel,
  onLoad,
  onRefresh,
  interactive = true,
  className = "",
}: AttributionChipProps) {
  const [current, setCurrent] = useState<LeadAttribution | null>(attribution ?? null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const onLoadRef = useRef(onLoad);
  onLoadRef.current = onLoad;

  // Auto-resolve missing snapshots so the campaign name appears without a click.
  useEffect(() => {
    setCurrent(attribution ?? null);
    if (attribution?.resolvedAt || !onLoadRef.current) return;
    let cancelled = false;
    setLoading(true);
    setErr("");
    onLoadRef.current()
      .then((res) => { if (!cancelled) setCurrent(res.attribution ?? null); })
      .catch(() => { /* keep the chip quiet; Refresh stays available in the modal */ })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [attribution, leadId]);

  const text = chipText(current, loading);
  const baseClass = `inline-flex items-center gap-1 rounded-full border border-[var(--border-card)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)] ${className}`;

  if (!interactive) {
    return <span className={baseClass} title={text}>{text}</span>;
  }

  const refresh = async () => {
    if (!onRefresh || loading) return;
    setLoading(true);
    setErr("");
    try {
      const res = await onRefresh();
      setCurrent(res.attribution ?? null);
    } catch (e: any) {
      setErr(e?.message || "Could not refresh attribution");
    } finally {
      setLoading(false);
    }
  };

  const primary = current?.primary ?? null;
  const earlier = (current?.matches ?? []).filter((m) => m !== primary);

  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        title="Show which campaign this lead arrived from"
        className={`${baseClass} cursor-pointer hover:border-[var(--color-brand-indigo)]/40 hover:text-[var(--text-primary)]`}
      >
        {text}
      </button>
      {open ? (
        <Modal
          title="Campaign attribution"
          subtitle={leadLabel ? `${leadLabel} · source campaign` : "Source campaign"}
          onClose={() => setOpen(false)}
          headerRight={onRefresh ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void refresh()}
              className="rounded-lg border border-[var(--border-card)] px-2.5 py-1 text-[10px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50 cursor-pointer"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          ) : undefined}
        >
          {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
          {primary ? (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">Primary campaign</p>
              <MatchCard match={primary} />
            </div>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">
              No campaign match found for this lead — it may have arrived directly or from an untracked campaign.
            </p>
          )}
          {earlier.length ? (
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">
                Earlier campaign matches ({earlier.length})
              </p>
              {earlier.map((m, i) => <MatchCard key={`${m.kind}-${m.campaignId}-${m.sentAt}-${i}`} match={m} />)}
            </div>
          ) : null}
          {current?.resolvedAt ? (
            <p className="text-[10px] text-[var(--text-tertiary)]">Resolved {fmtIstDateTime(current.resolvedAt) || current.resolvedAt}</p>
          ) : null}
        </Modal>
      ) : null}
    </>
  );
}
