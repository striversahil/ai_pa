"use client";

// QuotationDrawer — one quotation: document view, Edit Details until the
// client answers, Print PDF, status path Issue → Sent → Accept/Decline, notes.
// Accept creates ONE unscheduled Sales Order. A quote that owns a sales order
// prints that order's own sheet: its lines/stage come from the floor order.
import React, { useEffect, useMemo, useState } from "react";
import { ArrowRight, Printer } from "lucide-react";
import { Badge, Button, ConfirmDialog, Drawer, ErrorState, SkeletonCard, TabBar } from "@/components/ui";
import { inr } from "@/lib/format";
import { buildQuoteDocument } from "@/core-quote/document";
import { buildSoDocument } from "@/core-quote/so-document";
import { downloadQuotePdf } from "@/core-quote/print";
import { useQuotePdfSnapshot } from "@/core-quote/useQuotePdfSnapshot";
import QuoteMessagingSchedule from "./QuoteMessagingSchedule";
import { quoteStatusLabel } from "@/core-quote/queue";
import { DISPATCH_CATEGORIES, DISPATCH_REMARKS_MAX, dispatchRemarksPlaceholder, resolveDispatchSelection } from "@/core-quote/dispatch-config";
import { useQuote } from "@/core-quote/useQuote";
import type { QuoteQueryParams } from "@/core-quote/api";
import QuoteAuditTrail from "./QuoteAuditTrail";
import { ItemMediaStrip } from "@/components/EnquiryMediaStrip";
import QuoteDocumentView from "./QuoteDocumentView";
import QuoteEditDetails from "./QuoteEditDetails";
import QuoteNotes from "./QuoteNotes";
import QuoteAnalysisPanel from "./QuoteAnalysisPanel";
import QuoteSoBanner from "./QuoteSoBanner";
import QuoteDelegationIndicator from "./QuoteDelegationIndicator";
import EscalateQuoteModal from "./EscalateQuoteModal";
import SegmentChip from "@/components/SegmentChip";
import { day, Fact } from "./QuoteMeta";

type Pane = "document" | "items";

