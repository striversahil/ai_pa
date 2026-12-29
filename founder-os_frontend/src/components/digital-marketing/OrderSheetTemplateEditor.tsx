"use client";

// OrderSheetTemplateEditor.tsx — base Product Order Sheet HTML/CSS template
// under Digital Marketing → Product Database. Edit, preview against a real
// catalogue product, save or reset to the built-in reference layout.
import React, { useEffect, useState } from "react";
import { Eye, RotateCcw, Save } from "lucide-react";
import { field, ghostBtn, label, panel, primaryBtn } from "@/components/ui/tokens";
import {
  previewOrderSheetTemplate,
  resetOrderSheetTemplate,
  saveOrderSheetTemplate,
} from "@/digital-marketing/api";
import { useOrderSheetTemplate } from "@/digital-marketing/hooks";
import type { DmProductDatabaseProduct, OrderSheetTemplatePreview } from "@/digital-marketing/types";

const PLACEHOLDERS = ["{{logo_url}}", "{{product_name}}", "{{product_key}}", "{{category}}", "{{variant_tabs}}", "{{variant_label}}", "{{diagram_html}}", "{{photo_html}}", "{{video_html}}", "{{custom_html}}", "{{spec_rows_html}}", "{{contact_footer}}"];

export function OrderSheetTemplateEditor({ products }: { products: DmProductDatabaseProduct[] }) {
  const tpl = useOrderSheetTemplate();
  const [draft, setDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [productId, setProductId] = useState("");
  const [preview, setPreview] = useState<OrderSheetTemplatePreview | null>(null);
  const [busy, setBusy] = useState<"save" | "preview" | "reset" | "">("");
  const [err, setErr] = useState("");

  useEffect(() => {
    if (tpl.data && !dirty) setDraft(tpl.data.template);
  }, [tpl.data, dirty]);
  useEffect(() => {
    if (!productId && products.length) setProductId(products[0].id);
  }, [productId, products]);

  const runPreview = async () => {
    if (!productId) return;
    setBusy("preview"); setErr("");
    try {
      setPreview(await previewOrderSheetTemplate({ template: draft, productId }));
    } catch (e) { setErr(String((e as any)?.message ?? "Preview failed")); }
    finally { setBusy(""); }
  };

  const save = async () => {
    setBusy("save"); setErr("");
    try {
      const out = await saveOrderSheetTemplate(draft);
      setDraft(out.template); setDirty(false); tpl.refresh();
    } catch (e) { setErr(String((e as any)?.message ?? "Save failed")); }
    finally { setBusy(""); }
  };

  const reset = async () => {
    setBusy("reset"); setErr("");
    try {
      const out = await resetOrderSheetTemplate();
      setDraft(out.template); setDirty(false); setPreview(null); tpl.refresh();
    } catch (e) { setErr(String((e as any)?.message ?? "Reset failed")); }
    finally { setBusy(""); }
  };

  return (
    <div className={`${panel} space-y-3 p-3`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-[var(--text-primary)]">Order sheet base template</h3>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            HTML/CSS used by Product Line → Order sheets and Sales → Products. Scripts are stripped; product data, type media and resolved required specs are injected server-side.
          </p>
        </div>
        <span className="text-[10px] font-semibold text-[var(--text-tertiary)]">
          {tpl.data?.isDefault ? "Built-in default" : `Custom${tpl.data?.updatedBy ? ` · ${tpl.data.updatedBy}` : ""}`}
        </span>
      </div>

      <div className="rounded-xl border border-dashed border-[var(--border-card)] bg-[var(--bg-input)] p-2.5 text-[10px] leading-relaxed text-[var(--text-secondary)]">
        <span className="font-bold text-[var(--text-primary)]">Placeholders:</span>{" "}
        {PLACEHOLDERS.map((p) => <code key={p} className="mr-1 rounded bg-[var(--bg-card)] px-1 py-0.5 font-mono text-[10px]">{p}</code>)}
        <p className="mt-1">Keep <code className="font-mono">.sheet</code> around the page for exact A4 PDF export.</p>
      </div>

      {tpl.error ? <div className="text-xs font-semibold text-[var(--color-danger)]">Could not load template: {String((tpl.error as any)?.message ?? tpl.error)}</div> : null}

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-full sm:w-64">
          <span className={label}>Preview product</span>
          <select className={field} value={productId} onChange={(e) => setProductId(e.target.value)}>
            {products.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </div>
        <button type="button" className={ghostBtn} disabled={busy !== "" || !productId} onClick={() => void runPreview()}>
          <Eye size={13} /> {busy === "preview" ? "Rendering…" : "Preview template"}
        </button>
        <button type="button" className={primaryBtn} disabled={busy !== "" || !dirty || !draft.trim()} onClick={() => void save()}>
          <Save size={13} /> {busy === "save" ? "Saving…" : "Save template"}
        </button>
        <button type="button" className={ghostBtn} disabled={busy !== ""} onClick={() => void reset()} title="Restore the built-in order sheet template">
          <RotateCcw size={13} /> {busy === "reset" ? "Resetting…" : "Reset default"}
        </button>
      </div>

      {err ? <div className="rounded-xl bg-[var(--bg-input)] px-3 py-2 text-xs font-semibold text-[var(--color-danger)]">{err}</div> : null}

      <textarea
        className={`${field} h-72 w-full font-mono text-[11px] leading-relaxed`}
        value={draft}
        onChange={(e) => { setDraft(e.target.value); setDirty(true); }}
        spellCheck={false}
        aria-label="Order sheet HTML/CSS template"
      />

      {preview ? (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className={label}>Template preview</span>
            <span className="text-[10px] text-[var(--text-tertiary)]">Variant: {preview.selectedType || "General"}</span>
            <button type="button" className="ml-auto text-[11px] font-semibold text-[var(--text-tertiary)] underline" onClick={() => setPreview(null)}>Close preview</button>
          </div>
          <iframe
            title="Order sheet template preview"
            srcDoc={preview.html}
            sandbox="allow-same-origin"
            className="h-[70vh] w-full rounded-xl border border-[var(--border-card)] bg-white"
          />
        </div>
      ) : null}
    </div>
  );
}
