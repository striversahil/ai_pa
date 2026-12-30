"use client";

// QuoteReturnReviewDrawer — a revised enquiry returns to Quote Stage only
// after the agent reviews the active quotation. Missing enquiry lines are
// appended with their decided rate; existing quote lines stay as they are
// unless the agent explicitly applies the latest enquiry values.
import React, { useCallback, useMemo, useState } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { useUnsavedWork } from "@/hooks/useUnsavedWork";
import { Button, Drawer } from "@/components/ui";
import { ErrorState, SkeletonCard } from "@/components/ui";
import type { ClientSearchHit } from "@/client-link/api";
import {
  fetchPrefill, fetchQuote, fetchQuoteClientChoice, QUOTE_EVENTS, returnQuoteToStage,
  type QuotePrefillResponse,
} from "@/core-quote/api";
import {
  clientHitFromQuote, draftFromQuote, draftPayload, type QuoteDraft,
} from "@/core-quote/draft";
import { applyIncomingQuoteChanges, reconcileQuoteItems } from "@/core-quote/review";
import type { QuoteDetail } from "@/core-quote/types";
import QuoteDraftEditor from "./QuoteDraftEditor";

export default function QuoteReturnReviewDrawer({
  quoteId, enquiryId, onClose, onReturned,
}: {
  quoteId: string;
  enquiryId: string;
  onClose: () => void;
  onReturned?: () => void;
}) {
  const quoteQ = useLiveQuery(useCallback(() => fetchQuote(quoteId), [quoteId]), { events: QUOTE_EVENTS, deps: [quoteId] });
  const preQ = useLiveQuery(useCallback(() => fetchPrefill(enquiryId), [enquiryId]), { events: QUOTE_EVENTS, deps: [enquiryId] });
  const detail = quoteQ.data;
  const prefill = preQ.data;

  return (
    <Drawer title={detail?.quote.clientName || "Quotation review"} subtitle="Review and return to Quote Stage" onClose={onClose} width="max-w-5xl">
      <div className="space-y-4 p-0 md:p-5">
        {(!detail || !prefill) && (quoteQ.loading || preQ.loading) ? <SkeletonCard /> : null}
        {quoteQ.error || preQ.error ? (
          <ErrorState message="Could not load the quotation review." onRetry={() => { quoteQ.refresh(); preQ.refresh(); }} />
        ) : null}
        {detail && prefill ? (
          <ReviewBody detail={detail} prefill={prefill} onClose={onClose} onReturned={onReturned} />
        ) : null}
      </div>
    </Drawer>
  );
}

function ReviewBody({
  detail, prefill, onClose, onReturned,
}: {
  detail: QuoteDetail;
  prefill: QuotePrefillResponse;
  onClose: () => void;
  onReturned?: () => void;
}) {
  const initial = useMemo(() => {
    const merged = reconcileQuoteItems(detail.items, prefill.items);
    return {
      draft: { ...draftFromQuote(detail.quote, merged.items, detail.template) },
      added: merged.added, changed: merged.changed, existingIndexes: merged.existingIndexes,
    };
  }, [detail, prefill.items]);
  const [draft, setDraft] = useState<QuoteDraft>(initial.draft);
  const [pendingChanges, setPendingChanges] = useState(initial.changed);
  const [picker, setPicker] = useState<ClientSearchHit | null>(() => clientHitFromQuote(detail.quote));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const existingIndexes = initial.existingIndexes;
  useUnsavedWork(`quote-review:${detail.quote.id}`, JSON.stringify(draft) !== JSON.stringify(initial.draft) && !saving);
  const unpriced = draft.items.filter((it) => it.kind !== "section" && !(Number(it.rate) > 0)).length;

  const pickCustomer = async (hit: ClientSearchHit | null) => {
    setErr("");
    setPicker(hit);
    if (!hit) { setDraft((d) => ({ ...d, header: { ...d.header, customerId: "" } })); return; }
    try {
      const { defaults } = await fetchQuoteClientChoice(hit.id);
      setDraft((d) => ({
        ...d,
        header: {
          ...d.header, customerId: defaults.client.id,
          customerUnitId: defaults.customerUnitId ?? "", customerUnitName: defaults.customerUnitName ?? "",
          clientName: defaults.clientName,
          contactName: defaults.contactName, contactEmail: defaults.contactEmail, contactPhone: defaults.contactPhone,
          billingAddress: defaults.billingAddress, shipAddress: defaults.shippingAddress,
        },
      }));
    } catch (e: any) { setErr(String(e?.message || "Could not load client addresses")); }
  };

  const applyLatest = () => {
    setDraft((d) => ({ ...d, items: applyIncomingQuoteChanges(d.items, prefill.items, existingIndexes) }));
    setPendingChanges(0);
  };

  const saveAndReturn = async () => {
    setSaving(true); setErr("");
    try {
      await returnQuoteToStage(detail.quote.id, draftPayload(draft));
      onReturned?.();
      onClose();
    } catch (e: any) {
      setErr(String(e?.message || "Could not return to Quote Stage"));
    } finally { setSaving(false); }
  };

  return (
    <>
      <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3 text-xs text-[var(--text-primary)]">
        <p className="font-semibold">{detail.quote.quoteNo} stays in Lead Stage until you finish this review.</p>
        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
          {initial.added > 0
            ? `${initial.added} new enquiry line${initial.added === 1 ? " was" : "s were"} added below with the decided sales rate.`
            : "No new enquiry lines were found. You can still adjust the quotation before returning."}
          {pendingChanges > 0 ? ` ${pendingChanges} existing line${pendingChanges === 1 ? " differs" : "s differ"} from the latest enquiry values.` : ""}
        </p>
        {pendingChanges > 0 ? (
          <Button size="sm" variant="secondary" className="mt-2" onClick={applyLatest}>
            Apply latest enquiry values to existing lines
          </Button>
        ) : null}
      </div>
      {unpriced > 0 ? (
        <p className="rounded-lg border border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 p-2 text-xs font-semibold">
          {unpriced} line{unpriced === 1 ? " needs" : "s need"} a price before returning to Quote Stage.
        </p>
      ) : null}
      {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}
      <QuoteDraftEditor
        draft={draft}
        onChange={setDraft}
        template={detail.template}
        picker={picker}
        onPickCustomer={pickCustomer}
        busy={saving}
      />
      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-[var(--border-card)] bg-[var(--bg-card)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-xs md:-mx-5 md:-mb-5 md:gap-3 md:px-5">
        <div className="ml-auto flex w-full gap-2 sm:w-auto">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => { void saveAndReturn(); }} disabled={saving || draft.items.length === 0 || unpriced > 0}>
            {saving ? "Saving…" : "Save & Return to Quote Stage"}
          </Button>
        </div>
      </div>
    </>
  );
}
