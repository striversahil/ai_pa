"use client";

// OrderSheetViewer.tsx — preview + print/PDF for one product's Order Sheet.
// Shared by Product Line → Order sheets and Sales → Products. Variant tabs
// switch the product's type spec value; the HTML renders in a sandboxed iframe.
import React, { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useOrderSheet } from "@/order-sheet/hooks";
import { downloadRenderedHtmlPdf } from "@/lib/html-print";
import { label, panel, primaryBtn } from "@/components/ui/tokens";

const choiceLabel = (v: string) => String(v ?? "").replace(/_/g, " ");

export function OrderSheetViewer({ productId, initialType = "", className = "" }: {
  productId: string;
  initialType?: string;
  className?: string;
}) {
  const [type, setType] = useState(initialType);
  const q = useOrderSheet(productId, type);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => { setType(initialType); }, [productId, initialType]);

  const data = q.data;
  const activeType = type || data?.selectedType || "";

  const downloadPdf = async () => {
    if (!data?.html || pdfBusy) return;
    setPdfBusy(true);
    setErr("");
    try {
      const variant = activeType ? ` - ${choiceLabel(activeType)}` : "";
      await downloadRenderedHtmlPdf(data.html, `${data.product.label} Order Sheet${variant}.pdf`);
    } catch (e) {
      setErr(String((e as any)?.message ?? "PDF failed"));
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-2">
        {data?.typeChoices?.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={label}>Type</span>
            {data.typeChoices.map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setType(v)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  activeType === v
                    ? "bg-[var(--color-brand-indigo)] text-white"
                    : "border border-[var(--border-card)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)]"
                }`}
                title={v}
              >
                {choiceLabel(v)}
              </button>
            ))}
          </div>
        ) : null}
        <button type="button" className={`${primaryBtn} ml-auto`} disabled={!data?.html || pdfBusy} onClick={() => void downloadPdf()}>
          <Download size={13} /> {pdfBusy ? "Preparing PDF…" : "Print / PDF"}
        </button>
      </div>

      {err ? <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}
      {q.error ? (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-3 text-xs font-semibold text-rose-500">
          Could not load order sheet: {String((q.error as any)?.message ?? q.error)}
          <button type="button" className="ml-2 underline" onClick={() => q.refresh()}>Retry</button>
        </div>
      ) : null}

      {q.loading && !data ? (
        <div className={`${panel} p-10 text-center text-xs text-[var(--text-tertiary)]`}>Rendering order sheet…</div>
      ) : data?.html ? (
        <iframe
          title={`${data.product.label} order sheet`}
          srcDoc={data.html}
          sandbox="allow-same-origin"
          className="h-[72vh] w-full rounded-xl border border-[var(--border-card)] bg-white"
        />
      ) : null}
    </div>
  );
}

export default OrderSheetViewer;
