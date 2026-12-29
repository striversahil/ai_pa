"use client";

// ProductLinePanel.tsx — the Product Line, now mounted INSIDE the Procurement
// and Management panels (2026-12-16; was the standalone ProductLineDashboard).
//
// One editable catalogue, mode-driven:
//   mode="management" (full)     — products, vendors, rates, Sales Rate and the
//                                  change-request queue; conclude/reopen a
//                                  product, create/delete products.
//   mode="procurement" (restricted) — products (until concluded), vendors and
//                                  rates; a concluded product is read-only and
//                                  offers a change request instead.
//
// All panels still read the same KV-cached payload / catalogue; writes gate
// server-side by capability (modules/.../capability.ts).
import React, { useCallback, useMemo, useState } from "react";
import { ClipboardPaste, Download, History, MessageSquareCode, Package, Plus, RefreshCw, Users, Wallet, X } from "lucide-react";
import { useAuth } from "@/auth/AuthContext";
import { Modal } from "@/components/ui";
import { field, fmtINR, ghostBtn, label, panel, primaryBtn } from "../product-line-dashboard/helpers";
import { downloadKypSchema, productLineApi } from "@/product-line/api";
import { useBatches, useCatalog, usePayload, usePersistCatalogue, useProductMutations, useRateDetail, useRates } from "@/product-line/hooks";
import { BatchLogDrawer } from "./BatchLogDrawer";
import { ProductsTab } from "./ProductsTab";
import { PromptDrawer } from "./PromptDrawer";
import { RateDrawer } from "./RateDrawer";
import { RateImporter } from "./RateImporter";
import { RatesSheet } from "./RatesSheet";
import { OrderSheetsTab } from "./OrderSheetsTab";
import { RequestsTab } from "./RequestsTab";
import { SalesRateTab } from "./SalesRateTab";
import { VendorsTab } from "./VendorsTab";
import type { KypProduct } from "@/product-line/types";

type BaseTab = "products" | "vendors" | "rates";
type Tab = BaseTab | "order-sheets" | "sales-rate" | "requests";
type Overlay = "prompt" | "import" | "batches" | null;

