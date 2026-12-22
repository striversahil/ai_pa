// ── CRM dispatch "Edit Details" write path ──────────────────────────────────
//
// One client-confirmed save for the whole sales-order document: items &
// sections, the transaction discount, the Packaging & Forwarding header
// charge, round-off and the customer notes/terms. It replaces the item-only
// amend as the floor's editor (`amendOrderItems` is kept as an alias so the
// existing route and guards keep working).
//
// Rules live in ../scheduling-parts/details.ts + #validateDetailsEdit (mirror:
// frontend crm/lifecycle.ts); details-commit.ts owns the log-first batch. Here:
// every touched line is ONE client-confirmed change, a floor-added line always
// lands `unscheduled` (the rest of the schedule is never disturbed), and
// `CrmSalesOrder.value` is re-derived whenever money moved.
import type { OrderEventInput } from '../audit';
import { istToday } from '../types';
import type { ItemState, Lifecycle } from '../types';
import { loadRawItems, loadRawOrder, mirrorOrderTouch, refreshLifecycle } from './io';
import { CrmError, num, str } from './pure';
import { assertWorkable } from './pure';
import { commitDetails, getOrderSafe, headerOf, itemLite } from './details-commit';
import type { AmendDetailsArgs, AmendDetailsResult } from './details-commit';
export type { AmendDetailsArgs, AmendDetailsResult };
import {
  computeOrderValue,
  effectiveDescription,
  effectiveGstPct,
  effectiveName,
  effectiveQty,
  effectiveUnit,
  headerMoneyChanged,
  impliedGstPct,
  netRate,
  nextItemStateOnAmend,
  validateDetailsEdit,
} from '../scheduling';
import type {
  AmendAdd,
  AmendDescription,
  AmendGst,
  AmendQtyChange,
  AmendRate,
  AmendRemove,
  AmendRename,
  AmendUnit,
  DetailsHeaderPatch,
  ItemLike,
} from '../scheduling';

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
const money = (n: number) => `₹${round2(n).toFixed(2)}`;

/**
 * Save a client-confirmed Edit Details batch. Throws CrmError(400) with the
 * validator's message; every write (lines + header + audit) is one batch.
 */
