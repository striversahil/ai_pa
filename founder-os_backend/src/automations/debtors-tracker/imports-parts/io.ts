// Extracted verbatim from imports.ts by scripts/refactor/split-module.mjs.
// imports.ts re-exports everything public here, so existing imports keep working.
import { prisma } from "../../../shared/prisma";
import { normalizeCustomerName, normalizeInvoiceNo } from "../types";
import type { DebtorImportReport, ImportConflict, CollectionImportReport } from "../types";
import { parseDebtorsTsv, parseCollectionsTsv, parseIndianDate } from "../parse";
import { DebtorsTrackerError } from "../errors";
import { todayIST, round2, pickText, isAdvanceCollection } from "../shared";
import { ensureCustomers, isValidRegionInput, normalizeRegion } from "../customers";
import { invalidateDebtorsCache } from "../cache";
import { relinkOrphanAttachments } from "../attachments";
import { realInvoiceMatches, findAdvancePlaceholder, advanceDuplicateIds } from "../dedupe";
import { runStatements } from "../batch-write";
import type { SqlStatement } from "../batch-write";
import {
  debtorInvoiceInsert,
  debtorInvoiceUpdate,
  paymentCollectionInsert,
  paymentCollectionUpdate,
  receivedEventStatement,
} from "./plan";
import { IMPORT_ROWS_PER_CALL } from "./types";
import type { ImportOptions, UnmatchedIndex } from "./types";
import { pickUnmatched, invKeyOf, compositeKey, custKeyOf, resolveBaseReceived, collectionDedupKey, pickInvoiceForCollection, INVOICE_EDITABLE_FIELDS } from "./pure";
import { logDebtor } from "../audit";

export async function bookUnmatched(
  invoiceId: string,
  invoiceNo: string,
  customerName: string,
  index: UnmatchedIndex,
): Promise<number> {
  const rows = pickUnmatched(index, invoiceNo, customerName);
  if (!rows.length) return 0;
  index.delete(invKeyOf(invoiceNo));
  for (const c of rows) {
    await prisma.paymentCollection.update({
      where: { id: String(c.id) },
      data: { matchStatus: 'invoice', resolvedInvoiceId: invoiceId },
    });
  }
  return rows.length;
}

// ─────────────────────────────────────────────────────────────────────────────
// Debtor import
// ─────────────────────────────────────────────────────────────────────────────