export default function ProductLinePanel({ mode }: { mode: "management" | "procurement" }) {
  const { me } = useAuth();
  const scopes = me?.scopes ?? [];
  // Capability mirrors the server (automations/product-line/capability.ts).
  const isFull = !!me?.isAdmin || mode === "management" || scopes.includes("product-line") || scopes.includes("enquiry-management");
  const canEdit = isFull || scopes.includes("procurement");

  const payload = usePayload();
  const catalog = useCatalog();
  const mut = useProductMutations(catalog, payload);
  usePersistCatalogue(catalog.data, payload.data);
  const rates = useRates();
  const batches = useBatches();
  const [tab, setTab] = useState<Tab>("products");
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [rateId, setRateId] = useState<string | null>(null);
  const [newRate, setNewRate] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [requestFor, setRequestFor] = useState<KypProduct | null>(null);
  const [requestNote, setRequestNote] = useState("");
  const [requestBusy, setRequestBusy] = useState(false);
  const [requestErr, setRequestErr] = useState<string | null>(null);

  const detail = useRateDetail(rateId);

  const refreshAll = useCallback(() => {
    payload.refresh();
    catalog.refresh();
    rates.refresh();
    batches.refresh();
  }, [payload, catalog, rates, batches]);

  const openOverlay = (next: Overlay) => { setRateId(null); setNewRate(false); setOverlay(next); };
  const openRate = (id: string) => { setOverlay(null); setNewRate(false); setRateId(id); };
  const openNewRate = () => { setOverlay(null); setRateId(null); setNewRate(true); setTab("rates"); };

  const onExport = async () => {
    setExporting(true); setToast(null);
    try { const name = await downloadKypSchema(); setToast(`Downloaded ${name}`); }
    catch (e) { setToast(String((e as any)?.message ?? "export failed")); }
    finally { setExporting(false); }
  };

  const products = catalog.products ?? [];
  const stats = useMemo(() => ({
    products: products.length,
    specs: products.reduce((n, p) => n + Object.keys(p.props).length, 0),
    required: products.reduce((n, p) => n + p.required.length, 0),
    vendors: payload.data?.vendors?.length ?? 0,
    rates: payload.data?.rateTotal ?? 0,
  }), [products, payload.data]);

  const tabs = useMemo<Array<{ key: Tab; label: string; count?: number }>>(() => {
    const out: Array<{ key: Tab; label: string; count?: number }> = [
      { key: "products", label: "Products", count: stats.products },
      { key: "vendors", label: "Vendors", count: stats.vendors },
      { key: "rates", label: "Vendor rates", count: stats.rates },
      { key: "order-sheets", label: "Order sheets", count: products.filter((p) => p.orderSheetEnabled).length },
    ];
    if (isFull) out.push({ key: "sales-rate", label: "Sales Rate" });
    out.push({ key: "requests", label: "Requests" });
    return out;
  }, [stats, isFull, products]);

  const raiseRequest = async () => {
    if (!requestFor || !requestNote.trim()) { setRequestErr("Describe the change you need."); return; }
    setRequestBusy(true); setRequestErr(null);
    try {
      await productLineApi.createRequest({
        kind: "modify_spec", productId: requestFor.id, productName: requestFor.label, note: requestNote.trim(),
      });
      setRequestFor(null); setRequestNote(""); setTab("requests");
      setToast("Request sent to management.");
    } catch (e) { setRequestErr(String((e as any)?.message ?? "Request failed")); }
    finally { setRequestBusy(false); }
  };

  const onConclude = useCallback(async (product: KypProduct, concluded: boolean) => {
    try { await mut.concludeProduct(product.id, concluded); onConcludeDone(product, concluded); }
    catch (e) { setToast(String((e as any)?.message ?? "Could not save")); }
  }, [mut]);
  function onConcludeDone(product: KypProduct, concluded: boolean) {
    setToast(`${product.label} ${concluded ? "concluded" : "reopened"}.`);
  }

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {isFull
              ? "Full catalogue control: products, specs, vendors, rates, Sales Rate and change requests."
              : "Products, specs, vendors and rates. A concluded product is frozen — raise a change request instead."}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-1.5 md:ml-auto md:w-auto md:justify-end">
          {canEdit ? (
            <button type="button" className={primaryBtn} onClick={openNewRate}><Plus size={13} /> New rate</button>
          ) : null}
          <span className="mx-0.5 h-5 w-px bg-[var(--border-card)]" aria-hidden />
          <button type="button" className={ghostBtn} onClick={() => openOverlay("batches")} title="Every bulk paste, with the option to undo it">
            <History size={13} /> Batch log
            {batches.batches.length ? <span className="ml-0.5 px-1 rounded bg-[var(--bg-input)] text-[9.5px] font-bold tabular-nums">{batches.batches.length}</span> : null}
          </button>
          <button type="button" className={ghostBtn} onClick={() => void onExport()} disabled={exporting} title="Download the KYP JSON built from this catalogue">
            <Download size={13} /> {exporting ? "Building…" : "KYP JSON"}
          </button>
          <button type="button" className={ghostBtn} onClick={() => openOverlay("prompt")} title="Prompt for a chat agent that turns vendor sheets into typed rates">
            <MessageSquareCode size={13} /> Copy prompt
          </button>
          {canEdit ? (
            <button type="button" className={ghostBtn} onClick={() => openOverlay("import")} title="Paste the agent's JSON and review it before it lands">
              <ClipboardPaste size={13} /> Paste AI rates
            </button>
          ) : null}
          <span className="mx-0.5 h-5 w-px bg-[var(--border-card)]" aria-hidden />
          <button type="button" onClick={refreshAll} title="Reload catalogue, quotes and batches" aria-label="Refresh"
            className="inline-flex items-center justify-center h-8 w-8 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] text-[var(--text-secondary)] hover:bg-[var(--bg-input)]">
            <RefreshCw size={13} />
          </button>
        </div>
      </header>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
        {[
          { icon: Package, label: "Products", value: stats.products, hint: `${stats.specs} specs` },
          { icon: Package, label: "Required specs", value: stats.required, hint: "across the catalogue" },
          { icon: Users, label: "Vendors", value: stats.vendors, hint: "supplier master" },
          { icon: Wallet, label: "Vendor rates", value: stats.rates, hint: "quotes on file" },
          { icon: Wallet, label: "Bulk pastes", value: batches.batches.length, hint: "traceable batches" },
        ].map(({ icon: Icon, label: lbl, value, hint }) => (
          <div key={lbl} className={`${panel} px-3 py-2.5`}>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--text-tertiary)]"><Icon size={11} /> {lbl}</div>
            <div className="text-lg font-extrabold tabular-nums text-[var(--text-primary)]">{value == null ? fmtINR(null) : Number(value).toLocaleString("en-IN")}</div>
            <div className="text-[10px] text-[var(--text-tertiary)]">{hint}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--border-card)] md:flex-wrap">
        {tabs.map((t) => (
          <button key={t.key} type="button" onClick={() => setTab(t.key)}
            className={`min-h-11 shrink-0 border-b-2 -mb-px px-3 py-2 text-xs font-bold transition-colors md:min-h-0 ${tab === t.key ? "border-brand-indigo text-[var(--text-primary)]" : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"}`}>
            {t.label}
            {t.count ? <span className="ml-1.5 text-[10px] text-[var(--text-tertiary)]">{t.count.toLocaleString("en-IN")}</span> : null}
          </button>
        ))}
        {toast ? <span className="w-full pb-1 text-[11px] font-semibold text-[var(--text-tertiary)] md:ml-auto md:w-auto">{toast}</span> : null}
      </div>

      {tab === "products" ? (
        <ProductsTab
          payload={payload.data}
          catalog={catalog.data}
          loading={payload.loading && catalog.loading}
          canEdit={canEdit}
          isFull={isFull}
          mut={mut}
          onChanged={refreshAll}
          onExport={() => void onExport()}
          exporting={exporting}
          onConclude={isFull ? (p, c) => void onConclude(p, c) : undefined}
          onRequest={!isFull ? (p) => { setRequestErr(null); setRequestNote(""); setRequestFor(p); } : undefined}
        />
      ) : null}

      {tab === "vendors" ? (
        <VendorsTab vendors={payload.data?.vendors ?? []} loading={payload.loading} canEdit={canEdit} onChanged={refreshAll} />
      ) : null}

      {tab === "rates" ? (
        <RatesSheet rates={rates} catalog={catalog.data} payload={payload.data} vendors={payload.data?.vendors ?? []} canEdit={canEdit} onOpen={openRate} />
      ) : null}

      {tab === "order-sheets" ? (
        <OrderSheetsTab catalog={catalog.data} mut={mut} canEdit={canEdit} />
      ) : null}
      {tab === "sales-rate" && isFull ? <SalesRateTab catalog={catalog.data} products={products} /> : null}
      {tab === "requests" ? <RequestsTab isFull={isFull} products={products} /> : null}

      {overlay === "prompt" ? (
        <PromptDrawer canEdit={canEdit} onClose={() => setOverlay(null)} onExport={() => void onExport()} onImport={() => openOverlay("import")} />
      ) : null}
      {overlay === "import" ? (
        <RateImporter vendors={payload.data?.vendors ?? []} onClose={() => setOverlay(null)} onChanged={refreshAll} onCopyPrompt={() => openOverlay("prompt")} onOpenBatches={() => openOverlay("batches")} />
      ) : null}
      {overlay === "batches" ? (
        <BatchLogDrawer canEdit={canEdit} onClose={() => setOverlay(null)} onChanged={refreshAll} onViewRates={(batchId) => { setOverlay(null); setTab("rates"); rates.patchAndRun({ batchId }); }} />
      ) : null}
      {rateId || newRate ? (
        <RateDrawer
          rateId={newRate ? null : rateId}
          rate={detail.data?.rate ?? null}
          product={detail.data?.product ?? null}
          products={products}
          vendors={payload.data?.vendors ?? []}
          loading={!newRate && detail.loading}
          canEdit={canEdit}
          onClose={() => { setRateId(null); setNewRate(false); }}
          onChanged={refreshAll}
        />
      ) : null}

      {requestFor ? (
        <Modal title={`Request a change · ${requestFor.label}`} subtitle="Management reviews your request and approves or rejects it." onClose={() => setRequestFor(null)}>
          <div className="space-y-3">
            <div>
              <span className={label}>What do you need changed?</span>
              <textarea className={`${field} h-28`} value={requestNote} onChange={(e) => setRequestNote(e.target.value)} autoFocus placeholder="e.g. add a spec / correct the material / add this product…" />
            </div>
            {requestErr ? <div className="text-xs font-semibold text-[var(--color-danger)]">{requestErr}</div> : null}
            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" className={`${ghostBtn} w-full sm:w-auto`} onClick={() => setRequestFor(null)}><X size={13} /> Cancel</button>
              <button type="button" className={`${primaryBtn} w-full sm:w-auto`} disabled={requestBusy} onClick={() => void raiseRequest()}>Send to management</button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
