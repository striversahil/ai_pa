"use client";

// SoDocumentButton — "SO PDF" on the dispatch floor.
//
// A Sales Order prints the SAME sheet as the quote it came from: the quote
// template, the shared renderer, numbered SO-… and titled "Sales Order".
// Legacy rows mirrored from an outside book stored their line BASE only, so
// `effectiveGstPct` supplies one reconciliation rate and the printed total
// still equals the order value (2026-12-16: the button is no longer hidden for
// them — the same order now also backs a backfilled estimate's quote).
import React, { useState } from "react";
import { FileText } from "lucide-react";
import { Button, Drawer } from "@/components/ui";
import QuoteDocumentView from "@/components/core-quote/QuoteDocumentView";
import { buildSoDocument } from "@/core-quote/so-document";
import { downloadQuotePdf } from "@/core-quote/print";
import type { QuoteTemplate } from "@/core-quote/types";
import { crmApi } from "../api";
import type { CrmOrder } from "../types";

export function SoDocumentButton({ order }: { order: CrmOrder }) {
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [err, setErr] = useState("");
  const [docErr, setDocErr] = useState("");
  const doc = tpl ? buildSoDocument(order, order.items ?? [], tpl) : null;

  const downloadPdf = async () => {
    if (!doc || !tpl) return;
    setPdfBusy(true);
    setDocErr("");
    try {
      await downloadQuotePdf(doc, tpl);
    } catch (e: any) {
      setDocErr(e?.message || "Could not generate the PDF. Please try again.");
    } finally {
      setPdfBusy(false);
    }
  };
  const openDoc = async () => {
    if (tpl) { setOpen(true); return; }
    setBusy(true); setErr("");
    try {
      const r = await crmApi.soTemplate(order.org);
      setTpl(r.template);
      setOpen(true);
    } catch (e: any) {
      setErr(e?.message || "Could not load the document template");
    } finally { setBusy(false); }
  };

  return (
    <>
      <Button size="sm" variant="secondary" icon={<FileText size={13} />} onClick={openDoc} disabled={busy}>
        {busy ? "Loading…" : "SO PDF"}
      </Button>
      {err ? <span className="text-[11px] text-[var(--color-danger)]">{err}</span> : null}
      {open && doc && tpl ? (
        <Drawer
          title={`Sales Order ${order.soNumber}`}
          subtitle={order.customerName}
          onClose={() => setOpen(false)}
          width="max-w-5xl"
          headerRight={<Button size="sm" variant="primary" icon={<FileText size={13} />} disabled={pdfBusy} onClick={() => { void downloadPdf(); }}>{pdfBusy ? "Preparing PDF…" : "Print PDF"}</Button>}
        >
          <div className="space-y-2 p-4">
            {docErr ? <p className="text-xs font-semibold text-[var(--color-danger)]">{docErr}</p> : null}
            <QuoteDocumentView doc={doc} template={tpl} />
          </div>
        </Drawer>
      ) : null}
    </>
  );
}
