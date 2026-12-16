"use client";

// Edit Template — the full-screen WYSIWYG quotation designer. Left section
// nav, middle controls, right paginated preview. The preview and the printed
// document are the SAME renderer (core-quote/render.ts), fed by realistic
// sample data so layout decisions are visible before Save.
import React, { useCallback, useEffect, useState } from "react";
import { FileText, LayoutTemplate, PanelTop, ReceiptText, RefreshCw, Save, Sigma, Table2 } from "lucide-react";
import Modal from "@/components/Modal";
import { Button, ConfirmDialog, ErrorState, SkeletonCard } from "@/components/ui";
import { fetchTemplate, saveTemplate } from "@/core-quote/api";
import { cloneTemplate, withLegacyAliases } from "@/core-quote/template";
import type { QuoteTemplate } from "@/core-quote/types";
import GeneralSection from "./GeneralSection";
import HeaderFooterSection from "./HeaderFooterSection";
import TransactionSection from "./TransactionSection";
import TableSection from "./TableSection";
import TotalsSection from "./TotalsSection";
import OtherSection from "./OtherSection";
import TemplatePreview from "./TemplatePreview";
import LabelsPanel from "./LabelsPanel";
import { Segmented } from "./controls";
import { TAB_LABELS, type BuilderTab } from "./builder-types";

const ICONS: Record<BuilderTab, React.ReactNode> = {
  general: <LayoutTemplate size={14} />,
  header: <PanelTop size={14} />,
  transaction: <ReceiptText size={14} />,
  table: <Table2 size={14} />,
  totals: <Sigma size={14} />,
  other: <FileText size={14} />,
};

