"use client";

// RegionMapPanel.tsx — the tracker-wide region map: the Sales Customer Master
// is the authority (its district/state → R1–R4), every debtors client is
// matched to it and the confident hits are mirrored onto every invoice line.
// Suggested / ambiguous / unmatched rows stay editable by any tracker viewer.

import React, { useMemo, useState } from "react";
import { MapPin, RefreshCw, Search, Sparkles } from "lucide-react";
import { Badge, Button, Card, ChangesBanner, ConfirmDialog, Pager } from "@/components/ui";
import { usePagedQuery } from "@/hooks/usePagedQuery";
import { saveCustomerContact, remapDebtorRegions } from "@/debtors-tracker/api";
import type { RegionMapCounts, RegionMapPage, RegionReviewRow, RemapReport } from "@/debtors-tracker/api";
import { salesRegionName, type DebtorRegionOption } from "@/debtors-tracker/regions";

const STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: "needs_review", label: "Needs review" },
  { key: "international", label: "International" },
  { key: "mapped", label: "Mapped" },
  { key: "all", label: "All clients" },
];

const CONFIDENT = new Set(["exact", "stripped", "compact", "phone", "email", "fuzzy"]);

function kindTone(kind: string): "success" | "warning" | "danger" | "info" | "neutral" {
  if (CONFIDENT.has(kind)) return "success";
  if (kind === "suggested" || kind === "ambiguous") return "warning";
  if (kind === "unmatched") return "danger";
  if (kind === "international") return "info";
  return "neutral";
}

function kindLabel(kind: string): string {
  if (!kind) return "Not matched";
  if (kind === "phone") return "Phone";
  if (kind === "email") return "Email";
  if (kind === "exact") return "Exact name";
  if (kind === "stripped") return "Name (suffix-free)";
  if (kind === "compact") return "Name (spacing)";
  if (kind === "fuzzy") return "Fuzzy name";
  if (kind === "suggested") return "Suggested";
  if (kind === "ambiguous") return "Ambiguous";
  if (kind === "international") return "International";
  return kind;
}

function regionLabel(region: string, regions?: readonly DebtorRegionOption[]): string {
  const r = String(region || "").trim().toUpperCase();
  return r ? `${r} · ${salesRegionName(r, regions)}` : "Unmapped";
}

