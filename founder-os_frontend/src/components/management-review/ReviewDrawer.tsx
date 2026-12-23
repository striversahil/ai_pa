"use client";

// Management Review — one enquiry in the shared right-hand Drawer (founder ask
// 2026-12-07: open it like the Customer Master drawer, not a centred modal).
// Client facts on top, then the item split (Pending from Sales / Procurement /
// Management / Decided — the queue view it was opened from first), then the
// rates panel scoped to that split. Saves still build from every item.
import { useEffect, useMemo, useState } from "react";
import type { Enquiry, EnquiryItem } from "@/types";
import { enquiryLabel } from "@/types";
import { Drawer } from "@/components/ui/Drawer";
import ManagementRatesPanel from "@/components/ManagementRatesPanel";
import EnquiryThreadsProvider from "@/components/enquiry-threads/EnquiryThreadsProvider";
import { defaultBucket, itemBuckets, type ItemBucket, type ItemThreadShape } from "@/enquiry/item-desk";
import { enquiryStage } from "@/enquiry/stage";
import { fetchCaptureByEnquiry } from "@/lead-engine/api";
import { CaptureLeadBlock } from "./CaptureDisclosure";
import ItemDeskTabs from "./ItemDeskTabs";
import ClientAttachments from "./ClientAttachments";

export interface ReviewDrawerProps {
  sel: Enquiry;
  info: Array<[string, string]>;
  preferred: ItemBucket | "all" | null;
  threads: readonly ItemThreadShape[];
  revisePending: unknown[];
  concludeBusy: boolean;
  reviseError: string | null;
  onConclude: () => void;
  /** `from` = the items the edit started from. */
  onSave: (items: EnquiryItem[], finalize: boolean, from: EnquiryItem[]) => Promise<void> | void;
  onClose: () => void;
}

const btn = "px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer border-0";

export default function ReviewDrawer(p: ReviewDrawerProps) {
  const { sel } = p;
  // Lead Stage keeps the item desk split (founder ask 2026-12-22): Quote Stage
  // shows Closed / decision made first with no bucket strip.
  const showTabs = enquiryStage(sel) === "lead";
  const items = sel.items ?? [];
  const buckets = useMemo(() => itemBuckets(sel, p.threads, "management"), [sel, p.threads]);
  const [pick, setPick] = useState<ItemBucket | "all" | null>(null);
  const active = showTabs ? (pick ?? (p.preferred === "all" ? "all" : defaultBucket(buckets, p.preferred))) : "all";
  const shown = showTabs && active !== "all" ? new Set(buckets[active]) : null;
  const revising = !!(sel as any).sentRevisionAt;
  // Lead Engine capture: the original unstructured text hides behind the
  // lead id instead of printing openly (2026-12-15).
  const [capture, setCapture] = useState<{ leadNo: string; rawText: string } | null>(null);
  useEffect(() => {
    let alive = true;
    setCapture(null);
    fetchCaptureByEnquiry(sel.id)
      .then((r) => { if (alive && r.lead) setCapture({ leadNo: r.lead.leadNo, rawText: r.lead.rawText }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [sel.id]);

  const headerRight = (
    <>
      {revising && (
        <button type="button" className={btn} disabled={p.concludeBusy || p.revisePending.length > 0} onClick={p.onConclude}
          title={p.revisePending.length > 0
            ? `${p.revisePending.length} line${p.revisePending.length === 1 ? "" : "s"} added under revision still need a decision`
            : "Close this revision — the enquiry goes back out as Sent"}>
          {p.concludeBusy ? "Concluding…" : "Conclude revision"}
        </button>
      )}
    </>
  );

  return (
    <Drawer
      width="max-w-5xl"
      onClose={p.onClose}
      title={sel.title || "Untitled enquiry"}
      subtitle={`${enquiryLabel(sel)}${sel.clientCompany ? ` · ${sel.clientCompany}` : ""}${sel.estNumber ? ` · ${sel.estNumber}` : ""}`}
      headerRight={headerRight}
    >
      <div className="mobile-readable space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full border ${
            sel.priority === "high" ? "bg-red-500/10 text-red-500 border-red-500/30"
              : sel.priority === "low" ? "bg-zinc-500/10 text-zinc-500 border-zinc-500/30"
                : "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
          }`}>{sel.priority}</span>
          {sel.status && (
            <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-[var(--bg-input)] text-[var(--text-secondary)] border border-[var(--border-card)]">{sel.status}</span>
          )}
          {revising && (
            <span className="px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide rounded-full bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">Under revision</span>
          )}
        </div>
        {p.reviseError && <p className="text-xs font-semibold text-red-500">{p.reviseError}</p>}

        {p.info.length > 0 && (
          <dl className="grid grid-cols-1 gap-x-4 gap-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/30 p-3 sm:grid-cols-2 lg:grid-cols-4">
            {p.info.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[9px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">{k}</dt>
                <dd className="text-xs font-semibold text-[var(--text-primary)] break-words">{v}</dd>
              </div>
            ))}
          </dl>
        )}

        {capture || sel.description ? (
          <CaptureLeadBlock leadNo={capture?.leadNo ?? ""} rawText={capture?.rawText ?? ""} fallback={sel.description} />
        ) : null}
        <ClientAttachments urls={sel.imageUrls} />
        {(sel.additionalRequirements ?? []).length > 0 && (
          <div className="space-y-1.5">
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">
              Additional Requirements ({(sel.additionalRequirements ?? []).length})
            </p>
            <ul className="space-y-1.5">
              {(sel.additionalRequirements ?? []).map((r, i) => {
                const text = typeof r === "string" ? r : String(r?.text ?? "");
                const img = typeof r === "string" ? undefined : (r as any)?.imageUrl;
                if (!text.trim() && !img) return null;
                return (
                  <li key={i} className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)] font-medium bg-[var(--bg-input)]/25 p-2.5 rounded-lg border border-[var(--border-card)]/50">
                    {img && (
                      <a href={img} target="_blank" rel="noreferrer" className="flex-shrink-0">
                        <img src={img} alt="Requirement attachment" className="w-14 h-14 rounded-lg object-cover border border-[var(--border-card)]" loading="lazy" decoding="async" />
                      </a>
                    )}
                    <span className="pt-1 whitespace-pre-wrap">{text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {showTabs && items.length > 0 && (
          <div className="sticky top-[64px] z-[5] -mx-4 bg-[var(--bg-card)] px-4 py-2 md:top-[57px] md:-mx-5 md:px-5">
            <ItemDeskTabs buckets={buckets} items={items} active={active}
              preferred={p.preferred === "all" ? null : p.preferred} onPick={setPick} />
          </div>
        )}
        {shown && shown.size === 0 && (
          <p className="rounded-xl border border-dashed border-[var(--border-card)] p-6 text-center text-xs font-semibold text-[var(--text-secondary)]">
            No items in this section.
          </p>
        )}
        <EnquiryThreadsProvider desk="management" enquiryId={sel.id}>
          <ManagementRatesPanel
            enquiry={sel}
            onSave={(next, finalize, from) => p.onSave(next, finalize, from ?? sel.items ?? [])}
            itemFilter={shown ? (i) => shown.has(i) : undefined}
            closedSummary={!showTabs || active === "all"}
            captureLeadNo={capture?.leadNo ?? ""}
          />
        </EnquiryThreadsProvider>
      </div>
    </Drawer>
  );
}
