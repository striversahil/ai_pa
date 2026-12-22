"use client";

// CreateQuoteDrawer — the Ready-to-quote preview, now opened from inside a
// maximized enquiry instead of a separate pane (Lead Engine 2026-12-15).
// Same flow: prefilled lines (management price, agent's own price for a
// rate-available line) → adjust → create → the new quotation opens.
import React, { useCallback, useState } from "react";
import { FilePlus2 } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { Button, Drawer } from "@/components/ui";
import { SkeletonCard } from "@/components/ui";
import { ErrorState } from "@/components/ui";
import { createQuote, fetchPrefill, QUOTE_EVENTS } from "@/core-quote/api";
import { computeTotals, money } from "@/core-quote/document";
import type { CoreQuoteItem, ReadyEnquiry } from "@/core-quote/types";
import QuoteItemEditor from "./QuoteItemEditor";
import QuotationDrawer from "./QuotationDrawer";

export default function CreateQuoteDrawer({ enquiry, onClose, onCreated }: {
  enquiry: Pick<ReadyEnquiry, "id" | "clientCompany" | "enquiryNumber">;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const pre = useLiveQuery(useCallback(() => fetchPrefill(enquiry.id), [enquiry.id]), { events: QUOTE_EVENTS, deps: [enquiry.id] });
  const [items, setItems] = useState<CoreQuoteItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const lines = items ?? pre.data?.items ?? [];
  useUnsavedWork(`quote-create:${enquiry.id}`, items !== null && !busy);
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
    <>
      <Drawer title={enquiry.clientCompany || "Enquiry"} subtitle={`Enquiry ${enquiry.enquiryNumber} · new quotation`} onClose={onClose} width="max-w-4xl">
        <div className="space-y-4 p-0 md:p-5">
          {pre.loading && !pre.data ? <SkeletonCard /> : pre.error && !pre.data ? <ErrorState message="Could not load the prefill." onRetry={pre.refresh} /> : null}
          {pre.data?.live ? (
            <p className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-3 text-xs">
              Quotation {pre.data.live.quoteNo} already exists for this enquiry ({pre.data.live.status}).
              <Button size="sm" variant="secondary" className="ml-2" onClick={() => setOpenId(pre.data!.live!.id)}>Open it</Button>
            </p>
          ) : null}
          {tpl ? (
            <>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Prices and Management discounts are prefilled. A rate-available line has no management price — enter your own rate. Remove any line the client did not ask for.
              </p>
              {lines.length === 0 && (
                <p className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-3 text-xs">
                  Every line on this enquiry is marked not available. Use <b>Add item</b> to enter the line(s) you are quoting.
                </p>
              )}
              <QuoteItemEditor items={lines} onChange={setItems} labels={tpl.columnLabels} gstMode={tpl.gstMode} defaultGst={tpl.defaultGstPct} showSummary={false} />
              <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs md:-mx-5 md:-mb-5 md:gap-3 md:px-5">
                <span>Sub total <b className="tabular-nums">₹{money(totals.subTotal)}</b></span>
                <span>GST <b className="tabular-nums">₹{money(totals.gstTotal)}</b></span>
                <span>Total <b className="tabular-nums">₹{money(totals.total)}</b></span>
                {err ? <span className="text-[var(--color-danger)]">{err}</span> : null}
                <Button variant="primary" size="sm" icon={<FilePlus2 size={13} />} className="ml-auto w-full sm:w-auto" onClick={create} disabled={busy || lines.length === 0 || !!pre.data?.live}>
                  {busy ? "Creating…" : "Create quotation"}
                </Button>
              </div>
            </>
          ) : null}
        </div>
      </Drawer>
      {openId ? <QuotationDrawer id={openId} onClose={() => setOpenId(null)} /> : null}
    </>
  );
}