export default function RegionMapPanel({ regions, onChanged }: { regions?: DebtorRegionOption[]; onChanged?: () => void }) {
  const [status, setStatus] = useState("needs_review");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<RemapReport | null>(null);
  const [confirmApply, setConfirmApply] = useState(false);
  const [includeManual, setIncludeManual] = useState(false);

  const query = usePagedQuery<RegionReviewRow, RegionMapPage>("/debtors-tracker/customers/regions", {
    events: ["debtors", "data-changed"],
    filters: { status },
    limit: 50,
  });

  const counts: RegionMapCounts | null = query.data?.counts ?? null;
  const reviewTotal = counts ? counts.suggested + counts.ambiguous + counts.unmatched : 0;
  const changes = useMemo(
    () => (report?.changes ?? []).filter((c) => c.before !== c.after).slice(0, 5),
    [report],
  );

  async function preview() {
    setBusy(true); setError("");
    try { setReport(await remapDebtorRegions({ dryRun: true, includeManual })); }
    catch (e) { setError(e instanceof Error ? e.message : "Preview failed"); }
    finally { setBusy(false); }
  }

  async function apply() {
    setBusy(true); setError("");
    try {
      setReport(await remapDebtorRegions({ dryRun: false, includeManual }));
      setConfirmApply(false);
      query.refresh();
      onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Remap failed"); }
    finally { setBusy(false); }
  }

  async function applyRegion(row: RegionReviewRow, region: string) {
    setBusy(true); setError("");
    try {
      await saveCustomerContact(row.customerKey, { region });
      query.refresh();
      onChanged?.();
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save the region"); }
    finally { setBusy(false); }
  }

  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-card)] px-4 py-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
            <MapPin size={15} className="text-[var(--color-brand-indigo)]" /> Region map
          </h3>
          <p className="mt-0.5 max-w-2xl text-[11px] text-[var(--text-tertiary)]">
            The Sales Customer Master is the authority — each client&apos;s district/state resolves to R1–R4 through the Sales region catalog and is mirrored onto every invoice line. Suggested rows are never applied automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <input type="checkbox" checked={includeManual} onChange={(e) => setIncludeManual(e.target.checked)} className="h-3.5 w-3.5" />
            Include manual
          </label>
          <Button size="sm" variant="secondary" icon={<RefreshCw size={12} />} onClick={preview} disabled={busy}>
            {report?.dryRun === false ? "Preview again" : "Preview remap"}
          </Button>
          {report && report.regionChanged > 0 && (
            <Button size="sm" variant="primary" icon={<Sparkles size={12} />} onClick={() => setConfirmApply(true)} disabled={busy}>
              Apply {report.regionChanged} change{report.regionChanged === 1 ? "" : "s"}
            </Button>
          )}
        </div>
      </div>

      {counts && (
        <div className="grid grid-cols-2 gap-px bg-[var(--border-card)] sm:grid-cols-4 lg:grid-cols-7">
          <Stat label="Clients" value={counts.total} />
          <Stat label="Mapped" value={counts.mapped} tone="text-[var(--color-success)]" />
          <Stat label="Suggested" value={counts.suggested} tone="text-[var(--color-warning)]" />
          <Stat label="Ambiguous" value={counts.ambiguous} tone="text-[var(--color-warning)]" />
          <Stat label="Unmatched" value={counts.unmatched} tone="text-[var(--color-danger)]" />
          <Stat label="International" value={counts.international} />
          <Stat label="Manual" value={counts.manual} />
        </div>
      )}

      {report && (
        <div className="border-b border-[var(--border-card)] bg-[var(--bg-input)] px-4 py-2.5 text-[11px] text-[var(--text-secondary)]">
          <p>
            <b className="text-[var(--text-primary)]">{report.dryRun ? "Dry run" : "Applied"}</b>
            {` — ${report.scanned} of ${report.total} clients scanned, ${report.confident} confident `}
            {report.dryRun ? "hits, " : "hits rewritten, "}
            {`${report.regionChanged} region change${report.regionChanged === 1 ? "" : "s"}, ${report.suggested} suggested, ${report.ambiguous} ambiguous, ${report.unmatched} unmatched.`}
            {report.skippedManual > 0 ? ` ${report.skippedManual} manual region${report.skippedManual === 1 ? "" : "s"} kept.` : ""}
          </p>
          {changes.length > 0 && (
            <ul className="mt-1 space-y-0.5 font-mono text-[10px] text-[var(--text-tertiary)]">
              {changes.map((c) => (
                <li key={c.customerKey} className="truncate">
                  {c.customerName}: {c.before || "—"} → {c.after || "—"} · {kindLabel(c.kind)} {c.masterName ? `· ${c.masterName}` : ""}
                </li>
              ))}
              {report.regionChanged > changes.length && <li>+{report.regionChanged - changes.length} more</li>}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1">
          {STATUS_TABS.map((t) => (
            <button key={t.key} onClick={() => setStatus(t.key)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${status === t.key
                ? "bg-[var(--color-brand-indigo)] text-white"
                : "text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]"}`}>
              {t.label}
              {t.key === "needs_review" && reviewTotal > 0 ? ` · ${reviewTotal}` : ""}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-[var(--border-card)] px-2">
          <Search size={12} className="text-[var(--text-tertiary)]" />
          <input value={query.q} onChange={(e) => query.setQ(e.target.value)} placeholder="Search clients…"
            className="h-7 w-40 bg-transparent text-[11px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-tertiary)]" />
        </div>
      </div>

      <ChangesBanner count={query.changes} onRefresh={query.refresh} />
      {error && <p className="px-4 pb-2 text-[11px] font-medium text-[var(--color-danger)]">{error}</p>}

      {query.loading && !query.hasData ? (
        <p className="px-4 py-6 text-center text-[11px] text-[var(--text-tertiary)]">Loading the region map…</p>
      ) : !query.rows.length ? (
        <p className="px-4 py-6 text-center text-[11px] text-[var(--text-tertiary)]">
          {status === "needs_review" ? "Nothing left to review — every client has a confident region." : "No clients in this bucket."}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-[11px]">
            <thead className="bg-[var(--bg-input)] text-left text-[9px] uppercase tracking-wide text-[var(--text-tertiary)]">
              <tr>
                <th className="px-3 py-2">Client</th>
                <th className="px-3 py-2">Region</th>
                <th className="px-3 py-2">Master match</th>
                <th className="px-3 py-2">Evidence</th>
                <th className="px-3 py-2 text-right">Set region</th>
              </tr>
            </thead>
            <tbody>
              {query.rows.map((row) => {
                const options = [
                  ...(CONFIDENT.has(row.regionMatchKind) && row.region ? [{ region: row.region, label: kindLabel(row.regionMatchKind), score: row.regionScore, master: row.masterName }] : []),
                  ...row.candidates
                    .filter((c) => c.region)
                    .slice(0, 3)
                    .map((c) => ({ region: c.region, label: c.name, score: c.score, master: c.name })),
                ].filter((o, i, all) => all.findIndex((x) => x.region === o.region) === i);
                return (
                  <tr key={row.customerKey} className="border-t border-[var(--border-card)] align-top">
                    <td className="px-3 py-2">
                      <p className="font-semibold text-[var(--text-primary)]">{row.customerName}</p>
                      <p className="font-mono text-[9px] text-[var(--text-tertiary)]">
                        {[row.phone, row.email].filter(Boolean).join(" · ") || "no phone / email"}
                      </p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <span className={row.region ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"}>{regionLabel(row.region, regions)}</span>
                      <p className="text-[9px] text-[var(--text-tertiary)]">
                        {row.regionSource === "manual" ? "manual" : row.regionSource === "master" ? "from master" : row.regionSource === "sheet" ? "sheet" : "—"}
                      </p>
                    </td>
                    <td className="px-3 py-2">
                      <p className="max-w-[22rem] truncate text-[var(--text-secondary)]" title={row.masterName}>{row.masterName || "—"}</p>
                      {row.masterCustomerId && <p className="font-mono text-[9px] text-[var(--text-tertiary)]">Zoho {row.masterCustomerId}</p>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      <Badge tone={kindTone(row.regionMatchKind)}>{kindLabel(row.regionMatchKind)}</Badge>
                      {row.regionScore > 0 && <span className="ml-1.5 text-[9px] text-[var(--text-tertiary)]">{row.regionScore.toFixed(2)}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap justify-end gap-1">
                        {options.length ? options.map((o) => (
                          <button key={o.region} disabled={busy} onClick={() => applyRegion(row, o.region)}
                            title={`${o.master || o.label} · ${o.score.toFixed(2)}`}
                            className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold transition hover:opacity-80 ${o.region === row.region
                              ? "border-[var(--color-success)] text-[var(--color-success)]"
                              : "border-[var(--border-card)] text-[var(--text-secondary)]"}`}>
                            {o.region}
                          </button>
                        )) : <span className="text-[9px] text-[var(--text-tertiary)]">no master hit</span>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {!!query.total && (
        <Pager page={query.page} limit={query.limit} total={query.total} totalPages={query.totalPages}
          onPage={query.setPage} noun="clients" />
      )}

      <ConfirmDialog
        open={confirmApply}
        title="Apply the region map?"
        message={
          <span>
            Rewrites <b>{report?.regionChanged ?? 0}</b> clients’ region from the Sales Customer Master
            {includeManual ? ", including rows you set manually" : " (manual rows stay untouched)"}
            , and mirrors each one onto its invoice lines.
          </span>
        }
        confirmLabel="Apply"
        busy={busy}
        onConfirm={apply}
        onCancel={() => setConfirmApply(false)}
      />
    </Card>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="bg-[var(--bg-card)] px-3 py-2">
      <p className="text-[9px] uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
      <p className={`text-sm font-semibold ${tone ?? "text-[var(--text-primary)]"}`}>{value}</p>
    </div>
  );
}
