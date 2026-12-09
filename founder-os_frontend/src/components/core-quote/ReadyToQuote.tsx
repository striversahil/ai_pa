"use client";

// ReadyToQuote — Quick Capture → Ready to quote (2026-12-09).
//
// Enquiries whose every line carries a management price (or is rate-available
// / not-available) and that hold no live quotation yet. Picking one previews
// the prefilled lines (management final price, the agent's own price for a
// rate-available item) — the agent may adjust them before creating the
// quotation, which then opens in the Quotation drawer.
import React, { useCallback, useState } from "react";
import { FilePlus2 } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { Badge, Button, Drawer, EmptyState, ErrorState, SkeletonCard } from "@/components/ui";
import { createQuote, fetchPrefill, fetchReady, QUOTE_EVENTS } from "@/core-quote/api";
import { computeTotals, money } from "@/core-quote/document";
import type { CoreQuoteItem, ReadyEnquiry } from "@/core-quote/types";
import QuoteItemEditor from "./QuoteItemEditor";
import QuotationDrawer from "./QuotationDrawer";

function Preview({ enquiry, onClose, onCreated }: { enquiry: ReadyEnquiry; onClose: () => void; onCreated: (id: string) => void }) {
  const pre = useLiveQuery(useCallback(() => fetchPrefill(enquiry.id), [enquiry.id]), { deps: [enquiry.id] });
  const [items, setItems] = useState<CoreQuoteItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const lines = items ?? pre.data?.items ?? [];
  const tpl = pre.data?.template;
  const totals = computeTotals(lines);

  const create = async () => {
    setBusy(true); setErr("");
    try {
      const r = await createQuote(enquiry.id, items ?? undefined);
      onCreated(r.quote.id);
    } catch (x: any) {
      const existing = x?.body?.quoteId;
      if (existing) onCreated(existing);
      else setErr(x?.message || "Could not create the quotation");
    } finally { setBusy(false); }
  };

  return (
    <Drawer title={enquiry.clientCompany || "Enquiry"} subtitle={`Enquiry ${enquiry.enquiryNumber} · new quotation`} onClose={onClose} width="max-w-4xl">
      <div className="space-y-4 p-5">
        {pre.loading && !pre.data ? <SkeletonCard /> : pre.error && !pre.data ? <ErrorState message="Could not load the prefill." onRetry={pre.refresh} /> : null}
        {pre.data?.live ? (
          <p className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-3 text-xs">
            Quotation {pre.data.live.quoteNo} already exists for this enquiry ({pre.data.live.status}).
            <Button size="sm" variant="secondary" className="ml-2" onClick={() => onCreated(pre.data!.live!.id)}>Open it</Button>
          </p>
        ) : null}
        {tpl ? (
          <>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Prices are prefilled from Management. A rate-available line has no management price — enter your own rate. Remove any line the client did not ask for.
            </p>
            <QuoteItemEditor items={lines} onChange={setItems} labels={tpl.columnLabels} gstMode={tpl.gstMode} defaultGst={tpl.defaultGstPct} />
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-card)] p-3 text-xs">
              <span>Sub total <b className="tabular-nums">₹{money(totals.subTotal)}</b></span>
              <span>GST <b className="tabular-nums">₹{money(totals.gstTotal)}</b></span>
              <span>Total <b className="tabular-nums">₹{money(totals.total)}</b></span>
              {err ? <span className="text-[var(--color-danger)]">{err}</span> : null}
              <Button variant="primary" size="sm" icon={<FilePlus2 size={13} />} className="ml-auto" onClick={create} disabled={busy || lines.length === 0 || !!pre.data?.live}>
                {busy ? "Creating…" : "Create quotation"}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Drawer>
  );
}

export default function ReadyToQuote() {
  const ready = useLiveQuery(useCallback(() => fetchReady(), []), { events: QUOTE_EVENTS });
  const [pick, setPick] = useState<ReadyEnquiry | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = ready.data?.enquiries ?? [];

  if (ready.loading && !ready.data) return <SkeletonCard />;
  if (ready.error && !ready.data) return <ErrorState message="Could not load enquiries ready to quote." onRetry={ready.refresh} />;

  return (
    <div className="space-y-3">
      {rows.length === 0 ? (
        <EmptyState title="Nothing ready to quote" description="An enquiry appears here once Management has priced every line (or marked it rate-available / not available)." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)]">
          {rows.map((e) => (
            <button
              key={e.id}
              type="button"
              onClick={() => setPick(e)}
              className="flex w-full flex-wrap items-center gap-3 border-b border-[var(--border-card)] px-4 py-3 text-left last:border-b-0 hover:bg-[var(--bg-input)]"
            >
              <span className="font-mono text-[11px] text-[var(--text-tertiary)]">{e.enquiryNumber}</span>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-[var(--text-primary)]">{e.clientCompany || "Client"}</span>
              <span className="text-[11px] text-[var(--text-secondary)]">{e.contactName}{e.location ? ` · ${e.location}` : ""}</span>
              <Badge tone="success">{e.priced} priced</Badge>
              {e.quotable > e.priced ? <Badge tone="info">{e.quotable - e.priced} rate available</Badge> : null}
              {e.items > e.quotable ? <Badge tone="neutral">{e.items - e.quotable} not available</Badge> : null}
            </button>
          ))}
        </div>
      )}
      {pick ? <Preview enquiry={pick} onClose={() => setPick(null)} onCreated={(id) => { setPick(null); setOpenId(id); }} /> : null}
      {openId ? <QuotationDrawer id={openId} onClose={() => setOpenId(null)} /> : null}
    </div>
  );
}
