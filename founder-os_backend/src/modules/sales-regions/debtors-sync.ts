// debtors-sync.ts — write Customer Master region changes through to
// master-sourced Debtors Tracker rows (PaymentCustomer + DebtorInvoice).
//
// Only rows whose provenance is `master` are touched. Manual overrides and
// sheet suggestions stay authoritative/reviewable (founder decision); the
// Debtors payload also reads live core_customer.region for master rows, so
// this keeps the stored snapshot, Region map panel and customer ledger aligned.
import { getD1Database } from '../../shared/prisma-d1';

type Db = any;
const dbOf = (db?: Db): Db => db || getD1Database();

export async function syncMasterDebtorsRegion(db: Db | undefined, masterCustomerId: string, region: string): Promise<number> {
  const d = dbOf(db);
  const id = String(masterCustomerId || '').trim();
  if (!d || !id) return 0;
  const next = String(region || '').trim().toUpperCase();
  let changes = 0;
  const c1 = await d.prepare(
    `UPDATE "PaymentCustomer" SET "region" = ?, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "regionSource" = 'master' AND "masterCustomerId" = ? AND COALESCE("region", '') <> ?`,
  ).bind(next, id, next).run().catch(() => null);
  changes += Number(c1?.meta?.changes ?? 0) || 0;
  const c2 = await d.prepare(
    `UPDATE "DebtorInvoice" SET "region" = ?, "updatedAt" = CURRENT_TIMESTAMP
      WHERE "customerName" IN (
        SELECT "customerName" FROM "PaymentCustomer"
         WHERE "regionSource" = 'master' AND "masterCustomerId" = ?
      ) AND COALESCE("region", '') <> ?`,
  ).bind(next, id, next).run().catch(() => null);
  changes += Number(c2?.meta?.changes ?? 0) || 0;
  return changes;
}

export async function syncAllMasterDebtorsRegions(db?: Db): Promise<number> {
  const d = dbOf(db);
  if (!d) return 0;
  let changes = 0;
  const c1 = await d.prepare(
    `UPDATE "PaymentCustomer"
        SET "region" = COALESCE((SELECT c."region" FROM core_customer c WHERE c."id" = "PaymentCustomer"."masterCustomerId"), ''),
            "updatedAt" = CURRENT_TIMESTAMP
      WHERE "regionSource" = 'master'
        AND TRIM(COALESCE("masterCustomerId", '')) <> ''
        AND COALESCE("region", '') <> COALESCE((SELECT c."region" FROM core_customer c WHERE c."id" = "PaymentCustomer"."masterCustomerId"), '')`,
  ).run().catch(() => null);
  changes += Number(c1?.meta?.changes ?? 0) || 0;
  const c2 = await d.prepare(
    `UPDATE "DebtorInvoice"
        SET "region" = COALESCE((SELECT p."region" FROM "PaymentCustomer" p WHERE p."customerName" = "DebtorInvoice"."customerName" AND p."regionSource" = 'master' LIMIT 1), "DebtorInvoice"."region"),
            "updatedAt" = CURRENT_TIMESTAMP
      WHERE EXISTS (SELECT 1 FROM "PaymentCustomer" p WHERE p."customerName" = "DebtorInvoice"."customerName" AND p."regionSource" = 'master')
        AND COALESCE("region", '') <> COALESCE((SELECT p."region" FROM "PaymentCustomer" p WHERE p."customerName" = "DebtorInvoice"."customerName" AND p."regionSource" = 'master' LIMIT 1), '')`,
  ).run().catch(() => null);
  changes += Number(c2?.meta?.changes ?? 0) || 0;
  return changes;
}
