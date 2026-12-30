"use client";

// CreateQuoteDrawer — full quotation draft from a ready enquiry: all four
// details sections before Create, with the shared editor also used by review
// and Edit Details.
import React, { useCallback, useMemo, useState } from "react";
import { FilePlus2 } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { Button, Drawer } from "@/components/ui";
import { SkeletonCard } from "@/components/ui";
import { ErrorState } from "@/components/ui";
import type { ClientSearchHit } from "@/client-link/api";
import { createQuote, fetchPrefill, fetchQuoteClientChoice, QUOTE_EVENTS } from "@/core-quote/api";
import { draftFromPrefill, draftPayload, type QuoteDraft } from "@/core-quote/draft";
import type { ReadyEnquiry } from "@/core-quote/types";
import QuoteDraftEditor from "./QuoteDraftEditor";
import QuotationDrawer from "./QuotationDrawer";

export default function CreateQuoteDrawer({ enquiry, onClose, onCreated }: {
  enquiry: Pick<ReadyEnquiry, "id" | "clientCompany" | "enquiryNumber">;
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const pre = useLiveQuery(useCallback(() => fetchPrefill(enquiry.id), [enquiry.id]), { events: QUOTE_EVENTS, deps: [enquiry.id] });
  const [draft, setDraft] = useState<QuoteDraft | null>(null);
  const [picker, setPicker] = useState<ClientSearchHit | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const defaultDraft = useMemo(() => (pre.data ? draftFromPrefill(pre.data) : null), [pre.data]);
  const editable = draft ?? defaultDraft;
  const pickerValue = picker === undefined ? (pre.data?.client ?? null) : picker;
  useUnsavedWork(`quote-create:${enquiry.id}`, draft !== null && !busy);
  const tpl = pre.data?.template;
  const lines = editable?.items ?? [];

  const pickCustomer = async (hit: ClientSearchHit | null) => {
    if (!editable) return;
    setErr("");
    setPicker(hit);
    if (!hit) { setDraft({ ...editable, header: { ...editable.header, customerId: "" } }); return; }
    try {
      const { defaults } = await fetchQuoteClientChoice(hit.id);
      setDraft({
        ...editable,
        header: {
          ...editable.header, customerId: defaults.client.id,
          customerUnitId: defaults.customerUnitId ?? "", customerUnitName: defaults.customerUnitName ?? "",
          clientName: defaults.clientName,
          contactName: defaults.contactName, contactEmail: defaults.contactEmail, contactPhone: defaults.contactPhone,
          billingAddress: defaults.billingAddress, shipAddress: defaults.shippingAddress,
        },
      });
    } catch (e: any) { setErr(String(e?.message || "Could not load client addresses")); }
  };

  const create = async () => {
    if (!editable) return;
    setBusy(true); setErr("");
    try {
      const r = await createQuote(enquiry.id, draftPayload(editable));
      onCreated(r.quote.id);
    } catch (x: any) {
      const existing = x?.body?.quoteId;
      if (existing) onCreated(existing);
      else setErr(x?.message || "Could not create the quotation");
    } finally { setBusy(false); }
  };

  return (
    <>
      <Drawer title={enquiry.clientCompany || "Enquiry"} subtitle={`Enquiry ${enquiry.enquiryNumber} · new quotation`} onClose={onClose} width="max-w-5xl">
        <div className="space-y-4 p-0 md:p-5">
          {pre.loading && !pre.data ? <SkeletonCard /> : pre.error && !pre.data ? <ErrorState message="Could not load the prefill." onRetry={pre.refresh} /> : null}
          {pre.data?.live ? (
            <p className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-3 text-xs">
              Quotation {pre.data.live.quoteNo} already exists for this enquiry ({pre.data.live.status}).
              <Button size="sm" variant="secondary" className="ml-2" onClick={() => setOpenId(pre.data!.live!.id)}>Open it</Button>
            </p>
          ) : null}
          {tpl && editable ? (
            <>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Prices and Management discounts are prefilled. A rate-available line has no management price — enter your own rate. Review customer, items, charges, notes and terms before creating.
              </p>
              {lines.length === 0 && (
                <p className="rounded-xl border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-3 text-xs">
                  Every line on this enquiry is marked not available. Use <b>Add item</b> to enter the line(s) you are quoting.
                </p>
              )}
              <QuoteDraftEditor
                draft={editable}
                onChange={setDraft}
                template={tpl}
                picker={pickerValue}
                onPickCustomer={pickCustomer}
                busy={busy}
              />
              <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs md:-mx-5 md:-mb-5 md:gap-3 md:px-5">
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