export async function importDebtors(
  text: string,
  importedBy: string,
  opts: ImportOptions = {},
): Promise<DebtorImportReport> {
  const { rows: allRows, headerRowFound, skipped: allSkipped } = parseDebtorsTsv(text);
  if (allRows.length === 0) {
    throw new DebtorsTrackerError(
      headerRowFound
        ? 'No valid invoice rows in the pasted data (each row needs an invoice no + customer)'
        : 'Could not find the header row (needs "Customer Name" + "Invoice No." columns) — copy the sheet in Excel from the header row down',
    );
  }

  const total = allRows.length;
  const cursor = Math.max(0, Math.min(Math.trunc(Number(opts.cursor) || 0), total));
  const limit = Math.max(1, Math.min(Math.trunc(Number(opts.limit) || IMPORT_ROWS_PER_CALL), IMPORT_ROWS_PER_CALL));
  const rows = allRows.slice(cursor, cursor + limit);
  const done = cursor + rows.length >= total;
  // Header/skipped lines are reported once (first slice) so a chunked client
  // can simply add the counters up.
  const skipped = cursor === 0 ? allSkipped : [];

  const now = todayIST();

  // Include soft-deleted rows so a re-paste restores instead of colliding.
  const allInvoices: any[] = await prisma.debtorInvoice.findMany({}) as any[];
  const byComposite = new Map<string, any>();
  const byInvoiceNo = new Map<string, any[]>();
  for (const inv of allInvoices) {
    byComposite.set(compositeKey(inv.invoiceNo, inv.customerName), inv);
    const k = invKeyOf(inv.invoiceNo);
    if (!byInvoiceNo.has(k)) byInvoiceNo.set(k, []);
    byInvoiceNo.get(k)!.push(inv);
  }

  const allCollections: any[] = await prisma.paymentCollection.findMany({ where: { deleted: false } }) as any[];
  const ledgerTotals = new Map<string, number>();
  const unmatchedByInvoiceNo: UnmatchedIndex = new Map();
  for (const c of allCollections) {
    if (c.resolvedInvoiceId) {
      const k = String(c.resolvedInvoiceId);
      ledgerTotals.set(k, (ledgerTotals.get(k) || 0) + (Number(c.amount) || 0));
      continue;
    }
    const key = invKeyOf(c.invoiceNo || '');
    if (!key) continue;
    if (!unmatchedByInvoiceNo.has(key)) unmatchedByInvoiceNo.set(key, []);
    unmatchedByInvoiceNo.get(key)!.push(c);
  }

  let created = 0;
  let updated = 0;
  let rebooked = 0;
  let restored = 0;
  const conflicts: ImportConflict[] = [];
  const ledgerTotalsWork = new Map(ledgerTotals);

  // One prepared statement per mutated row, flushed below through db.batch():
  // the shim's create/update would cost a write + a read-back PER ROW.
  const writes: SqlStatement[] = [];
  // Dated received history is derived and best-effort (never fails an import).
  const history: SqlStatement[] = [];
  const liveNow: { id: string; invoiceNo: string }[] = [];

  for (const row of rows) {
    const customerName = normalizeCustomerName(row.customerName);
    const invoiceNo = normalizeInvoiceNo(row.invoiceNo);
    const key = compositeKey(invoiceNo, customerName);
    const existing: any = byComposite.get(key);

    if (!existing) {
      // Same invoice no already exists under a different customer: source
      // collision. Preserve both receivables but never create a silent third.
      const sameNo = byInvoiceNo.get(invKeyOf(invoiceNo)) || [];
      const other = sameNo.find((inv) => !inv.deleted && custKeyOf(inv.customerName) !== custKeyOf(customerName));
      if (other) {
        // Flag but keep both receivables: the composite key is authoritative
        // (founder decision). Never merge money across customers.
        conflicts.push({
          invoiceNo,
          customerName,
          existingCustomerName: other.customerName,
          reason: 'Same invoice no. already exists under another customer (kept separate)',
        });
      }

      const newId = crypto.randomUUID();
      let ledgerAtImport = 0;
      const matches = pickUnmatched(unmatchedByInvoiceNo, invoiceNo, customerName);
      for (const c of matches) {
        ledgerAtImport += Number(c.amount) || 0;
        writes.push(paymentCollectionUpdate(String(c.id), { matchStatus: 'invoice', resolvedInvoiceId: newId }));
        rebooked++;
      }
      if (matches.length) unmatchedByInvoiceNo.delete(invKeyOf(invoiceNo));
      const snapshot = ledgerAtImport > 0 ? Math.min(resolveBaseReceived(row, null), ledgerAtImport) : 0;
      const baseReceived = resolveBaseReceived(row, null);

      const createdAt = new Date().toISOString();
      writes.push(debtorInvoiceInsert({
        id: newId,
        customerName,
        invoiceNo,
        invoiceDate: row.invoiceDate ?? null,
        creditPeriodDays: row.creditPeriodDays ?? null,
        dueDate: row.dueDate ?? null,
        invoiceAmount: row.invoiceAmount,
        baseReceived,
        collectedAtImport: round2(snapshot),
        contactName: row.contactName || '',
        contactPhone: row.contactPhone || '',
        contactMail: row.contactMail || '',
        lastCallDate: row.lastCallDate ?? null,
        callStatus: pickText('', row.callStatus),
        paymentStatus: pickText('', row.paymentStatus),
        remarks: pickText('', row.remarks),
        accountStatus: pickText('', row.accountStatus),
        mis: pickText('', row.mis),
        accountsRemarks: pickText('', row.accountsRemarks),
        employee: pickText('', row.employee),
        state: pickText('', row.state),
        region: pickText('', row.region),
        ledgerLink: pickText('', row.ledgerLink),
        importedBy: importedBy || '',
        lastImportAt: now,
        deleted: 0,
        createdAt,
        updatedAt: createdAt,
      }));
      const createdRow = { id: newId, invoiceNo, customerName, deleted: false };
      // History: the sheet figure became known today (as-of views sum these).
      const event = receivedEventStatement({ invoiceId: newId, day: now, amountDelta: baseReceived, importedBy });
      if (event) history.push(event);
      byComposite.set(key, createdRow);
      if (!byInvoiceNo.has(invKeyOf(invoiceNo))) byInvoiceNo.set(invKeyOf(invoiceNo), []);
      byInvoiceNo.get(invKeyOf(invoiceNo))!.push(createdRow);
      ledgerTotalsWork.set(newId, snapshot);
      liveNow.push({ id: newId, invoiceNo });
      created++;
      continue;
    }

    // Existing row (active or soft-deleted) — update or restore.
    const invoiceId = String(existing.id);
    const previousBase = round2(Number(existing.baseReceived) || 0);
    let ledgerAtImport = ledgerTotalsWork.get(invoiceId) || 0;
    const matches = pickUnmatched(unmatchedByInvoiceNo, invoiceNo, customerName);
    for (const c of matches) {
      ledgerAtImport += Number(c.amount) || 0;
      writes.push(paymentCollectionUpdate(String(c.id), { matchStatus: 'invoice', resolvedInvoiceId: invoiceId }));
      rebooked++;
    }
    if (matches.length) unmatchedByInvoiceNo.delete(invKeyOf(invoiceNo));
    ledgerTotalsWork.set(invoiceId, ledgerAtImport);
    const baseReceived = resolveBaseReceived(row, existing);
    // Stamp ONLY the movement, so the as-of ledger can sum what the sheet
    // knew on any given day (a re-paste that changes nothing writes nothing).
    const event = receivedEventStatement({ invoiceId, day: now, amountDelta: round2(baseReceived - previousBase), importedBy });
    if (event) history.push(event);
    const snapshot = ledgerAtImport > 0 ? Math.min(baseReceived, ledgerAtImport) : 0;
    const wasDeleted = !!existing.deleted;

    writes.push(debtorInvoiceUpdate(invoiceId, {
        customerName,
        invoiceNo,
        invoiceDate: row.invoiceDate ?? existing.invoiceDate ?? null,
        creditPeriodDays: row.creditPeriodDays ?? existing.creditPeriodDays ?? null,
        dueDate: row.dueDate ?? existing.dueDate ?? null,
        invoiceAmount: row.invoiceAmount || Number(existing.invoiceAmount) || 0,
        baseReceived,
        collectedAtImport: round2(snapshot),
        contactName: pickText(existing.contactName, row.contactName),
        contactPhone: pickText(existing.contactPhone, row.contactPhone),
        contactMail: pickText(existing.contactMail, row.contactMail),
        lastCallDate: row.lastCallDate ?? existing.lastCallDate ?? null,
        callStatus: pickText(existing.callStatus, row.callStatus),
        paymentStatus: pickText(existing.paymentStatus, row.paymentStatus),
        remarks: pickText(existing.remarks, row.remarks),
        accountStatus: pickText(existing.accountStatus, row.accountStatus),
        mis: pickText(existing.mis, row.mis),
        accountsRemarks: pickText(existing.accountsRemarks, row.accountsRemarks),
        employee: pickText(existing.employee, row.employee),
        state: pickText(existing.state, row.state),
        region: pickText(existing.region, row.region),
        ledgerLink: pickText(existing.ledgerLink, row.ledgerLink),
        importedBy: pickText(existing.importedBy, importedBy || ''),
        lastImportAt: now,
        deleted: false,
        updatedAt: new Date(),
    }));
    liveNow.push({ id: invoiceId, invoiceNo });
    if (wasDeleted) {
      existing.deleted = false;
      restored++;
    } else {
      updated++;
    }
  }

  // Flush the paste: invoices + re-booked receipts first (money), then the
  // dated received history (derived — never fails an import).
  await runStatements(writes);
  await runStatements(history, { bestEffort: true });

  await ensureCustomers(rows.map((r) => ({
    customerName: r.customerName,
    phone: r.contactPhone,
    email: r.contactMail,
    region: r.region,
  })), importedBy);
  // A wipe + re-paste gives every invoice a new id — re-link the PDFs that
  // survived the reset (founder decision 2026-11-13: reset never deletes
  // invoice PDFs) instead of leaving them orphaned and invisible.
  const pdfsRelinked = await relinkOrphanAttachments(liveNow).catch(() => 0);
  await invalidateDebtorsCache();

  await logDebtor({
    entityType: 'import', entityId: `invoices:${now}`,
    eventType: 'debtor.imported', actorName: importedBy, source: 'UI',
    note: `Invoices import — ${created} created, ${updated} updated, ${restored} restored`,
    changes: { created, updated, rebooked, restored, conflicts: conflicts.length, parsed: rows.length },
  }).catch(() => {});
  return {
    parsed: rows.length,
    created, updated, rebooked, restored, conflicts,
    skippedLines: skipped.length,
    skipped,
    pdfsRelinked,
    cursor, total, done,
  };
}

