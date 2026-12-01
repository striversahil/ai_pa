"use client";

// MovementDrawer.tsx — post one dated movement with 1..N variant lines.
// Kinds: opening/purchase-in/return-in (+), sales-out/scrap-out (−), transfer
// (two legs, needs a destination), adjustment (approval-gated, no balance yet).
import React from "react";
import { Plus, Trash2 } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { field, ghostBtn, iconBtn, label, primaryBtn } from "@/components/ui/tokens";
import { stockApi } from "@/stock/api";
import { MOVEMENT_LABEL, trimNum } from "@/stock/format";
import { MOVEMENT_KINDS, type CatalogProduct, type MovementKind, type StockCatalog, type StockLine, type StockLocationSummary } from "@/stock/types";
import { ErrorLine } from "./shared";
import { seedSpecs, SpecFields, specsToValues, type SpecDraft } from "./SpecFields";

interface Line { key: string; itemId: string; productItemId: string; specs: SpecDraft; qty: string; rate: string; unit: string }
const newLine = (item?: StockLine): Line => ({
  key: Math.random().toString(36).slice(2),
  itemId: item?.id ?? "",
  productItemId: item?.productItemId ?? "",
  specs: item ? Object.fromEntries(Object.entries(item.attrValues ?? {}).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")])) : {},
  qty: "", rate: "", unit: item?.unit ?? "",
});

export function MovementDrawer({
  catalog, locations, preset, onClose, onSaved,
}: {
  catalog: StockCatalog | null;
  locations: StockLocationSummary[];
  preset?: StockLine | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const active = locations.filter((l) => l.active !== false);
  const [kind, setKind] = React.useState<MovementKind>("opening");
  const [day, setDay] = React.useState(today);
  const [locationId, setLocationId] = React.useState(active[0]?.id ?? "");
  const [toLocationId, setToLocationId] = React.useState("");
  const [refType, setRefType] = React.useState("");
  const [refId, setRefId] = React.useState("");
  const [batchNo, setBatchNo] = React.useState("");
  const [note, setNote] = React.useState("");
  const [lines, setLines] = React.useState<Line[]>([newLine(preset ?? undefined)]);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  const products = catalog?.products ?? [];
  const productOf = (id: string): CatalogProduct | null => products.find((p) => p.id === id) ?? null;
  const patch = (i: number, p: Partial<Line>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const needTwo = kind === "transfer";
  const pending = kind === "adjustment";

  const submit = async () => {
    setBusy(true); setErr("");
    try {
      const body = {
        kind, day,
        locationId: locationId || undefined,
        toLocationId: needTwo ? toLocationId : undefined,
        refType: refType || undefined, refId: refId || undefined,
        batchNo: batchNo || undefined, note: note || undefined,
        lines: lines.map((l) => l.itemId
          ? { itemId: l.itemId, qty: Number(l.qty) || 0, rate: Number(l.rate) || 0, unit: l.unit || undefined }
          : { productItemId: l.productItemId, attrValues: specsToValues(productOf(l.productItemId), l.specs), qty: Number(l.qty) || 0, rate: Number(l.rate) || 0, unit: l.unit || undefined }),
      };
      await stockApi.postMovements(body);
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(String(e?.message ?? "posting failed"));
    } finally { setBusy(false); }
  };

  const valid = lines.every((l) => (l.itemId || l.productItemId) && Number(l.qty) !== 0) && day && (!needTwo || (toLocationId && toLocationId !== locationId));

  return (
    <Drawer title="Post movement" subtitle={pending ? "Adjustments wait for approval before touching stock." : "Stock changes the moment this is saved."} onClose={onClose} width="max-w-3xl">
      <div className="space-y-3">
        <ErrorLine>{err}</ErrorLine>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div><span className={label}>Kind</span>
            <select className={field} value={kind} onChange={(e) => setKind(e.target.value as MovementKind)}>
              {MOVEMENT_KINDS.map((k) => <option key={k} value={k}>{MOVEMENT_LABEL[k]}</option>)}
            </select>
          </div>
          <div><span className={label}>Day</span><input type="date" className={field} value={day} onChange={(e) => setDay(e.target.value)} /></div>
          <div><span className={label}>Location</span>
            <select className={field} value={locationId} onChange={(e) => setLocationId(e.target.value)}>
              <option value="">— default —</option>
              {active.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </div>
          {needTwo ? (
            <div><span className={label}>To location</span>
              <select className={field} value={toLocationId} onChange={(e) => setToLocationId(e.target.value)}>
                <option value="">— pick —</option>
                {active.filter((l) => l.id !== locationId).map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
          ) : (
            <div><span className={label}>Batch / lot</span><input className={field} value={batchNo} onChange={(e) => setBatchNo(e.target.value)} /></div>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div><span className={label}>Ref type</span><input className={field} placeholder="PO / SO / GRN" value={refType} onChange={(e) => setRefType(e.target.value)} /></div>
          <div><span className={label}>Ref no.</span><input className={field} value={refId} onChange={(e) => setRefId(e.target.value)} /></div>
          <div><span className={label}>Note</span><input className={field} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-card)] pt-3">
          <span className={label}>Lines</span>
          {preset ? <span className="text-[10px] text-[var(--text-tertiary)]">Preset: {preset.sku}</span> : (
            <button type="button" className={ghostBtn} onClick={() => setLines((ls) => [...ls, newLine()])}><Plus size={12} /> Add line</button>
          )}
        </div>

        {lines.map((l, i) => {
          const product = productOf(l.productItemId);
          return (
            <div key={l.key} className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
              {l.itemId ? (
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[11px] font-bold text-[var(--color-brand-indigo)]">{preset?.sku ?? l.itemId}</span>
                  <span className="text-[11px] text-[var(--text-secondary)]">{preset?.productName} {preset?.specLabel ? "· " + preset.specLabel : ""}</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <div className="col-span-2">
                    <SearchSelect
                      options={products.map((p) => ({ value: p.id, label: p.label, hint: p.category }))}
                      value={l.productItemId}
                      onChange={(id) => patch(i, { productItemId: id, specs: seedSpecs(productOf(id)), unit: "" })}
                      placeholder="Pick a product variant…"
                    />
                  </div>
                  <div className="col-span-2">
                    <SpecFields product={product} values={l.specs} onChange={(v) => patch(i, { specs: v })} />
                  </div>
                </div>
              )}
              <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
                <div><span className={label}>Qty</span><input className={field} inputMode="decimal" value={l.qty} onChange={(e) => patch(i, { qty: e.target.value })} placeholder={kind === "adjustment" ? "+/- signed" : "qty"} /></div>
                <div><span className={label}>Rate / unit</span><input className={field} inputMode="decimal" value={l.rate} onChange={(e) => patch(i, { rate: e.target.value })} /></div>
                <div><span className={label}>Unit</span><input className={field} value={l.unit} onChange={(e) => patch(i, { unit: e.target.value })} placeholder="catalog default" /></div>
                {!preset && lines.length > 1 ? (
                  <button type="button" className={iconBtn} title="Remove line" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}><Trash2 size={13} /></button>
                ) : <span />}
              </div>
            </div>
          );
        })}

        <div className="flex items-center justify-between border-t border-[var(--border-card)] pt-3">
          <span className="text-[10px] text-[var(--text-tertiary)]">Signed quantity is derived from the kind; transfers move stock between two locations in one posting.</span>
          <div className="flex gap-2">
            <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
            <button type="button" className={primaryBtn} disabled={busy || !valid} onClick={submit}>
              {busy ? "Posting…" : pending ? "Submit for approval" : "Post movement"}
            </button>
          </div>
        </div>
        <div className="text-[10px] text-[var(--text-tertiary)]">Lines: {lines.length} · total qty {trimNum(lines.reduce((n, l) => n + Math.abs(Number(l.qty) || 0), 0))}</div>
      </div>
    </Drawer>
  );
}