export async function amendOrderDetails(args: AmendDetailsArgs): Promise<AmendDetailsResult> {
  const today = args.today || istToday();
  const orderRow = await loadRawOrder(args.idOrSo);
  assertWorkable(orderRow, str(orderRow.lifecycle));
  const itemRows = (await loadRawItems(str(orderRow.id))) as any[];
  const items = itemRows.map(itemLite);
  const currentHeader = headerOf(orderRow);
  const header = args.header ?? null;

  const check = validateDetailsEdit({
    items,
    currentHeader,
    header,
    qtyChanges: args.qtyChanges,
    nameChanges: args.nameChanges,
    descriptionChanges: args.descriptionChanges,
    unitChanges: args.unitChanges,
    rateChanges: args.rateChanges,
    gstChanges: args.gstChanges,
    removals: args.removals,
    additions: args.additions,
    reason: args.reason,
  });
  if (!check.ok) throw new CrmError(check.message, 400, check.code);

  const now = new Date();
  const note = str(args.reason).trim();
  const byId = <T extends { itemId: string }>(rows?: T[]) => new Map((rows || []).map((r) => [String(r.itemId), r]));
  const qtyById = byId(args.qtyChanges);
  const nameById = byId(args.nameChanges);
  const descById = byId(args.descriptionChanges);
  const unitById = byId(args.unitChanges);
  const rateById = byId(args.rateChanges);
  const gstById = byId(args.gstChanges);

  // Money moved → re-derive the payable total. The blended GST of a legacy
  // order (lines with no tax column) is materialised onto those lines first so
  // the printed sheet and the stored value can never drift.
  const headerMoneyMoved = header ? headerMoneyChanged(currentHeader, header) : false;
  const moneyEdit = !!(
    args.qtyChanges?.length || args.rateChanges?.length || args.gstChanges?.length ||
    args.additions?.length || args.removals?.length || headerMoneyMoved
  );
  const implied = moneyEdit ? impliedGstPct(orderRow, items) : 0;
  const needsImplied = (it: ItemLike) => implied > 0 && effectiveGstPct(it) <= 0;

  const updates: Array<{ id: string; data: Record<string, unknown>; entry: OrderEventInput }> = [];
  /** Final in-memory line state, used to re-derive the order value. */
  const finals: ItemLike[] = [];
  let normalised = 0;

  for (const row of itemRows) {
    const id = str(row.id);
    const lite = itemLite(row);
    const section = lite.kind === 'section';
    const data: Record<string, unknown> = { updatedAt: now };
    const parts: string[] = [];
    let changed = false;

    const qtyC = qtyById.get(id);
    const rateC = rateById.get(id);
    const gstC = gstById.get(id);
    const unitC = unitById.get(id);
    const nameC = nameById.get(id);
    const descC = descById.get(id);

    const beforeQty = effectiveQty(lite);
    const beforeRate = netRate(lite);
    const beforeGst = effectiveGstPct(lite);
    let nextQty = beforeQty;
    let nextRate = beforeRate;
    let nextBase = num((row as any).itemTotal);
    let repriced = false;

    if (qtyC) {
      nextQty = Number(qtyC.qty);
      data.amendedQty = nextQty;
      repriced = true;
      changed = true;
      parts.push(`Qty ${beforeQty} → ${nextQty}`);
    }
    if (rateC) {
      nextRate = Number(rateC.rate);
      data.amendedRate = nextRate;
      repriced = true;
      changed = true;
      parts.push(`Rate ${money(beforeRate)} → ${money(nextRate)}`);
    }
    if (repriced) {
      nextBase = round2(nextQty * nextRate);
      data.itemTotal = nextBase;
    }
    if (gstC) {
      data.amendedGstPct = Number(gstC.gstPct);
      changed = true;
      parts.push(`GST ${beforeGst}% → ${Number(gstC.gstPct)}%`);
    } else if (!section && needsImplied(lite)) {
      data.amendedGstPct = implied;
      normalised++;
      parts.push(`GST ${beforeGst}% → ${implied}% (applied to the sheet)`);
    }
    if (unitC) {
      const want = str(unitC.unit).slice(0, 40);
      data.amendedUnit = want === '' || want === str(row.unit).trim() ? null : want;
      changed = true;
      parts.push(`Unit "${effectiveUnit(lite) || '—'}" → "${want || '—'}"`);
    }
    if (nameC) {
      const want = str(nameC.name).trim().slice(0, 300);
      data.amendedName = want === str(row.name).trim() ? null : want;
      changed = true;
      parts.push(`${section ? 'Section' : 'Name'} "${effectiveName(lite)}" → "${want}"`);
    }
    if (descC) {
      const want = str(descC.description).trim().slice(0, 500);
      data.amendedDescription = want === '' || want === str(row.description).trim() ? null : want;
      changed = true;
      parts.push(`Description "${effectiveDescription(lite)}" → "${want}"`);
    }

    const nextState = section
      ? (str(row.dispatchState) as ItemState)
      : nextItemStateOnAmend({
          dispatchState: str(row.dispatchState) as ItemState,
          tentativeDispatchDate: row.tentativeDispatchDate ? str(row.tentativeDispatchDate).slice(0, 10) : null,
          dispatchedQty: num(row.dispatchedQty),
          qty: nextQty,
        });
    if (nextState !== str(row.dispatchState)) data.dispatchState = nextState;
    if (nextState === 'dispatched' && str(row.dispatchState) !== 'dispatched') data.dispatchedAt = now;

    const shipped = num(row.dispatchedQty);
    const shippedNote = shipped > 1e-6 ? ` · line already had ${shipped} dispatched` : '';

    if (changed) {
      updates.push({
        id,
        data,
        entry: {
          soId: str(orderRow.id),
          soNumber: str(orderRow.soNumber),
          kind: 'item_amended',
          itemId: id,
          qty: qtyC ? Number(qtyC.qty) : null,
          reason: `${parts.join('; ')} (client-confirmed: ${note})${shippedNote}`,
          actor: args.actor,
          day: today,
        },
      });
    }

    finals.push({
      ...lite,
      amendedQty: (data.amendedQty as number) ?? lite.amendedQty,
      amendedRate: (data.amendedRate as number) ?? lite.amendedRate,
      amendedGstPct: (data.amendedGstPct as number) ?? lite.amendedGstPct,
      amendedUnit: (data.amendedUnit as string | null) ?? lite.amendedUnit,
      amendedName: (data.amendedName as string | null) ?? lite.amendedName,
      amendedDescription: (data.amendedDescription as string | null) ?? lite.amendedDescription,
      itemTotal: nextBase,
      removedAt: null,
    } as ItemLike);
  }

  for (const r of args.removals || []) {
    const row = itemRows.find((x) => str(x.id) === String(r.itemId));
    if (!row) continue;
    const lite = itemLite(row);
    updates.push({
      id: String(r.itemId),
      data: { removedAt: now, removedBy: str(args.actor) || '', updatedAt: now },
      entry: {
        soId: str(orderRow.id),
        soNumber: str(orderRow.soNumber),
        kind: 'item_removed',
        itemId: String(r.itemId),
        reason: `Removed from the SO (client-confirmed: ${note}) — ${
          lite.kind === 'section'
            ? `section ${effectiveName(lite)}`
            : effectiveName(lite) || effectiveDescription(lite) || str(row.sku) || 'line'
        }`,
        actor: args.actor,
        day: today,
      },
    });
    // A removed line is no longer part of the payable document.
    const idx = finals.findIndex((f) => f.id === String(r.itemId));
    if (idx >= 0) finals.splice(idx, 1);
  }

  const additions: Array<{ data: Record<string, unknown>; entry: OrderEventInput }> = [];
  for (const a of args.additions || []) {
    const id = crypto.randomUUID();
    const section = str((a as any).kind) === 'section';
    const qty = section ? 0 : Number(a.qty);
    const rate = section ? 0 : Number(a.rate ?? 0);
    const gst = section ? 0 : Number(a.gstPct ?? 0);
    const base = round2(qty * (Number.isFinite(rate) ? rate : 0));
    const data = {
      id,
      soId: str(orderRow.id),
      lineKey: `local:${id.slice(0, 8)}`,
      kind: section ? 'section' : 'item',
      name: str(a.name).slice(0, 300),
      sku: '',
      description: str(a.description).trim().slice(0, 500),
      qty,
      unit: str(a.unit).slice(0, 40),
      rate: Number.isFinite(rate) ? rate : 0,
      itemTotal: base,
      gstPct: Number.isFinite(gst) ? gst : 0,
      // A floor-added line is NEW work: it always starts unscheduled, so the
      // already-dated / already-dispatched lines are never disturbed.
      dispatchState: 'unscheduled',
      tentativeDispatchDate: null,
      delayReason: null,
      dispatchedQty: 0,
      dispatchedAt: null,
      scheduledBy: null,
      scheduledAt: null,
      amendedQty: null,
      amendedRate: null,
      amendedGstPct: null,
      amendedUnit: null,
      mediaJson: '[]',
      removedAt: null,
      removedBy: null,
      isLocalAdded: true,
      createdAt: now,
      updatedAt: now,
    };
    additions.push({
      data,
      entry: {
        soId: str(orderRow.id),
        soNumber: str(orderRow.soNumber),
        kind: 'item_added',
        itemId: id,
        qty: section ? null : qty,
        reason: `${section ? 'Section' : 'Line'} added to the SO (client-confirmed: ${note}) — ${str(a.name).slice(0, 300)}`,
        actor: args.actor,
        day: today,
      },
    });
    if (!section) {
      finals.push({
        id,
        kind: 'item',
        dispatchState: 'unscheduled',
        qty,
        amendedQty: null,
        rate: Number.isFinite(rate) ? rate : 0,
        amendedRate: null,
        gstPct: Number.isFinite(gst) ? gst : 0,
        amendedGstPct: null,
        itemTotal: base,
        dispatchedQty: 0,
        removedAt: null,
        name: str(a.name),
      } as ItemLike);
    }
  }

  // ── The order header + the re-derived payable total ──────────────────────
  const nextHeader = header ? headerOf(orderRow, header) : currentHeader;
  const orderData: Record<string, unknown> = { updatedAt: now };
  // Only a header that actually differs earns a header write + audit row; a
  // line-only save from the same panel stays one item_amended event.
  const headerDiffers = !!header && (
    str(nextHeader.notes) !== str(currentHeader.notes) ||
    str(nextHeader.terms) !== str(currentHeader.terms) ||
    str(nextHeader.txDiscountMode) !== str(currentHeader.txDiscountMode) ||
    str(nextHeader.txDiscountKind) !== str(currentHeader.txDiscountKind) ||
    num(nextHeader.txDiscountValue) !== num(currentHeader.txDiscountValue) ||
    num(nextHeader.shippingCharge) !== num(currentHeader.shippingCharge) ||
    num(nextHeader.shippingGstPct) !== num(currentHeader.shippingGstPct) ||
    num(nextHeader.roundOff) !== num(currentHeader.roundOff)
  );
  if (header && headerDiffers) {
    for (const key of ['txDiscountMode', 'txDiscountKind', 'txDiscountValue', 'shippingCharge', 'shippingGstPct', 'roundOff', 'notes', 'terms'] as const) {
      if ((header as any)[key] !== undefined) orderData[key] = (header as any)[key];
    }
    // Local-wins marker: the legacy sync stops rewriting the money afterwards.
    orderData.detailsEditedAt = (orderRow as any).detailsEditedAt ?? now;
    orderData.detailsEditedBy = str(args.actor) || '';
  }
  if (moneyEdit) orderData.value = computeOrderValue(nextHeader, finals, implied || undefined);

  const headerParts: string[] = [];
  if (headerMoneyMoved && headerDiffers) {
    if (num(nextHeader.shippingCharge) !== num(currentHeader.shippingCharge)) {
      headerParts.push(`Packaging & Forwarding ${money(num(currentHeader.shippingCharge))} → ${money(num(nextHeader.shippingCharge))}`);
    }
    if (num(nextHeader.shippingGstPct) !== num(currentHeader.shippingGstPct)) {
      headerParts.push(`Packaging & Forwarding GST ${num(currentHeader.shippingGstPct)}% → ${num(nextHeader.shippingGstPct)}%`);
    }
    if (num(nextHeader.txDiscountValue) !== num(currentHeader.txDiscountValue) || str(nextHeader.txDiscountKind) !== str(currentHeader.txDiscountKind) || str(nextHeader.txDiscountMode) !== str(currentHeader.txDiscountMode)) {
      headerParts.push(`Transaction discount ${str(currentHeader.txDiscountKind) === 'amount' ? money(num(currentHeader.txDiscountValue)) : `${num(currentHeader.txDiscountValue)}%`} (${str(currentHeader.txDiscountMode)}) → ${str(nextHeader.txDiscountKind) === 'amount' ? money(num(nextHeader.txDiscountValue)) : `${num(nextHeader.txDiscountValue)}%`} (${str(nextHeader.txDiscountMode)})`);
    }
    if (num(nextHeader.roundOff) !== num(currentHeader.roundOff)) {
      headerParts.push(`Round-off ${money(num(currentHeader.roundOff))} → ${money(num(nextHeader.roundOff))}`);
    }
  }
  if (headerDiffers && str(nextHeader.notes) !== str(currentHeader.notes)) headerParts.push('Customer notes updated');
  if (headerDiffers && str(nextHeader.terms) !== str(currentHeader.terms)) headerParts.push('Terms updated');
  if (moneyEdit) headerParts.push(`Order value → ${money(Number(orderData.value ?? orderRow.value))}`);

  const entries: OrderEventInput[] = [...updates.map((u) => u.entry), ...additions.map((a) => a.entry)];
  const headerChanged = Object.keys(orderData).length > 1;
  if (headerChanged) {
    entries.push({
      soId: str(orderRow.id),
      soNumber: str(orderRow.soNumber),
      kind: 'details_edited',
      reason: `${headerParts.join('; ') || 'Header updated'} (${note})`,
      actor: args.actor,
      day: today,
    });
  }
  if (normalised > 0) {
    entries.push({
      soId: str(orderRow.id),
      soNumber: str(orderRow.soNumber),
      kind: 'details_edited',
      reason: `GST ${implied}% applied to ${normalised} legacy line(s) so the sheet reconciles (${note})`,
      actor: args.actor,
      day: today,
    });
  }

  await commitDetails(updates, additions, headerChanged ? orderData : null, str(orderRow.id), entries);

  const fresh = await loadRawItems(str(orderRow.id));
  const lifecycle = await refreshLifecycle(orderRow, fresh);
  await mirrorOrderTouch(str(orderRow.id));
  return { order: await getOrderSafe(str(orderRow.id)), lifecycle };
}
