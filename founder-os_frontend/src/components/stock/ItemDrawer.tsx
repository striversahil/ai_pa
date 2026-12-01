"use client";

// ItemDrawer.tsx — create a Product Line variant, or inspect/repair one.
// Variant identity is (productItemId, canonical specs): specs and unit lock
// the moment a movement exists, because the ledger points at that identity.
import React from "react";
import { ArrowRightLeft, Lock } from "lucide-react";
import { Drawer } from "@/components/ui/Drawer";
import { SearchSelect } from "@/components/ui/SearchSelect";
import { field, ghostBtn, label, primaryBtn } from "@/components/ui/tokens";
import { stockApi } from "@/stock/api";
import { useStockItem } from "@/stock/hooks";
import { money, fmtQty, MOVEMENT_LABEL, statusClass } from "@/stock/format";
import type { CatalogProduct, StockCatalog, StockLine } from "@/stock/types";
import { ErrorLine, Pill } from "./shared";
import { seedSpecs, SpecFields, specsToValues, type SpecDraft } from "./SpecFields";

const NUM_FIELDS: { key: keyof Draft; label: string; hint?: string }[] = [
  { key: "reorderLevel", label: "Reorder at" },
  { key: "maxLevel", label: "Fill to (max)" },
  { key: "minLevel", label: "Min level" },
  { key: "leadTimeDays", label: "Lead days" },
  { key: "safetyFactor", label: "Safety factor" },
  { key: "moq", label: "MOQ" },
  { key: "avgDailyConsumption", label: "Avg/day" },
  { key: "purchaseRate", label: "Purchase rate" },
  { key: "saleRate", label: "Sale rate" },
];

interface Draft {
  productItemId: string; unit: string; attrValues: SpecDraft;
  reorderLevel: string; maxLevel: string; minLevel: string; leadTimeDays: string;
  safetyFactor: string; moq: string; avgDailyConsumption: string;
  purchaseRate: string; saleRate: string; supplier: string; barcode: string; brand: string; notes: string;
}

const emptyDraft = (productId = "", unit = "pcs"): Draft => ({
  productItemId: productId, unit, attrValues: {},
  reorderLevel: "0", maxLevel: "0", minLevel: "0", leadTimeDays: "0", safetyFactor: "0",
  moq: "0", avgDailyConsumption: "0", purchaseRate: "0", saleRate: "0",
  supplier: "", barcode: "", brand: "", notes: "",
});

const s = (n: number | null | undefined) => (Number(n) || 0) === 0 ? "0" : String(n);

