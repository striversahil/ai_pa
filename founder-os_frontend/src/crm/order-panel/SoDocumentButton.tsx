"use client";

// SoDocumentButton — "SO PDF" on the dispatch floor.
//
// A locally-raised Sales Order prints the SAME sheet as the quote it came
// from: the quote template, the shared renderer, numbered SO-… and titled
// "Sales Order". Legacy rows that were mirrored from an external books system
// have no local document (and no line tax data), so the button hides for them.
import React, { useState } from "react";
import { FileText } from "lucide-react";
import { Button, Drawer } from "@/components/ui";
import QuoteDocumentView from "@/components/core-quote/QuoteDocumentView";
import { buildSoDocument } from "@/core-quote/so-document";
import { printQuote } from "@/core-quote/print";
import type { QuoteTemplate } from "@/core-quote/types";
import { crmApi } from "../api";
import type { CrmOrder } from "../types";

export function SoDocumentButton({ order }: { order: CrmOrder }) {
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (order.zohoId) return null;
  const doc = tpl ? buildSoDocument(order, order.items ?? [], tpl) : null;

  const openDoc = async () => {
    if (tpl) { setOpen(true); return; }
    setBusy(true); setErr("");
    try {
      const r = await crmApi.soTemplate();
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
          headerRight={<Button size="sm" variant="primary" icon={<FileText size={13} />} onClick={() => printQuote(doc, tpl)}>Print / Save PDF</Button>}
        >
          <div className="p-4">
            <QuoteDocumentView doc={doc} template={tpl} />
          </div>
        </Drawer>
      ) : null}
    </>
  );
}
