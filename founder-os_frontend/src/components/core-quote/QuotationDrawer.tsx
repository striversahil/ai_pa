"use client";

// QuotationDrawer — one quotation: the full document on screen (same model as
// the PDF), per-item edits while draft/issued, PDF view + download, the status
// path Issue → Sent → Accept/Decline, and the daily notes thread.
// Accept creates ONE unscheduled Sales Order on the CRM dispatch floor.
import React, { useEffect, useMemo, useState } from "react";
import { Download, Eye } from "lucide-react";
import { Badge, Button, ConfirmDialog, Drawer, ErrorState, SkeletonCard, TabBar } from "@/components/ui";
import PdfViewer from "@/components/PdfViewer";
import { inr } from "@/lib/format";
import { buildQuoteDocument } from "@/core-quote/document";
import { downloadQuotePdf, quotePdfUrl } from "@/core-quote/pdf";
import { quoteStatusLabel } from "@/core-quote/queue";
import { useQuote } from "@/core-quote/useQuote";
import type { CoreQuoteItem } from "@/core-quote/types";
import QuotationDocument from "./QuotationDocument";
import QuoteItemEditor from "./QuoteItemEditor";
import QuoteNotes from "./QuoteNotes";

type Pane = "document" | "items";

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }) : "");

function Fact({ label, value, mono }: { label: string; value?: string; mono?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</dt>
      <dd className={`truncate text-xs text-[var(--text-primary)] ${mono ? "font-mono" : ""}`} title={value}>{value || "—"}</dd>
    </div>
  );
}

export default function QuotationDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuote(id);
  const [pane, setPane] = useState<Pane>("document");
  const [draft, setDraft] = useState<CoreQuoteItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<"accept" | "decline" | null>(null);
  const [reason, setReason] = useState("");
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);

  const detail = q.data;
  const doc = useMemo(() => (detail ? buildQuoteDocument(detail.quote, draft ?? detail.items, detail.template) : null), [detail, draft]);
  const editable = detail?.quote.status === "draft" || detail?.quote.status === "issued";
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl); }, [pdfUrl]);

  /** fn may return its own success text (e.g. the created SO number). */
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { const r = await fn(); setMsg({ tone: "ok", text: typeof r === "string" ? r : ok }); } catch (e: any) { setMsg({ tone: "err", text: e?.message || "Action failed" }); } finally { setBusy(false); }
  };

  if (!detail || !doc) {
    return (
      <Drawer title="Quotation" onClose={onClose} width="max-w-6xl">
        <div className="p-5">{q.error ? <ErrorState message="Could not load the quotation." onRetry={q.refresh} /> : <SkeletonCard />}</div>
      </Drawer>
    );
  }
  const quote = detail.quote;

  return (
    <Drawer
      title={quote.clientName || "Quotation"}
      subtitle={`${quote.quoteNo} · ${inr(Number(quote.total) || 0)}`}
      onClose={onClose}
      width="max-w-6xl"
      headerRight={<Badge tone={quote.status === "accepted" ? "success" : quote.status === "declined" ? "danger" : "brand"}>{quoteStatusLabel(quote)}</Badge>}
    >
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon={<Eye size={13} />} onClick={async () => setPdfUrl(await quotePdfUrl(doc))}>View PDF</Button>
          <Button size="sm" variant="secondary" icon={<Download size={13} />} onClick={() => void downloadQuotePdf(doc)}>Download PDF</Button>
          <span className="flex-1" />
          {quote.status === "draft" ? <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => q.act("issue"), "Issued — the document is frozen as sent to the client.")}>Issue</Button> : null}
          {quote.status === "issued" ? <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => q.act("send"), "Marked sent to the client.")}>Mark sent</Button> : null}
          {quote.status === "draft" || quote.status === "issued" || quote.status === "sent" ? (
            <>
              <Button size="sm" variant="danger" disabled={busy} onClick={() => setConfirm("decline")}>Declined</Button>
              <Button size="sm" variant="primary" disabled={busy} onClick={() => setConfirm("accept")}>Accepted</Button>
            </>
          ) : null}
        </div>

        {quote.soNumber ? (
          <p className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            Sales Order {quote.soNumber} is on the CRM dispatch floor (Unscheduled).
          </p>
        ) : null}
        {msg ? <p className={`text-xs font-semibold ${msg.tone === "ok" ? "text-emerald-600" : "text-[var(--color-danger)]"}`}>{msg.text}</p> : null}

        {/* Wide sheet (like Customer Master): the document takes the main
            column, the quotation facts + follow-up notes sit beside it. */}
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-3">
            {editable ? (
              <TabBar<Pane> size="sm" variant="segmented" items={[{ key: "document", label: "Document" }, { key: "items", label: "Edit items" }]} active={pane} onChange={setPane} />
            ) : null}
            {pane === "items" && editable ? (
              <div className="space-y-2">
                <QuoteItemEditor items={draft ?? detail.items} onChange={setDraft} labels={detail.template.columnLabels} gstMode={detail.template.gstMode} defaultGst={detail.template.defaultGstPct} />
                <div className="flex justify-end gap-2">
                  <Button size="sm" variant="ghost" disabled={!draft || busy} onClick={() => setDraft(null)}>Discard</Button>
                  <Button size="sm" variant="primary" disabled={!draft || busy} onClick={() => run(async () => { await q.saveItems(draft!); setDraft(null); }, "Items saved.")}>Save items</Button>
                </div>
              </div>
            ) : (
              <QuotationDocument doc={doc} />
            )}
          </div>

          <aside className="min-w-0 space-y-4">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-xl border border-[var(--border-card)] p-3">
              <Fact label="Quotation no." value={quote.quoteNo} mono />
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
            <div>
              <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Follow-up notes</h4>
              <QuoteNotes comments={detail.comments} onAdd={q.addNote} linkedToZoho={!!quote.zohoEstimateId} />
            </div>
          </aside>
        </div>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "accept" ? `Accept ${quote.quoteNo}?` : `Mark ${quote.quoteNo} declined?`}
        danger={confirm === "decline"}
        busy={busy}
        confirmLabel={confirm === "accept" ? "Accept + create SO" : "Mark declined"}
        message={confirm === "accept" ? (
          <span>An <b>unscheduled Sales Order</b> for {inr(Number(quote.total) || 0)} with these {detail.items.length} lines is created on the CRM dispatch floor. A quotation creates its SO only once.</span>
        ) : (
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Why did the client decline? (optional)" className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] p-2 text-xs" />
        )}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const action = confirm!;
          setConfirm(null);
          void run(async () => {
            const r = await q.act(action, action === "decline" ? reason : "");
            return r.so ? `Sales Order ${r.so.soNumber} ${r.so.replay ? "already exists" : "created"} — unscheduled on the dispatch floor.` : undefined;
          }, action === "accept" ? "Accepted." : "Marked declined.");
        }}
      />
      {pdfUrl ? <PdfViewer url={pdfUrl} name={doc.fileName} onClose={() => setPdfUrl(null)} /> : null}
    </Drawer>
  );
}