export async function importCollections(
  text: string,
  importedBy: string,
  opts: ImportOptions = {},
): Promise<CollectionImportReport> {
  const { rows: allRows, headerRowFound, skipped: allSkipped } = parseCollectionsTsv(text);
  if (allRows.length === 0) {
    throw new DebtorsTrackerError(
      headerRowFound
        ? 'No valid collection rows in the pasted data (each row needs a customer + amount)'
        : 'Could not find the header row (needs "Customer Name" + "Amount Received" columns) — copy the collections sheet in Excel from the header row down',
    );
  }

  const total = allRows.length;
  const cursor = Math.max(0, Math.min(Math.trunc(Number(opts.cursor) || 0), total));
  const limit = Math.max(1, Math.min(Math.trunc(Number(opts.limit) || IMPORT_ROWS_PER_CALL), IMPORT_ROWS_PER_CALL));
  const rows = allRows.slice(cursor, cursor + limit);
  const done = cursor + rows.length >= total;
  const skipped = cursor === 0 ? allSkipped : [];

  const invoices: any[] = await prisma.debtorInvoice.findMany({ where: { deleted: false } }) as any[];
  const byInvoiceNo = new Map<string, any[]>();
  const byCustomer = new Map<string, any[]>();
  for (const inv of invoices) {
    const noKey = invKeyOf(inv.invoiceNo);
    if (!byInvoiceNo.has(noKey)) byInvoiceNo.set(noKey, []);
    byInvoiceNo.get(noKey)!.push(inv);
    const custKey = custKeyOf(inv.customerName);
    if (!byCustomer.has(custKey)) byCustomer.set(custKey, []);
    byCustomer.get(custKey)!.push(inv);
  }
  for (const list of byCustomer.values()) {
    list.sort((a, b) => {
      const da = a.dueDate || a.invoiceDate || '9999-12-31';
      const db = b.dueDate || b.invoiceDate || '9999-12-31';
      if (da !== db) return da < db ? -1 : 1;
      return String(a.id).localeCompare(String(b.id));
    });
  }

  // Existing receipts (including soft-deleted) for idempotent re-pastes.
  const existingRows: any[] = await prisma.paymentCollection.findMany({}) as any[];
  const existingByKey = new Map<string, any>();
  for (const c of existingRows) {
    if (c.dedupKey) existingByKey.set(String(c.dedupKey), c);
    // Rows imported before v2 used a different key layout (included remarks /
    // no receipt). Register the computed v2 key too so a re-paste upgrades the
    // row instead of duplicating it.
    const computed = collectionDedupKey({
      collectionDate: c.collectionDate ?? null,
      customerName: String(c.customerName || ''),
      invoiceNo: String(c.invoiceNo || ''),
      receiptNo: String(c.receiptNo || ''),
      amount: Number(c.amount) || 0,
      mode: String(c.mode || ''),
    });
    if (!existingByKey.has(computed)) existingByKey.set(computed, c);
  }
  // Effective received per invoice (sheet vs ledger) for the customer fallback.
  const ledgerTotals = new Map<string, number>();
  for (const c of existingRows) {
    if (c.deleted || !c.resolvedInvoiceId) continue;
    const k = String(c.resolvedInvoiceId);
    ledgerTotals.set(k, (ledgerTotals.get(k) || 0) + (Number(c.amount) || 0));
  }

  let created = 0;
  let duplicated = 0;
  let restored = 0;
  let merged = 0;
  let matchedByInvoice = 0;
  let matchedByCustomer = 0;
  let advances = 0;
  let unmatched = 0;
  const seen = new Set<string>();
  const conflicts: ImportConflict[] = [];
  // One prepared statement per mutated row — see importDebtors.
  const writes: SqlStatement[] = [];

  for (const row of rows) {
    const key = collectionDedupKey(row);
    if (seen.has(key)) { duplicated++; continue; }
    seen.add(key);

    const customerName = normalizeCustomerName(row.customerName);
    const invoiceNo = normalizeInvoiceNo(row.invoiceNo);
    const amount = round2(row.amount);
    const mode = row.mode || '';
    const collectionDate = row.collectionDate ?? null;
    const receiptNo = row.receiptNo || '';
    const incoming = { customerName, invoiceNo, receiptNo, collectionDate, amount, mode };
    let matchStatus = 'none';
    let resolvedInvoiceId: string | null = null;

    if (isAdvanceCollection({ invoiceNo })) {
      matchStatus = 'advance';
    } else {
      const candidates = byInvoiceNo.get(invKeyOf(invoiceNo));
      const picked = pickInvoiceForCollection(candidates, customerName);
      if (picked) {
        matchStatus = 'invoice';
        resolvedInvoiceId = String(picked.id);
      } else {
        if (invoiceNo && (candidates?.length || 0) > 1) {
          conflicts.push({
            invoiceNo,
            customerName,
            existingCustomerName: candidates!.map((c) => c.customerName).join(' / '),
            reason: 'Invoice no. is shared by multiple customers — receipt needs a customer match',
          });
        }
        const open = (byCustomer.get(custKeyOf(customerName)) || [])
          .find((inv) => {
            const received = Math.max(Number(inv.baseReceived) || 0, ledgerTotals.get(String(inv.id)) || 0);
            return (Number(inv.invoiceAmount) || 0) - received > 0.005;
          });
        if (open) {
          matchStatus = 'customer';
          resolvedInvoiceId = String(open.id);
        }
      }
    }

    // A placeholder is stale once the same money is already on a real invoice.
    // Never create or restore a second Advance row for that receipt.
    if (matchStatus === 'advance' && realInvoiceMatches(existingRows, incoming).length === 1) {
      duplicated++;
      continue;
    }

    let existing: any = existingByKey.get(key);
    let adopted = false;
    if (!existing && matchStatus !== 'advance') {
      const placeholder = findAdvancePlaceholder(existingRows, incoming) as any;
      if (placeholder) {
        existing = placeholder;
        adopted = true;
      }
    }

    if (existing) {
      // Same receipt key (or adopted advance placeholder): update in place.
      const wasDeleted = !!existing.deleted;
      const oldKey = String(existing.dedupKey || '');
      writes.push(paymentCollectionUpdate(String(existing.id), {
          customerName,
          invoiceNo,
          receiptNo,
          collectionDate,
          amount,
          mode,
          remarks: row.remarks || '',
          weekStart: row.weekStart || '',
          matchStatus,
          resolvedInvoiceId,
          importedBy: importedBy || existing.importedBy || '',
          dedupKey: key,
          deleted: false,
      }));
      Object.assign(existing, {
        customerName, invoiceNo, receiptNo, collectionDate, amount, mode,
        remarks: row.remarks || '', weekStart: row.weekStart || '',
        matchStatus, resolvedInvoiceId, dedupKey: key, deleted: false,
      });
      if (oldKey && oldKey !== key) existingByKey.delete(oldKey);
      existingByKey.set(key, existing);
      if (adopted) merged++;
      else if (wasDeleted) restored++;
      else duplicated++;
    } else {
      const id = crypto.randomUUID();
      const createdAt = new Date().toISOString();
      writes.push(paymentCollectionInsert({
          id,
          customerName,
          invoiceNo,
          receiptNo,
          collectionDate,
          amount,
          mode,
          remarks: row.remarks || '',
          weekStart: row.weekStart || '',
          matchStatus,
          resolvedInvoiceId,
          dedupKey: key,
          importedBy: importedBy || '',
          deleted: 0,
          createdAt,
      }));
      const createdRow = {
        id, customerName, invoiceNo, receiptNo, collectionDate, amount, mode,
        remarks: row.remarks || '', weekStart: row.weekStart || '',
        matchStatus, resolvedInvoiceId, dedupKey: key,
        importedBy: importedBy || '', deleted: false,
        createdAt,
      };
      existingRows.push(createdRow);
      existingByKey.set(key, createdRow);
      created++;
    }

    if (matchStatus === 'invoice') matchedByInvoice++;
    else if (matchStatus === 'customer') matchedByCustomer++;
    else if (matchStatus === 'advance') advances++;
    else unmatched++;
  }

  await runStatements(writes);

  // One pass over the final ledger: remove any leftover advance placeholders
  // that now duplicate exactly one real-invoice receipt. Runs on the LAST slice
  // only — an earlier slice cannot see the receipts a later one brings.
  if (done) {
    const activeAfter: any[] = await prisma.paymentCollection.findMany({ where: { deleted: false } }) as any[];
    const duplicateIds = advanceDuplicateIds(activeAfter);
    await runStatements(duplicateIds.map((id) => paymentCollectionUpdate(id, { deleted: true })));
    merged += duplicateIds.length;
  }

  await ensureCustomers(rows.map((r) => ({ customerName: r.customerName })), importedBy);
  await invalidateDebtorsCache();

  return {
    parsed: rows.length,
    created, updated: 0, rebooked: 0, restored, conflicts,
    skippedLines: skipped.length + duplicated,
    skipped,
    duplicated,
    matchedByInvoice, matchedByCustomer, advances, unmatched, merged,
    cursor, total, done,
  };
}