export default function TemplateBuilder({ onClose, org = "", orgLabel = "" }: {
  onClose: () => void;
  /** The business unit whose template is edited ('' = the shared default). */
  org?: string;
  /** Its label, shown in the title so the head knows which letterhead this is. */
  orgLabel?: string;
}) {
  const title = orgLabel ? `Edit Template · ${orgLabel}` : "Edit Template";
  const [tpl, setTpl] = useState<QuoteTemplate | null>(null);
  const [tab, setTab] = useState<BuilderTab>("general");
  const [view, setView] = useState<"layout" | "labels">("layout");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [confirmClose, setConfirmClose] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { const r = await fetchTemplate(org); setTpl(r.template); setDirty(false); setNote(null); }
    catch (e: any) { setError(e?.message ?? "Could not load the quotation template."); }
    finally { setLoading(false); }
  }, [org]);
  useEffect(() => { void load(); }, [load]);

  const update = useCallback((mutate: (draft: QuoteTemplate["design"]) => void) => {
    setTpl((prev) => {
      if (!prev) return prev;
      const next = cloneTemplate(prev);
      mutate(next.design);
      return next;
    });
    setDirty(true); setNote(null);
  }, []);

  const patchTemplate = useCallback((patch: Partial<QuoteTemplate>) => {
    setTpl((prev) => (prev ? { ...prev, ...patch } : prev));
    setDirty(true); setNote(null);
  }, []);

  const save = async () => {
    if (!tpl || saving) return;
    setSaving(true); setError(null);
    try {
      const r = await saveTemplate(withLegacyAliases(tpl), org);
      setTpl(r.template); setDirty(false); setNote("Saved — the next preview, every quotation and every print use this design.");
      setNonce((n) => n + 1);
    } catch (e: any) { setError(e?.message ?? "Could not save the template."); }
    finally { setSaving(false); }
  };

  /** Column dividers dragged in the live preview write their widths back into
   *  the visible columns, in print order, keeping every hidden column as it is. */
  const setColumnWidths = useCallback((widths: number[]) => {
    setTpl((prev) => {
      if (!prev) return prev;
      const next = cloneTemplate(prev);
      const visible = next.design.table.columns.filter((c) => c.visible);
      if (visible.length !== widths.length) return prev;
      visible.forEach((c, i) => { c.width = widths[i]; });
      return next;
    });
    setDirty(true); setNote(null);
  }, []);

  const requestClose = () => { if (dirty) setConfirmClose(true); else onClose(); };

  if (loading) return <Modal full title={title} onClose={onClose} bodyClassName="min-h-0 flex-1 overflow-y-auto p-5"><SkeletonCard /><SkeletonCard /></Modal>;
  if (!tpl) return <Modal full title={title} onClose={onClose} bodyClassName="min-h-0 flex-1 overflow-y-auto p-5"><ErrorState message={error || "Template unavailable."} onRetry={() => void load()} /></Modal>;

  const active = TAB_LABELS.find((t) => t.key === tab)!;
  return (
    <Modal
      full
      title={title}
      subtitle="One design for every quotation of this business unit — preview and print share the same renderer."
      onClose={requestClose}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden p-0"
      headerRight={<>
        <Button size="sm" variant="secondary" icon={<RefreshCw size={13} />} onClick={() => { setNonce((n) => n + 1); setNote(null); }}>Refresh Preview</Button>
        <Button size="sm" variant="primary" icon={<Save size={13} />} disabled={!dirty || saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
      </>}
    >
      {/* The shell never scrolls as a whole: on desktop each pane owns its own
          scroll area (nav, controls, preview) so the Save bar and the other two
          panes stay in view; below lg the panes stack and the sheet scrolls. */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:grid lg:grid-cols-[196px_minmax(340px,420px)_minmax(0,1fr)] lg:overflow-hidden">
        <nav className="flex flex-shrink-0 gap-1 overflow-x-auto border-b border-[var(--border-card)] bg-[var(--bg-card)] p-2 lg:min-h-0 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:border-b-0 lg:border-r">
          {TAB_LABELS.map((t) => (
            <button key={t.key} type="button" onClick={() => setTab(t.key)} className={`flex min-w-[132px] items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors lg:min-w-0 ${tab === t.key ? "bg-[var(--color-brand-indigo)] text-white" : "text-[var(--text-secondary)] hover:bg-[var(--surface-soft)]"}`}>
              <span className={tab === t.key ? "text-white/80" : "text-[var(--text-tertiary)]"}>{ICONS[t.key]}</span>
              <span className="min-w-0"><span className="block truncate text-[11px] font-bold">{t.label}</span><span className={`block truncate text-[9px] ${tab === t.key ? "text-white/70" : "text-[var(--text-tertiary)]"}`}>{t.hint}</span></span>
            </button>
          ))}
          <div className="mt-auto hidden px-2 py-3 text-[10px] leading-relaxed text-[var(--text-tertiary)] lg:block">Changes apply to every new and existing quotation. Agents cannot change this design.</div>
        </nav>

        <section className="flex min-h-0 flex-shrink-0 flex-col overflow-hidden border-b border-[var(--border-card)] lg:h-full lg:border-b-0 lg:border-r">
          <div className="flex-shrink-0 border-b border-[var(--border-card)] bg-[var(--bg-card)] px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[var(--text-primary)]">{active.label}</span>
              <span className="text-[10px] text-[var(--text-tertiary)]">{dirty ? "Unsaved changes" : tpl.updatedAt ? "Saved" : "Default"}</span>
            </div>
            <div className="mt-2"><Segmented<"layout" | "labels"> size="xs" value={view} onChange={setView} options={[{ value: "layout", label: "Layout" }, { value: "labels", label: "Labels" }]} /></div>
          </div>
          <div className="max-h-[60vh] min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 lg:max-h-none">
            {error ? <div className="mb-2"><ErrorState message={error} onRetry={() => void load()} /></div> : null}
            {note ? <p className="mb-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-2 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">{note}</p> : null}
            {view === "labels" ? <LabelsPanel tab={tab} design={tpl.design} update={update} /> : null}
            {view === "layout" && tab === "general" ? <GeneralSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
            {view === "layout" && tab === "header" ? <HeaderFooterSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
            {view === "layout" && tab === "transaction" ? <TransactionSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
            {view === "layout" && tab === "table" ? <TableSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
            {view === "layout" && tab === "totals" ? <TotalsSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
            {view === "layout" && tab === "other" ? <OtherSection design={tpl.design} update={update} template={tpl} patchTemplate={patchTemplate} /> : null}
          </div>
        </section>

        <div className="flex min-h-0 flex-col lg:h-full lg:overflow-hidden">
          <TemplatePreview template={tpl} nonce={nonce} onColumnWidths={setColumnWidths} />
        </div>
      </div>

      <ConfirmDialog
        open={confirmClose}
        title="Discard unsaved template changes?"
        message="Your design edits will be lost. The saved template is unchanged."
        confirmLabel="Discard and close"
        danger
        onCancel={() => setConfirmClose(false)}
        onConfirm={() => { setConfirmClose(false); onClose(); }}
      />
    </Modal>
  );
}