export default function QuotationDrawer({
  id, initialPane = "document", onClose, onChanged, onCloned, navFilters, onNavigate, focusNotes = false, canWrite = true,
}: {
  id: string;
  canWrite?: boolean;
  initialPane?: Pane;
  /** Opened from the row's Comments action: focus the follow-up composer. */
  focusNotes?: boolean;
  onClose: () => void;
  /** A write from the drawer changed the board list. */
  onChanged?: () => void;
  /** A clone was created (board can switch to the Draft tab / track it). */
  onCloned?: (quoteId: string) => void;
  /** Current board filters/sort — drives Previous / Next across all pages. */
  navFilters?: QuoteQueryParams;
  onNavigate?: (id: string) => void;
}) {
  const [currentId, setCurrentId] = useState(id);
  const q = useQuote(currentId, navFilters);
  const [pane, setPane] = useState<Pane>(initialPane);
  useEffect(() => {
    setCurrentId(id);
    setPane(initialPane);
  }, [id, initialPane]);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"accept" | "decline" | "clone" | null>(null);
  const [escalateOpen, setEscalateOpen] = useState(false);
  const [reason, setReason] = useState("");
  // Accept is the hand-off to dispatch: reference, payment note and the
  // nested Transport & Delivery category + method are mandatory; remarks are
  // optional. The server refuses an Accept without them (modules/core-quote/accept.ts).
  const [dispatchNote, setDispatchNote] = useState("");
  const [dispatchRefNo, setDispatchRefNo] = useState("");
  const [dispatchCategory, setDispatchCategory] = useState("");
  const [dispatchMethod, setDispatchMethod] = useState("");
  const [dispatchRemarks, setDispatchRemarks] = useState("");
  const methodOptions = DISPATCH_CATEGORIES.find((c) => c.value === dispatchCategory)?.children ?? [];
  const pickDispatchCategory = (value: string) => {
    setDispatchCategory(value);
    const children = DISPATCH_CATEGORIES.find((c) => c.value === value)?.children ?? [];
    // A category with one child has no choice to make: default to it.
    setDispatchMethod(children.length === 1 ? children[0].value : "");
    setDispatchRemarks("");
  };
  const dispatchReady =
    dispatchNote.trim() !== "" &&
    dispatchRefNo.trim() !== "" &&
    !!resolveDispatchSelection(dispatchCategory, dispatchMethod);

  const detail = q.data;
  const order = q.order;
  /** A quote with a sales order prints the floor's sheet (its own CrmSoItem
   *  rows); everything else prints its stored lines. */
  const doc = useMemo(() => {
    if (!detail) return null;
    if (order && detail.quote.soId) return buildSoDocument(order, order.items ?? [], detail.template);
    return buildQuoteDocument(detail.quote, detail.items, detail.template);
  }, [detail, order]);
  const editable = canWrite && !!detail && (detail.quote.status === "draft" || detail.quote.status === "issued" || detail.quote.status === "sent");

  useQuotePdfSnapshot({
    quoteId: detail?.quote.id || "",
    updatedAt: detail?.quote.updatedAt || "",
    status: detail?.quote.status || "",
    quoteNo: detail?.quote.quoteNo || "",
    canWrite,
    doc,
    template: detail?.template || null,
  });

  /** fn may return its own success text (e.g. the created SO number). */
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try {
      const r = await fn();
      setMsg({ tone: "ok", text: typeof r === "string" ? r : ok });
      onChanged?.();
    } catch (e: any) {
      setMsg({ tone: "err", text: e?.message || "Action failed" });
    } finally {
      setBusy(false);
    }
  };
  const downloadPdf = async () => {
    if (!doc || !detail) return;
    setPdfBusy(true);
    setMsg(null);
    try {
      await downloadQuotePdf(doc, detail.template);
    } catch (e: any) {
      setMsg({ tone: "err", text: e?.message || "Could not generate the PDF. Please try again." });
    } finally {
      setPdfBusy(false);
    }
  };
  const go = (nextId?: string) => {
    if (!nextId) return;
    setMsg(null);
    setPane("document");
    if (onNavigate) onNavigate(nextId);
    else setCurrentId(nextId);
  };

  if (!detail || !doc) {
    return (
      <Drawer title="Quote" onClose={onClose} width="max-w-6xl">
        <div className="p-5">{q.error ? <ErrorState message="Could not load the quote." onRetry={q.refresh} /> : <SkeletonCard />}</div>
      </Drawer>
    );
  }
  const quote = detail.quote;
  const itemsWithMedia = (detail.items ?? []).filter((it) => (it.media ?? []).length > 0);

  return (
    <Drawer
      title={quote.clientName || "Quote"}
      subtitle={`${quote.quoteNo} · ${inr(Number(quote.total) || 0)}`}
      onClose={onClose}
      width="max-w-6xl"
      scrollTopKey={`${currentId}:${pane}`}
      headerRight={
        <span className="flex items-center gap-2">
          <SegmentChip segment={quote.segment} />
          <Badge tone={quote.status === "accepted" ? "success" : quote.status === "declined" ? "danger" : "brand"}>{quoteStatusLabel(quote)}</Badge>
        </span>
      }
    >
      <div className="space-y-4 p-0 md:p-5">
        <div className="flex flex-wrap items-center gap-2">
          {navFilters ? (
            <>
              <Button size="sm" variant="secondary" disabled={busy || !q.neighbors?.prevId} onClick={() => go(q.neighbors?.prevId)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={busy || !q.neighbors?.nextId} onClick={() => go(q.neighbors?.nextId)}>Next</Button>
              {q.neighbors?.total ? (
                <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
                  {q.neighbors.index || "–"} of {q.neighbors.total}
                </span>
              ) : null}
            </>
          ) : null}
          <Button size="sm" variant="secondary" icon={<Printer size={13} />} disabled={pdfBusy} onClick={() => { void downloadPdf(); }}>{pdfBusy ? "Preparing PDF…" : "Print PDF"}</Button>
          <QuoteDelegationIndicator current={detail.delegation} history={detail.delegationHistory} quoteStatus={quote.status} onEscalate={() => setEscalateOpen(true)} />
          {quote.status === "sent" ? <Button size="sm" variant="secondary" icon={<ArrowRight size={13} />} disabled={busy} onClick={() => setEscalateOpen(true)}>{detail.delegation ? "Re-delegate" : "Escalate To"}</Button> : null}
          <span className="flex-1" />
          {canWrite && quote.status === "draft" ? <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => q.act("send"), "Sent to the client.")}>Send quotation</Button> : null}
          {canWrite && quote.status === "issued" ? <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => q.act("send"), "Marked sent to the client.")}>Mark sent</Button> : null}
          {editable ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setConfirm("clone")}>Clone</Button>
          ) : null}
          {canWrite && (quote.status === "draft" || quote.status === "issued" || quote.status === "sent") ? (
            <>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirm("decline")}>Declined</Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => { setDispatchNote(""); setDispatchRefNo(""); setDispatchCategory(""); setDispatchMethod(""); setDispatchRemarks(""); setConfirm("accept"); }}>Accepted</Button>
            </>
          ) : null}
        </div>

        <QuoteSoBanner quote={quote} order={order} />
        {msg && pane !== "items" ? <p className={`text-xs font-semibold ${msg.tone === "ok" ? "text-emerald-600" : "text-[var(--color-danger)]"}`}>{msg.text}</p> : null}

        {/* Wide sheet (like Customer Master): the document takes the main
            column, the quotation facts + follow-up notes sit beside it. */}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-3">
            {editable ? (
              <TabBar<Pane> size="sm" variant="segmented" items={[{ key: "document", label: "Document" }, { key: "items", label: "Edit Details" }]} active={pane} onChange={setPane} />
            ) : null}
            {pane === "items" && editable ? (
              <QuoteEditDetails
                detail={detail}
                busy={busy}
                onSave={async (patch) => { setMsg(null); await q.saveHeader(patch); onChanged?.(); }}
                onSaved={() => setPane("document")}
                onPickCustomer={async (hit) => {
                  const { defaults, unitId } = await import("@/core-quote/api").then((m) => m.fetchQuoteClientChoice(hit.id));
                  const res = await q.saveHeader({
                    customerId: hit.id, customerUnitId: unitId,
                    clientName: defaults.clientName || hit.name,
                    contactName: defaults.contactName, contactEmail: defaults.contactEmail,
                    contactPhone: defaults.contactPhone, billingAddress: defaults.billingAddress,
                    shipAddress: defaults.shippingAddress,
                  });
                  onChanged?.();
                  return res?.quote ?? null;
                }}
                onUploadAttachment={(file) => q.uploadAttachment(file)}
                onDeleteAttachment={(attId) => q.deleteAttachment(attId)}
              />
            ) : (
              <>
                <QuoteDocumentView doc={doc} template={detail.template} />
                {itemsWithMedia.length > 0 ? (
                  <div className="rounded-xl border border-[var(--border-card)] p-3">
                    <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Item attachments</h4>
                    <div className="space-y-2">
                      {itemsWithMedia.map((it) => (
                        <div key={`${it.no}-${it.name}`} className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="min-w-0 max-w-[220px] truncate font-medium text-[var(--text-primary)]" title={it.name}>{it.no}. {it.name}</span>
                          <ItemMediaStrip media={it.media} />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>

          <aside className="min-w-0 space-y-4">
            <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 rounded-xl border border-[var(--border-card)] p-3 sm:grid-cols-2">
              <Fact label="Quote no." value={quote.quoteNo} mono />
              {quote.sourceEstimateNumber ? <Fact label="Estimate no." value={quote.sourceEstimateNumber} mono /> : null}
              <Fact label="Region" value={quote.region || "Unmapped"} />
              <Fact label="Contact" value={quote.contactName} />
              <Fact label="Phone" value={quote.contactPhone} />
              <Fact label="Prepared by" value={quote.createdBy} />
              <Fact label="Created" value={day(quote.createdAt)} />
              {quote.issuedAt ? <Fact label="Issued" value={day(quote.issuedAt)} /> : null}
              {quote.sentAt ? <Fact label="Sent" value={day(quote.sentAt)} /> : null}
              {quote.acceptedAt ? <Fact label="Accepted" value={day(quote.acceptedAt)} /> : null}
              {quote.declinedAt ? <Fact label="Declined" value={day(quote.declinedAt)} /> : null}
              <Fact label="Sub total" value={inr(Number(quote.subTotal) || 0)} />
              <Fact label="GST" value={inr(Number(quote.gstTotal) || 0)} />
            </dl>
            <QuoteAnalysisPanel analysis={detail.analysis ?? quote.analysis} sent={quote.status === "sent"} />
            {quote.status === "sent" ? <QuoteMessagingSchedule quoteId={quote.id} status={quote.status} canWrite={canWrite} /> : null}
            <div>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Follow-up notes</h4>
              <QuoteNotes comments={detail.comments} requireNextFollowUp={quote.status === "sent"} autoFocus={focusNotes}
                onAdd={async (text, nextFollowUpAt) => { const r = await q.addNote(text, nextFollowUpAt); onChanged?.(); return r; }} />
            </div>
            <QuoteAuditTrail rows={q.audit} />
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "accept" ? `Accept ${quote.quoteNo}?` : confirm === "decline" ? `Mark ${quote.quoteNo} declined?` : `Clone ${quote.quoteNo}?`}
        danger={confirm === "decline"}
        busy={busy}
        confirmLabel={confirm === "accept" ? "Accept + create SO" : confirm === "decline" ? "Mark declined" : "Clone as draft"}
        confirmDisabled={confirm === "accept" && !dispatchReady}
        message={confirm === "clone" ? (
          <p>
            Creates a <b>new draft quotation</b> with the same client details and product requirements.
            Current prices, discounts and GST stay as editable defaults; {quote.quoteNo} stays unchanged.
          </p>
        ) : confirm === "accept" ? (
          <div className="space-y-2">
            <p>An <b>unscheduled Sales Order</b> for {inr(Number(quote.total) || 0)} with these {detail.items.length} lines is created on the CRM dispatch floor. A quotation creates its SO only once.</p>
            <label className="block">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Reference no. <span className="text-[var(--color-danger)]">*</span></span>
              <input
                value={dispatchRefNo}
                onChange={(e) => setDispatchRefNo(e.target.value)}
                placeholder="PO / enquiry reference the floor should quote"
                className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs"
              />
            </label>
            <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/40 p-2.5">
              <h4 className="text-[11px] font-bold uppercase tracking-wide text-[var(--text-secondary)]">Transport &amp; Delivery</h4>
              <label className="block">
                <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Transport category <span className="text-[var(--color-danger)]">*</span></span>
                <select
                  value={dispatchCategory}
                  onChange={(e) => pickDispatchCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs"
                >
                  <option value="">Select transport category</option>
                  {DISPATCH_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>{c.label}</option>
                  ))}
                </select>
              </label>
              {dispatchCategory && methodOptions.length > 1 ? (
                <label className="block">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Transport method <span className="text-[var(--color-danger)]">*</span></span>
                  <select
                    value={dispatchMethod}
                    onChange={(e) => setDispatchMethod(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs"
                  >
                    <option value="">Select transport method</option>
                    {methodOptions.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              {dispatchCategory && dispatchMethod ? (
                <label className="block">
                  <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Additional Dispatch Instructions / Remarks</span>
                  <textarea
                    value={dispatchRemarks}
                    onChange={(e) => setDispatchRemarks(e.target.value)}
                    maxLength={DISPATCH_REMARKS_MAX}
                    rows={2}
                    placeholder={dispatchRemarksPlaceholder(dispatchCategory, dispatchMethod)}
                    className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs"
                  />
                </label>
              ) : null}
            </div>
            <label className="block">
              <span className="text-[11px] font-semibold text-[var(--text-secondary)]">Payment Note <span className="text-[var(--color-danger)]">*</span></span>
              <textarea
                value={dispatchNote}
                onChange={(e) => setDispatchNote(e.target.value)}
                rows={3}
                placeholder="Payment details the dispatch team must know — advance received, balance due, payment reference…"
                className="mt-1 w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs"
              />
            </label>
            {!dispatchReady ? <p className="text-[11px] text-[var(--text-tertiary)]">Reference, transport category and method, and the payment note are required to hand the order to dispatch. Remarks are optional.</p> : null}
          </div>
        ) : (
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Why did the client decline? (optional)" className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs" />
        )}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm!;
          setConfirm(null);
          if (action === "clone") {
            void run(async () => {
              const r = await q.clone();
              setCurrentId(r.quote.id);
              setPane("items");
              onCloned?.(r.quote.id);
              return `Cloned as ${r.quote.quoteNo} — draft. Check prices, save and send.`;
            }, "Cloned as draft.");
            return;
          }
          void run(async () => {
            const r = await q.act(action, action === "decline" ? reason : "", action === "accept" ? {
              note: dispatchNote,
              refNo: dispatchRefNo,
              category: dispatchCategory,
              method: dispatchMethod,
              remarks: dispatchRemarks,
            } : undefined);
            return r.so ? `Sales Order ${r.so.soNumber} ${r.so.replay ? "already exists" : "created"} — unscheduled on the dispatch floor.` : undefined;
          }, action === "accept" ? "Accepted." : "Marked declined.");
        }}
      />
      {escalateOpen ? (
        <EscalateQuoteModal
          quoteId={currentId}
          quoteNo={quote.quoteNo}
          clientName={quote.clientName}
          initialView={{ current: detail.delegation ?? null, history: detail.delegationHistory ?? [] }}
          onClose={() => setEscalateOpen(false)}
          onDone={() => {
            setMsg({ tone: "ok", text: "Quotation escalation updated." });
            q.refresh();
            onChanged?.();
          }}
        />
      ) : null}
    </Drawer>
  );
}