export async function updateInvoiceFields(
  id: string,
  patch: Record<string, unknown>,
  allowed: readonly string[] = INVOICE_EDITABLE_FIELDS,
): Promise<void> {
  const existing: any = await prisma.debtorInvoice.findFirst({ where: { id, deleted: false } });
  if (!existing) throw new DebtorsTrackerError('Invoice not found', 404);

  const data: Record<string, unknown> = { updatedAt: new Date() };
  let region: string | undefined;
  for (const field of INVOICE_EDITABLE_FIELDS) {
    if (!allowed.includes(field)) continue;
    if (!(field in patch)) continue;
    if (field === 'lastCallDate') {
      const v = String(patch[field] ?? '').trim();
      data[field] = v === '' ? null : (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : parseIndianDate(v));
      continue;
    }
    if (field === 'region') {
      if (!isValidRegionInput(patch[field])) throw new DebtorsTrackerError('Region must be R1–R4 (or blank)', 400);
      region = normalizeRegion(patch[field]);
      data[field] = region;
      continue;
    }
    data[field] = String(patch[field] ?? '').slice(0, 2000);
  }
  if (Object.keys(data).length <= 1) {
    throw new DebtorsTrackerError('No editable fields supplied', 400);
  }
  await prisma.debtorInvoice.update({ where: { id }, data });
  if (region !== undefined) {
    // Region is customer-level: keep every invoice + the contact master aligned.
    // A real change is an accounts manual override so the next import/remap
    // never silently overwrites it (same rule as updateCustomerContact).
    await prisma.debtorInvoice.updateMany({
      where: { customerName: existing.customerName },
      data: { region, updatedAt: new Date() },
    });
    const key = custKeyOf(existing.customerName);
    const contact: any = await prisma.paymentCustomer.findFirst({ where: { customerKey: key } });
    const contactData: Record<string, unknown> = { region, updatedAt: new Date() };
    if (!contact || region !== String(contact.region ?? '').trim().toUpperCase()) {
      contactData.regionSource = region === '' ? '' : 'manual';
      contactData.regionMatchedAt = new Date().toISOString();
      if (region === '') contactData.regionCandidatesJson = '[]';
    }
    await prisma.paymentCustomer.updateMany({
      where: { customerKey: key },
      data: contactData,
    });
  }
  await invalidateDebtorsCache();
}

