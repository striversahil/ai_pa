"use client";

// Sales Controller → Quotation template. One letterhead PER business unit: pick
// the unit (or the shared default) and the full WYSIWYG builder edits that
// design — its own logo, address, bank details and terms. A unit with no
// template of its own falls back to the shared default, so an agent always
// prints a complete sheet. Agents inherit it and cannot edit it.
import { useCallback, useEffect, useState } from "react";
import { LayoutTemplate, Pencil } from "lucide-react";
import { Button } from "@/components/ui";
import TemplateBuilder from "@/components/quote-template/TemplateBuilder";
import { fetchTemplate } from "@/core-quote/api";
import type { SalesOrganization } from "@/sales/organizations";
import type { QuoteTemplate } from "@/core-quote/types";

export function QuotationTemplateSection({ organizations = [] }: { organizations?: SalesOrganization[] }) {
  const [org, setOrg] = useState("");
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  const unit = organizations.find((o) => o.code === org) ?? null;
  const orgLabel = unit ? unit.shortName || unit.name || unit.code : "";

  const load = useCallback(async () => {
    try { setTpl((await fetchTemplate(org)).template); setError(null); }
    catch (e: any) { setError(e?.message ?? "Could not load the quotation template"); }
  }, [org]);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-4">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-[var(--color-brand-indigo)]/10 text-[var(--color-brand-indigo)]"><LayoutTemplate size={19} /></div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Quotation template</h3>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            One letterhead, table and totals design per business unit. Edit it visually; agents inherit it and can only change their own items. A unit with no design of its own uses the shared default.
          </p>
          <label className="mt-2 block">
            <span className="sr-only">Business unit</span>
            <select
              value={org}
              onChange={(e) => setOrg(e.target.value)}
              className="w-full max-w-xs rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950"
            >
              <option value="">Shared default (all units without their own)</option>
              {organizations.map((o) => (
                <option key={o.code} value={o.code}>
                  {o.shortName || o.name || o.code}{o.active ? "" : " (inactive)"}
                </option>
              ))}
            </select>
          </label>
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
      {open ? <TemplateBuilder org={org} orgLabel={orgLabel} onClose={() => { setOpen(false); void load(); }} /> : null}
    </section>
  );
}
