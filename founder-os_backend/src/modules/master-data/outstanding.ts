/**
 * Customer Master ↔ Debtors Tracker bridge.
 *
 * The master drawer only knows `core_customer.id`; receivables live on
 * `PaymentCustomer` (normalized-name key). Resolve the link by the mapper's
 * stored `masterCustomerId`, then the exact name key, then a UNIQUE phone/e-mail
 * hit — never a fuzzy guess when money is involved.
 */
import { prisma } from '../../shared/prisma';
import { getDebtorsTrackerData } from '../../automations/debtors-tracker/payload';
import { getCustomerLedger } from '../../automations/debtors-tracker/customer-ledger';
import { customerKeyOf, updateCustomerSituation, type CustomerContact } from '../../automations/debtors-tracker/customers';
import type { CustomerAgeingRow, CustomerLedger } from '../../automations/debtors-tracker/types';
import { mirrorSituationPromise } from '../core/finance';
import { getCustomerDetail, MasterDataError } from './service';

export interface MasterOutstanding {
  matched: boolean;
  customerKey: string;
  customer: CustomerAgeingRow | null;
}

function last10(raw: unknown): string {
  const d = String(raw ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
}

async function resolveDebtorKey(id: string): Promise<{ key: string; detail: Awaited<ReturnType<typeof getCustomerDetail>> }> {
  const detail = await getCustomerDetail(id);
  const rows: any[] = await prisma.paymentCustomer.findMany({}) as any[];
  if (!rows.length) return { key: '', detail };

  const byMaster = rows.find((r) => String(r.masterCustomerId || '') === detail.id);
  if (byMaster) return { key: String(byMaster.customerKey || ''), detail };

  const wanted = new Set([detail.company, detail.name].filter(Boolean).map((v) => customerKeyOf(String(v))));
  const byKey = rows.find((r) => wanted.has(String(r.customerKey || '')));
  if (byKey) return { key: String(byKey.customerKey || ''), detail };

  const phones = new Set([...detail.phones].map(last10).filter(Boolean));
  const emails = new Set([...detail.emails].map((e) => String(e).trim().toLowerCase()).filter(Boolean));
  const hits = rows.filter((r) => {
    const key = last10(r.phone);
    const email = String(r.email || '').trim().toLowerCase();
    return (!!key && phones.has(key)) || (!!email && emails.has(email));
  });
  const unique = new Set(hits.map((r) => String(r.customerKey || '')));
  return { key: unique.size === 1 ? [...unique][0] : '', detail };
}

export async function getOutstandingForMaster(id: string): Promise<MasterOutstanding> {
  const { key } = await resolveDebtorKey(id);
  if (!key) return { matched: false, customerKey: '', customer: null };
  const data = await getDebtorsTrackerData();
  const customer = (data.customers ?? []).find((r) => r.customerKey === key) ?? null;
  return { matched: !!customer, customerKey: key, customer };
}

export async function getLedgerForMaster(id: string, asOf?: string | null): Promise<CustomerLedger> {
  const { key } = await resolveDebtorKey(id);
  if (!key) throw new MasterDataError('This client is not linked to a receivables account', 404);
  return getCustomerLedger(key, { asOf: asOf ?? null });
}

export async function saveSituationForMaster(
  id: string, patch: Record<string, unknown>, actor: string,
): Promise<{ customerKey: string; contact: CustomerContact }> {
  const { key } = await resolveDebtorKey(id);
  if (!key) throw new MasterDataError('This client is not linked to a receivables account', 404);
  const clean: Record<string, unknown> = {};
  for (const field of ['situation', 'situationRemarks', 'promisedDays', 'promisedDate']) {
    if (field in patch) clean[field] = patch[field];
  }
  const contact = await updateCustomerSituation(key, clean, actor);
  try { await mirrorSituationPromise(key); } catch { /* non-fatal, same as the tracker route */ }
  return { customerKey: key, contact };
}