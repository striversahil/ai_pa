"use client";

import type { EnquiryItem } from '@/types';
import { inr, fmtDayYear } from '@/lib/format';
import type { PurchaseRate } from '@/enquiry/api';
import { awaitingPurchase, usePriceFlash } from '@/enquiry/usePurchasePrices';

export function PurchasePriceFlash({ item, enquiryId, onUse }: {
  item: EnquiryItem; enquiryId: string; onUse: (rate: PurchaseRate) => void;
}) {
  const query = usePriceFlash();
  if (!query || !awaitingPurchase(item)) return null;
  const result = query.data?.get(`${enquiryId}:${item.lineId}`);
  if (query.error) return <button type="button" className="text-xs text-amber-600" onClick={query.refresh}>Purchase prices unavailable · Retry</button>;
  if (query.loading) return <p className="text-xs text-[var(--text-tertiary)]">Checking purchase prices…</p>;
  if (!result || result.productId !== item.productId || result.spec !== item.spec || result.name !== item.name || result.qty !== item.qty) return null;
  if (!result.verified) return <p className="text-xs text-[var(--text-secondary)]">Purchase prices · Exact specs not yet verified</p>;
  const { exact, similar } = result;
  const best = exact[0];
  const comparable = best?.unit && exact.every(r => r.unit === best.unit);
  function row(r: PurchaseRate) {
    const used = item.rates?.some(q => q.vendor === r.vendorName && q.rate === r.pricePerUnit && (q.size || '') === r.unit);
    return <li key={r.id} className="space-y-1 border-t border-[var(--border-card)] py-2">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <strong className="break-words">{r.vendorName}</strong>
        <span className="text-[var(--text-secondary)]">{fmtDayYear(r.quotedAt)}{r.moq ? ` · MOQ ${r.moq}` : ''}</span>
        <span className="ml-auto whitespace-nowrap tabular-nums">
          {!!r.discountPercent && <span className="text-[var(--text-secondary)]">{inr(r.pricePerUnit)} − {r.discountPercent}% → </span>}
          <strong>{inr(r.net)}/{r.unit || 'unit unspecified'}</strong>
        </span>
        {!r.differences.length && <button type="button" disabled={used || !r.unit} onClick={() => onUse(r)}
          className="rounded-md bg-emerald-700 px-3 py-1.5 font-bold text-white disabled:opacity-50">{used ? 'Added' : 'Use rate'}</button>}
      </div>
      {r.differences.length > 0 && <p className="font-semibold text-amber-800 dark:text-amber-300">{r.differences.join(' · ')}</p>}
      <p className="break-words text-[var(--text-secondary)]">{Object.entries(r.specs).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join(' · ')}</p>
    </li>;
  }
  return <section className="space-y-1.5 text-xs text-[var(--text-primary)]" aria-label="Purchase prices">
    {best ? <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/5 px-3 pt-2">
      <p className="mb-1 font-bold text-emerald-700 dark:text-emerald-300">Exact match · Purchase prices ({exact.length})</p>
      {comparable && <p className="mb-2">Lowest net purchase: <b>{inr(best.net)}/{best.unit} · {best.vendorName}</b></p>}
      <ul>{exact.map(row)}</ul>
    </div> : <p className="text-[var(--text-secondary)]">No matching purchase price</p>}
    {similar.length > 0 && <details className="rounded-xl border border-amber-500/40 bg-amber-500/5 px-3">
      <summary className="cursor-pointer py-2 font-bold text-amber-800 dark:text-amber-300">Similar variants ({similar.length}) · Reference only</summary>
      <ul>{similar.map(row)}</ul>
    </details>}
  </section>;
}