/** Soft-delete a mis-imported invoice; its ledger collections go unmatched. */
export async function deleteInvoice(id: string): Promise<void> {
  const existing: any = await prisma.debtorInvoice.findFirst({ where: { id, deleted: false } });
  if (!existing) throw new DebtorsTrackerError('Invoice not found', 404);

  const booked: any[] = await prisma.paymentCollection.findMany({
    where: { resolvedInvoiceId: id, deleted: false },
  }) as any[];
  for (const c of booked) {
    await prisma.paymentCollection.update({
      where: { id: String(c.id) },
      data: { resolvedInvoiceId: null, matchStatus: 'none' },
    });
  }
  await prisma.debtorInvoice.update({
    where: { id },
    data: { deleted: true, deletedAt: todayIST(), updatedAt: new Date() },
  });
  await invalidateDebtorsCache();
}

export async function deleteCollection(id: string): Promise<void> {
  const existing: any = await prisma.paymentCollection.findFirst({ where: { id, deleted: false } });
  if (!existing) throw new DebtorsTrackerError('Collection not found', 404);
  await prisma.paymentCollection.update({
    where: { id },
    data: { deleted: true, deletedAt: todayIST() },
  });
  await invalidateDebtorsCache();
}

/** Wipe the tracker ledgers (contacts survive; reminders + history are derived). */
export async function resetDebtorsTracker(): Promise<{ invoices: number; collections: number; reminders: number }> {
  const reminders = await prisma.paymentReminder.deleteMany({});
  const collections = await prisma.paymentCollection.deleteMany({});
  // Sheet-received history belongs to the wiped invoices — drop it with them.
  try {
    await (prisma as any).debtorInvoiceReceivedEvent?.deleteMany({});
  } catch { /* pre-migration / storage hiccup */ }
  const invoices = await prisma.debtorInvoice.deleteMany({});
  await invalidateDebtorsCache();
  return {
    invoices: Number((invoices as any)?.count) || 0,
    collections: Number((collections as any)?.count) || 0,
    reminders: Number((reminders as any)?.count) || 0,
  };
}
