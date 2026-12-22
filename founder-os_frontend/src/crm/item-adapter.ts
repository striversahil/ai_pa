// crm/item-adapter.ts — sales-order lines ⇄ the shared quotation line editor.
//
// The dispatch "Edit Details" panel edits the SAME table the quotation did, so
// it reuses `QuoteItemEditor` through this adapter instead of forking a second
// item editor. Mapping rules:
//   • the editor's `rate` is the NET unit rate the sheet prints (itemTotal/qty
//     — a legacy line kept its list rate with the discount folded into
//     itemTotal), matching `printedRate` in so-document.ts;
//   • the SO has no per-line discount (the accepted quote folded it into the
//     net rate), so `discountPct` is always 0 and the column is hidden;
//   • `__itemId` rides along through every edit (`{...it, ...patch}`) so the
//     diff can tell an edited line from a brand-new one.
import { round2, clampGst } from "@/core-quote/document";
import type { CoreQuoteItem } from "@/core-quote/types";
import type { CrmItem } from "./types";
import { effectiveDescription, effectiveName, effectiveQty } from "./lifecycle";
import { effectiveGstPct, effectiveUnit, netRate as netRateOf } from "./details";
import type { ItemLike } from "./lifecycle";

/** Editor row = a quotation line + the SO row id it came from. */
export type SoEditorItem = CoreQuoteItem & { __itemId?: string };

export function toEditorItems(items: readonly CrmItem[] | null | undefined, gstBaseline: number): SoEditorItem[] {
  // Lines already removed on the floor are history (their audit trail stays) —
  // the editor only ever works on what is still on the order.
  return (items || []).filter((it) => !it.removedAt).map((it, i) => {
    const kind = it.kind === "section" ? "section" : "item";
    const qty = kind === "section" ? 0 : effectiveQty(it as ItemLike);
    const rate = kind === "section" ? 0 : netRateOf(it as ItemLike);
    // The rate the SHEET prints: a line with no tax of its own shows the one
    // blended rate the document reconciles with (0 on a mixed order).
    const gstPct = kind === "section" ? 0 : (effectiveGstPct(it as ItemLike) || gstBaseline);
    const base = kind === "section" ? 0 : round2(qty * rate);
    const gstAmount = round2((base * gstPct) / 100);
    return {
      no: i + 1,
      itemIndex: -1,
      kind,
      name: effectiveName(it as ItemLike),
      description: effectiveDescription(it as ItemLike),
      media: it.media ?? [],
      qty,
      unit: kind === "section" ? "" : effectiveUnit(it as ItemLike),
      rate,
      discountPct: 0,
      gstPct,
      gstAmount,
      amount: round2(base + gstAmount),
      rateSource: "manual",
      __itemId: it.id,
    } as SoEditorItem;
  });
}

export interface SoDetailsPayload {
  qtyChanges: Array<{ itemId: string; qty: number }>;
  nameChanges: Array<{ itemId: string; name: string }>;
  descriptionChanges: Array<{ itemId: string; description: string }>;
  unitChanges: Array<{ itemId: string; unit: string }>;
  rateChanges: Array<{ itemId: string; rate: number }>;
  gstChanges: Array<{ itemId: string; gstPct: number }>;
  removals: Array<{ itemId: string }>;
  additions: Array<{
    name: string;
    qty: number;
    unit?: string | null;
    rate?: number | null;
    description?: string | null;
    gstPct?: number | null;
    kind?: "item" | "section";
  }>;
}

const eq = (a: unknown, b: unknown) => String(a ?? "").trim() === String(b ?? "").trim();

/**
 * What the server should hear: only real differences, one row per touched
 * line. A blank name/description means "follow the source again" exactly as
 * the quote editor treats it.
 */
export function diffEditorItems(
  original: readonly CrmItem[] | null | undefined,
  drafts: readonly SoEditorItem[],
  gstBaseline = 0,
): SoDetailsPayload {
  const out: SoDetailsPayload = {
    qtyChanges: [], nameChanges: [], descriptionChanges: [], unitChanges: [],
    rateChanges: [], gstChanges: [], removals: [], additions: [],
  };
  const byId = new Map((original || []).map((it) => [it.id, it]));
  const kept = new Set<string>();
  for (const draft of drafts) {
    const id = String((draft as any).__itemId ?? "");
    const section = draft.kind === "section";
    if (!id) {
      const name = String(draft.name ?? "").trim();
      if (!name && !section) continue;
      out.additions.push({
        name,
        qty: section ? 0 : Number(draft.qty) || 0,
        unit: section ? null : String(draft.unit ?? "").trim() || null,
        rate: section ? null : Number(draft.rate) || 0,
        description: String(draft.description ?? "").trim() || null,
        gstPct: section ? null : clampGst(draft.gstPct ?? 0, 0),
        kind: section ? "section" : "item",
      });
      continue;
    }
    const source = byId.get(id);
    if (!source) continue;
    kept.add(id);
    const lite = source as ItemLike;
    const name = String(draft.name ?? "").trim();
    if (!eq(name, effectiveName(lite))) out.nameChanges.push({ itemId: id, name });
    const description = String(draft.description ?? "").trim();
    if (!eq(description, effectiveDescription(lite))) out.descriptionChanges.push({ itemId: id, description });
    if (section) continue;
    if (!eq(draft.unit, effectiveUnit(lite))) out.unitChanges.push({ itemId: id, unit: String(draft.unit ?? "").trim() });
    if (Number(draft.qty) !== effectiveQty(lite)) out.qtyChanges.push({ itemId: id, qty: Number(draft.qty) || 0 });
    if (round2(Number(draft.rate)) !== round2(netRateOf(lite))) out.rateChanges.push({ itemId: id, rate: Number(draft.rate) || 0 });
    // Compared against what the SHEET printed for that line, so an untouched
    // legacy line (no stored tax, blended rate) is not re-written on every save.
    if (round2(Number(draft.gstPct)) !== round2(effectiveGstPct(lite) || gstBaseline)) {
      out.gstChanges.push({ itemId: id, gstPct: Number(draft.gstPct) || 0 });
    }
  }
  for (const it of original || []) {
    if (kept.has(it.id)) continue;
    // Removed in the editor. Zero-qty leftovers from Add line are not removals.
    if (!(it as any).removedAt) out.removals.push({ itemId: it.id });
  }
  return out;
}

/** Does this payload actually change anything? (Save button gate) */
export function hasDetailsChanges(p: SoDetailsPayload, headerChanged: boolean): boolean {
  return headerChanged || [
    p.qtyChanges, p.nameChanges, p.descriptionChanges, p.unitChanges,
    p.rateChanges, p.gstChanges, p.removals, p.additions,
  ].some((rows) => rows.length > 0);
}

/** Line ids whose rate/GST is locked (something on that line already shipped). */
export function lockedLineIds(items: readonly CrmItem[] | null | undefined): Set<string> {
  return new Set((items || []).filter((it) => (Number(it.dispatchedQty) || 0) > 1e-6 || it.dispatchState === "dispatched").map((it) => it.id));
}