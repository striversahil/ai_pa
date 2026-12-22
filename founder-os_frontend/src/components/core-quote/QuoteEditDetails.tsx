"use client";

// QuoteEditDetails — the complete "Edit Details" editor: customer link +
// addresses, items/section headers, transaction discount, shipping, round-off,
// notes/terms and quote-level attachments. Live money preview mirrors
// core-quote/document.ts#computeTotals.
import React, { useEffect, useMemo, useState } from "react";
import { Paperclip, Trash2 } from "lucide-react";
import { Button } from "@/components/ui";
import ClientSearchPicker from "@/components/sales-controller-panel/ClientSearchPicker";
import type { ClientSearchHit } from "@/client-link/api";
import { computeTotals, money, round2 } from "@/core-quote/document";
import type { CoreQuote, CoreQuoteItem, QuoteDetail } from "@/core-quote/types";
import type { QuoteHeaderPatch } from "@/core-quote/api";
import QuoteItemEditor from "./QuoteItemEditor";

const INPUT = "w-full rounded-md border border-[var(--border-card)] bg-[var(--bg-input)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-brand-indigo";
const LABEL = "text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]";

interface HeaderDraft {
  customerId: string;
  clientName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  billingAddress: string;
  shipAddress: string;
  notes: string;
  terms: string;
}
interface ChargesDraft {
  mode: string;
  kind: string;
  value: string;
  shipping: string;
  shippingGst: string;
  roundOff: string;
}

const num = (v: string) => (v === "" ? 0 : Number(v) || 0);

function headerFrom(q: CoreQuote): HeaderDraft {
  return {
    customerId: q.customerId || "",
    clientName: q.clientName || "",
    contactName: q.contactName || "",
    contactEmail: q.contactEmail || "",
    contactPhone: q.contactPhone || "",
    billingAddress: q.billingAddress || "",
    shipAddress: q.shipAddress || "",
    notes: q.notes || "",
    terms: q.terms || "",
  };
}
function chargesFrom(q: CoreQuote, defaultGst: number): ChargesDraft {
  return {
    mode: q.txDiscountMode || "before_tax",
    kind: q.txDiscountKind || "pct",
    value: q.txDiscountValue ? String(q.txDiscountValue) : "",
    shipping: q.shippingCharge ? String(q.shippingCharge) : "",
    shippingGst: String(q.shippingGstPct ?? defaultGst),
    roundOff: q.roundOff ? String(q.roundOff) : "",
  };
}
function pseudoHit(q: CoreQuote): ClientSearchHit | null {
  if (!q.customerId) return null;
  return {
    id: q.customerId, name: q.clientName || "Linked client", district: "", state: "", country: "",
    zone: "", type: "", region: q.region || "", phoneTail: "",
  };
}

