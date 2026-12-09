"use client";

// Sales Controller → Quotation template. The card is deliberately small: the
// full WYSIWYG editor opens in TemplateBuilder, which owns loading/saving and
// the live preview. Agents inherit this ONE design; they cannot edit it.
import { useCallback, useEffect, useState } from "react";
import { LayoutTemplate, Pencil } from "lucide-react";
import { Button } from "@/components/ui";
import TemplateBuilder from "@/components/quote-template/TemplateBuilder";
import { fetchTemplate } from "@/core-quote/api";
import type { QuoteTemplate } from "@/core-quote/types";

export function QuotationTemplateSection() {
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(async () => {
    try { setTpl((await fetchTemplate()).template); setError(null); }
    catch (e: any) { setError(e?.message ?? "Could not load the quotation template"); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-indigo)]/10 text-[var(--color-brand-indigo)]"><LayoutTemplate size={19} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Quotation template</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">One letterhead, table and totals design for every quotation. Edit it visually; agents inherit it and can only change their own items.</p>
          {tpl ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="rounded-md bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{tpl.companyName || "Company name not set"}</span>
              <span className="rounded-md bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{tpl.design.paper.size} · {tpl.design.paper.orientation}</span>
              <span className="rounded-md bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">{tpl.design.table.columns.filter((c) => c.visible).length} columns</span>
              <span className="rounded-md bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">GST {tpl.gstMode === "inclusive" ? "included" : "extra"}</span>
            </div>
          ) : null}
          {tpl?.updatedAt ? <p className="mt-1.5 text-[10px] text-[var(--text-tertiary)]">Last saved {new Date(tpl.updatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{tpl.updatedBy ? ` by ${tpl.updatedBy}` : ""}</p> : null}
          {error ? <p className="mt-1.5 text-[10px] font-semibold text-rose-600">{error}</p> : null}
        </div>
        <Button size="sm" variant="primary" icon={<Pencil size={13} />} disabled={!tpl} onClick={() => setOpen(true)}>Edit Template</Button>
      </div>
      {open ? <TemplateBuilder onClose={() => { setOpen(false); void load(); }} /> : null}
    </section>
  );
}