function draftOf(item: StockLine): Draft {
  const vals: SpecDraft = {};
  for (const [k, v] of Object.entries(item.attrValues ?? {})) {
    vals[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
  }
  return {
    productItemId: item.productItemId, unit: item.unit, attrValues: vals,
    reorderLevel: s(item.reorderLevel), maxLevel: s(item.maxLevel), minLevel: s(item.minLevel),
    leadTimeDays: s(item.leadTimeDays), safetyFactor: s(item.safetyFactor), moq: s(item.moq),
    avgDailyConsumption: s(item.avgDailyConsumption), purchaseRate: s(item.purchaseRate),
    saleRate: s(item.saleRate), supplier: item.supplier, barcode: item.barcode,
    brand: item.brand, notes: item.notes,
  };
}

export function ItemDrawer({
  itemId, catalog, canEdit, onClose, onSaved, onMove,
}: {
  itemId: string | null;
  catalog: StockCatalog | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
  onMove: (item: StockLine) => void;
}) {
  const creating = !itemId;
  const detail = useStockItem(itemId);
  const loaded = detail.data;
  const existing = loaded?.item ?? null;
  const [draft, setDraft] = React.useState<Draft>(() => emptyDraft());
  const [seededFor, setSeededFor] = React.useState<string>("new");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  const products = catalog?.products ?? [];
  const product: CatalogProduct | null = React.useMemo(() => {
    const id = existing?.productItemId || draft.productItemId;
    return products.find((p) => p.id === id) ?? null;
  }, [products, existing?.productItemId, draft.productItemId]);

  React.useEffect(() => {
    if (creating) {
      if (seededFor !== "new") return;
      setDraft(emptyDraft());
      setSeededFor("new");
      return;
    }
    if (!existing || seededFor === existing.id) return;
    setDraft(draftOf(existing));
    setSeededFor(existing.id);
  }, [creating, existing, seededFor]);

  const locked = !!existing && (loaded?.movements.length ?? 0) > 0;
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));

  const pickProduct = (id: string) => {
    const p = products.find((x) => x.id === id) ?? null;
    setDraft((d) => ({ ...d, productItemId: id, attrValues: creating ? seedSpecs(p) : d.attrValues, unit: creating && p ? d.unit : d.unit }));
  };

  const save = async () => {
    setBusy(true); setErr("");
    try {
      const body: Record<string, unknown> = {
        productItemId: draft.productItemId,
        attrValues: specsToValues(product, draft.attrValues),
        unit: draft.unit,
        reorderLevel: Number(draft.reorderLevel) || 0,
        maxLevel: Number(draft.maxLevel) || 0,
        minLevel: Number(draft.minLevel) || 0,
        leadTimeDays: Number(draft.leadTimeDays) || 0,
        safetyFactor: Number(draft.safetyFactor) || 0,
        moq: Number(draft.moq) || 0,
        avgDailyConsumption: Number(draft.avgDailyConsumption) || 0,
        purchaseRate: Number(draft.purchaseRate) || 0,
        saleRate: Number(draft.saleRate) || 0,
        supplier: draft.supplier, barcode: draft.barcode, brand: draft.brand, notes: draft.notes,
      };
      if (creating) await stockApi.createItem(body);
      else if (itemId) await stockApi.updateItem(itemId, body);
      onSaved();
      onClose();
    } catch (e: any) {
      setErr(String(e?.message ?? "save failed"));
    } finally { setBusy(false); }
  };

  const title = creating ? "New stock variant" : existing ? existing.sku : "Stock variant";
  const subtitle = existing ? `${existing.productName}${existing.specLabel ? " · " + existing.specLabel : ""}` : "Pick a Product Line product and answer its specs";

  return (
    <Drawer title={title} subtitle={subtitle} onClose={onClose} width="max-w-3xl">
      <div className="space-y-4">
        <ErrorLine>{err}</ErrorLine>

        {existing ? (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--surface-sunken)] p-3 md:grid-cols-4">
            <div><div className={label}>On hand</div><div className="text-lg font-bold tabular-nums">{fmtQty(existing.onHand)} <span className="text-[10px] font-normal">{existing.unit}</span></div></div>
            <div><div className={label}>Reserved</div><div className="text-lg font-bold tabular-nums">{fmtQty(existing.reserved)}</div></div>
            <div><div className={label}>Available</div><div className={`text-lg font-bold tabular-nums ${existing.status === "out" ? "text-[var(--color-danger)]" : existing.status === "low" ? "text-[var(--color-warning)]" : "text-[var(--color-success)]"}`}>{fmtQty(existing.available)}</div></div>
            <div><div className={label}>Value</div><div className="text-lg font-bold tabular-nums">{money(existing.stockValue)}</div></div>
            <div className="col-span-2 md:col-span-4 flex flex-wrap items-center gap-2 text-[10px] text-[var(--text-tertiary)]">
              <span className={`rounded-md px-1.5 py-0.5 font-bold ${statusClass(existing.status)}`}>{existing.status.toUpperCase()}</span>
              <span>ABC {existing.abc}</span><span>·</span><span>avg cost {money(existing.avgCost)}</span><span>·</span>
              <span>last move {existing.lastMoveDay || "never"}</span>
              {existing.missingSpecs.length ? <Pill tone="danger">missing {existing.missingSpecs.length} spec{existing.missingSpecs.length === 1 ? "" : "s"}</Pill> : null}
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <span className={label}>Product Line product</span>
            {creating ? (
              <SearchSelect
                options={products.map((p) => ({ value: p.id, label: p.label, hint: p.category }))}
                value={draft.productItemId}
                onChange={pickProduct}
                placeholder="Search 103 products…"
                disabled={!canEdit}
              />
            ) : (
              <div className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-3 py-2 text-sm font-semibold">
                {product?.label ?? existing?.productName}
                <span className="ml-2 text-[10px] font-normal text-[var(--text-tertiary)]">{product?.category}</span>
              </div>
            )}
          </div>
          <div>
            <span className={label}>Unit of measure</span>
            <select className={field} value={draft.unit} onChange={(e) => set({ unit: e.target.value })} disabled={!canEdit || locked}>
              {(catalog?.units ?? ["pcs"]).map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
          <div>
            <span className={label}>Barcode</span>
            <input className={field} value={draft.barcode} onChange={(e) => set({ barcode: e.target.value })} disabled={!canEdit} />
          </div>
        </div>

        {locked ? (
          <div className="flex items-center gap-1.5 rounded-xl bg-[color-mix(in_srgb,var(--color-warning)_12%,transparent)] px-3 py-2 text-[11px] font-semibold text-[var(--color-warning)]">
            <Lock size={12} /> Specs and unit are locked — movements already point at this variant. Create a new variant for a different spec.
          </div>
        ) : null}

        <SpecFields
          product={product}
          values={draft.attrValues}
          onChange={(v) => set({ attrValues: v })}
          disabled={!canEdit || locked}
        />

        <div className="border-t border-[var(--border-card)] pt-3">
          <div className="mb-2 flex items-center gap-2"><span className={label}>Planning</span></div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {NUM_FIELDS.map((f) => (
              <div key={f.key}>
                <span className={label}>{f.label}</span>
                <input className={field} inputMode="decimal" value={draft[f.key] as string} onChange={(e) => set({ [f.key]: e.target.value } as Partial<Draft>)} disabled={!canEdit} />
              </div>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 border-t border-[var(--border-card)] pt-3">
          <div><span className={label}>Supplier</span><input className={field} value={draft.supplier} onChange={(e) => set({ supplier: e.target.value })} disabled={!canEdit} /></div>
          <div><span className={label}>Brand</span><input className={field} value={draft.brand} onChange={(e) => set({ brand: e.target.value })} disabled={!canEdit} /></div>
          <div className="col-span-2"><span className={label}>Notes</span><textarea className={`${field} min-h-16`} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} disabled={!canEdit} /></div>
        </div>

        {loaded?.balances.length ? (
          <div className="border-t border-[var(--border-card)] pt-3">
            <span className={label}>By location</span>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {loaded.balances.map((b) => <Pill key={b.locationId} tone="info">{b.locationName}: {fmtQty(b.qty)}</Pill>)}
            </div>
          </div>
        ) : null}

        {loaded?.reservations.length ? (
          <div className="border-t border-[var(--border-card)] pt-3">
            <span className={label}>Open reservations</span>
            <div className="mt-1 space-y-1">
              {loaded.reservations.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg bg-[var(--surface-sunken)] px-2 py-1 text-[11px]">
                  <span>{r.refType} {r.refId || "—"} · {fmtQty(r.qty)} · {r.createdBy || "—"}</span>
                  {canEdit ? (
                    <span className="flex gap-1">
                      <button type="button" className={ghostBtn} onClick={() => void stockApi.releaseReservation(r.id, "released").then(() => detail.refresh())}>Release</button>
                      <button type="button" className={ghostBtn} onClick={() => void stockApi.releaseReservation(r.id, "consumed").then(() => detail.refresh())}>Consume</button>
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {existing ? (
          <div className="border-t border-[var(--border-card)] pt-3">
            <div className="flex items-center justify-between">
              <span className={label}>Recent movements</span>
              {canEdit ? <button type="button" className={ghostBtn} onClick={() => onMove(existing)}><ArrowRightLeft size={12} /> Post movement</button> : null}
            </div>
            <div className="mt-1 max-h-48 space-y-1 overflow-auto">
              {(loaded?.movements ?? []).map((m) => (
                <div key={m.id} className="flex items-center justify-between rounded-lg px-2 py-1 text-[10.5px] odd:bg-[var(--surface-sunken)]">
                  <span className="text-[var(--text-secondary)]">{m.day} · {MOVEMENT_LABEL[m.kind]}</span>
                  <span className="font-semibold tabular-nums">{fmtQty(m.qty)} {m.uom}</span>
                  <span className="text-[var(--text-tertiary)]">{m.locationName || m.locationId} · {m.createdBy || "—"}</span>
                </div>
              ))}
              {!(loaded?.movements ?? []).length ? <div className="text-[11px] text-[var(--text-tertiary)]">No movements yet.</div> : null}
            </div>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-card)] pt-3">
          <button type="button" className={ghostBtn} onClick={onClose}>Cancel</button>
          {canEdit ? (
            <button type="button" className={primaryBtn} disabled={busy || !draft.productItemId} onClick={save}>
              {creating ? "Create variant" : "Save changes"}
            </button>
          ) : null}
        </div>
      </div>
    </Drawer>
  );
}