export default function QuoteEditDetails({
  detail, busy, onSave, onPickCustomer, onUploadAttachment, onDeleteAttachment,
}: {
  detail: QuoteDetail;
  busy: boolean;
  onSave: (patch: QuoteHeaderPatch & { items: CoreQuoteItem[] }) => Promise<void> | void;
  onPickCustomer: (hit: ClientSearchHit) => Promise<CoreQuote | null | void>;
  onUploadAttachment: (file: File) => Promise<unknown>;
  onDeleteAttachment: (id: string) => Promise<unknown>;
}) {
  const { quote, template } = detail;
  const [header, setHeader] = useState<HeaderDraft>(() => headerFrom(quote));
  const [charges, setCharges] = useState<ChargesDraft>(() => chargesFrom(quote, template.defaultGstPct));
  const [items, setItems] = useState<CoreQuoteItem[]>(detail.items);
  const [picker, setPicker] = useState<ClientSearchHit | null>(() => pseudoHit(quote));
  const [uploading, setUploading] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setHeader(headerFrom(quote));
    setCharges(chargesFrom(quote, template.defaultGstPct));
    setItems(detail.items);
    setPicker(pseudoHit(quote));
    // Reset drafts only when the stored header revision changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote.id, quote.updatedAt]);

  const chargesObj = useMemo(() => ({
    txDiscountMode: charges.mode,
    txDiscountKind: charges.kind,
    txDiscountValue: num(charges.value),
    shippingCharge: num(charges.shipping),
    shippingGstPct: num(charges.shippingGst),
    roundOff: num(charges.roundOff),
  }), [charges]);
  const live = useMemo(() => computeTotals(items, chargesObj), [items, chargesObj]);
  const baseForRound = useMemo(() => computeTotals(items, { ...chargesObj, roundOff: 0 }), [items, chargesObj]);
  const autoRound = round2(Math.round(baseForRound.total) - baseForRound.total);

  const pickCustomer = async (hit: ClientSearchHit | null) => {
    if (!hit) { setPicker(null); setHeader((h) => ({ ...h, customerId: "" })); return; }
    setErr("");
    setPicker(hit);
    try {
      const updated = await onPickCustomer(hit);
      if (updated) {
        setHeader({
          ...headerFrom(updated),
        });
        setCharges(chargesFrom(updated, template.defaultGstPct));
      } else {
        setHeader((h) => ({ ...h, customerId: hit.id, clientName: hit.name }));
      }
    } catch (e: any) {
      setErr(String(e?.message || "Could not link client"));
    }
  };

  const upload = async (file: File | null) => {
    if (!file) return;
    setUploading(true); setErr("");
    try { await onUploadAttachment(file); } catch (e: any) { setErr(String(e?.message || "Upload failed")); } finally { setUploading(false); }
  };

  const save = () => {
    setErr("");
    Promise.resolve(onSave({
      ...header,
      txDiscountMode: charges.mode,
      txDiscountKind: charges.kind,
      txDiscountValue: num(charges.value),
      shippingCharge: num(charges.shipping),
      shippingGstPct: num(charges.shippingGst),
      roundOff: num(charges.roundOff),
      items,
    })).catch((e: any) => setErr(String(e?.message || "Save failed")));
  };

  const attachments = detail.attachments ?? [];

  return (
    <div className="space-y-4">
      {err ? <p className="text-xs font-semibold text-[var(--color-danger)]">{err}</p> : null}

      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <h4 className={LABEL}>Customer &amp; Addresses</h4>
        <ClientSearchPicker value={picker} onChange={pickCustomer} disabled={busy} />
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block"><span className={LABEL}>Client name</span><input className={INPUT} value={header.clientName} onChange={(e) => setHeader({ ...header, clientName: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Contact name</span><input className={INPUT} value={header.contactName} onChange={(e) => setHeader({ ...header, contactName: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Phone</span><input className={INPUT} value={header.contactPhone} onChange={(e) => setHeader({ ...header, contactPhone: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Email</span><input className={INPUT} value={header.contactEmail} onChange={(e) => setHeader({ ...header, contactEmail: e.target.value })} /></label>
        </div>
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block"><span className={LABEL}>Billing address</span><textarea rows={3} className={INPUT} value={header.billingAddress} onChange={(e) => setHeader({ ...header, billingAddress: e.target.value })} /></label>
          <label className="block"><span className={LABEL}>Shipping address</span><textarea rows={3} className={INPUT} value={header.shipAddress} onChange={(e) => setHeader({ ...header, shipAddress: e.target.value })} /></label>
        </div>
      </section>

      <section className="space-y-2">
        <h4 className={LABEL}>Items &amp; Sections</h4>
        <QuoteItemEditor
          items={items}
          onChange={setItems}
          labels={template.columnLabels}
          gstMode={template.gstMode}
          defaultGst={template.defaultGstPct}
          showSummary={false}
        />
      </section>

      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <h4 className={LABEL}>Discounts, Packaging &amp; Forwarding &amp; Round-off</h4>
        <div className="grid gap-2 md:grid-cols-3">
          <label className="block">
            <span className={LABEL}>Transaction discount</span>
            <div className="flex gap-1">
              <select className={INPUT} value={charges.kind} onChange={(e) => setCharges({ ...charges, kind: e.target.value })}>
                <option value="pct">%</option>
                <option value="amount">₹</option>
              </select>
              <input type="number" min={0} step="0.01" className={INPUT} value={charges.value} onChange={(e) => setCharges({ ...charges, value: e.target.value })} placeholder="0" />
            </div>
          </label>
          <label className="block">
            <span className={LABEL}>Applied</span>
            <select className={INPUT} value={charges.mode} onChange={(e) => setCharges({ ...charges, mode: e.target.value })}>
              <option value="before_tax">Before tax</option>
              <option value="after_tax">After tax</option>
            </select>
          </label>
          <label className="block">
            <span className={LABEL}>Packaging &amp; Forwarding (₹)</span>
            <input type="number" min={0} step="0.01" className={INPUT} value={charges.shipping} onChange={(e) => setCharges({ ...charges, shipping: e.target.value })} placeholder="0" />
          </label>
          <label className="block">
            <span className={LABEL}>Packaging &amp; Forwarding GST %</span>
            <input type="number" min={0} max={100} step="0.01" className={INPUT} value={charges.shippingGst} onChange={(e) => setCharges({ ...charges, shippingGst: e.target.value })} />
          </label>
          <label className="block">
            <span className={LABEL}>Round off (₹, signed)</span>
            <div className="flex gap-1">
              <input type="number" step="0.01" className={INPUT} value={charges.roundOff} onChange={(e) => setCharges({ ...charges, roundOff: e.target.value })} placeholder="0" />
              <button type="button" onClick={() => setCharges({ ...charges, roundOff: String(autoRound) })} className="shrink-0 rounded-md border border-[var(--border-card)] px-2 py-1 text-[10px] font-bold hover:bg-[var(--bg-input)]" title="Round the total to the nearest rupee">
                Auto ({autoRound >= 0 ? "+" : ""}{autoRound.toFixed(2)})
              </button>
            </div>
          </label>
        </div>
        <div className="flex flex-wrap gap-3 border-t border-[var(--border-card)] pt-2 text-xs text-[var(--text-secondary)]">
          <span>Sub total <b className="tabular-nums text-[var(--text-primary)]">{money(live.subTotal - live.shippingBase + (live.txDiscountMode === "before_tax" ? live.txDiscount : 0))}</b></span>
          {live.txDiscount > 0 ? <span>Tx discount <b className="tabular-nums">− {money(live.txDiscount)}</b></span> : null}
          {live.shippingBase > 0 ? <span>Packaging &amp; Forwarding <b className="tabular-nums">{money(live.shippingBase)}</b> (+GST {money(live.shippingGst)})</span> : null}
          <span>GST <b className="tabular-nums text-[var(--text-primary)]">{money(live.gstTotal)}</b></span>
          {live.roundOff !== 0 ? <span>Round off <b className="tabular-nums">{live.roundOff > 0 ? "+" : "−"} {money(Math.abs(live.roundOff))}</b></span> : null}
          <span className="ml-auto">Total <b className="text-sm tabular-nums text-[var(--text-primary)]">{money(live.total)}</b></span>
        </div>
      </section>

      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <h4 className={LABEL}>Customer Notes &amp; Terms</h4>
        <div className="grid gap-2 md:grid-cols-2">
          <label className="block">
            <span className={LABEL}>Notes (blank = template default)</span>
            <textarea rows={3} className={INPUT} value={header.notes} onChange={(e) => setHeader({ ...header, notes: e.target.value })} placeholder={template.design?.other?.notes?.text || "Customer notes"} />
          </label>
          <label className="block">
            <span className={LABEL}>Terms (blank = template default)</span>
            <textarea rows={3} className={INPUT} value={header.terms} onChange={(e) => setHeader({ ...header, terms: e.target.value })} placeholder={template.terms || template.design?.other?.terms?.text || "Terms & conditions"} />
          </label>
        </div>
      </section>

      <section className="space-y-2 rounded-xl border border-[var(--border-card)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className={LABEL}>Attachments (carried to the Sales Order)</h4>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-card)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-[var(--bg-input)]">
            <Paperclip className="h-3.5 w-3.5" />
            {uploading ? "Uploading…" : "Add attachment"}
            <input type="file" accept="application/pdf,image/*" className="hidden" disabled={uploading || busy}
              onChange={(e) => { void upload(e.target.files?.[0] ?? null); e.target.value = ""; }} />
          </label>
        </div>
        {attachments.length === 0 ? (
          <p className="text-[11px] text-[var(--text-tertiary)]">No quote attachments yet — attach customer PO / specs here.</p>
        ) : (
          <ul className="space-y-1.5">
            {attachments.map((a) => (
              <li key={a.id} className="flex items-center gap-2 text-xs">
                <a href={a.url} target="_blank" rel="noreferrer" className="min-w-0 flex-1 truncate font-medium text-indigo-600 hover:underline dark:text-indigo-400" title={a.name}>
                  {a.name || "Attachment"}
                </a>
                <button type="button" disabled={busy} onClick={() => void onDeleteAttachment(a.id)} aria-label={`Delete ${a.name}`}
                  className="rounded p-1 text-[var(--text-tertiary)] hover:text-[var(--color-danger)] disabled:opacity-50">
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="flex justify-end gap-2">
        <Button size="sm" variant="primary" disabled={busy} onClick={save}>Save details</Button>
      </div>
    </div>
  );
}
