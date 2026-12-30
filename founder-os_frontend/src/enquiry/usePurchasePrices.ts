import { createContext, useContext } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import { fetchPurchasePrices } from './api';
import type { EnquiryItem } from '@/types';
import { isOpenSpecFlag, itemNeedsRates } from './queue';

/** Mirror: modules/enquiries/purchase-prices.ts */
export function awaitingPurchase(it: EnquiryItem): boolean {
  return !!it.productId && !!it.lineId && !it.aiPending && it.classificationMarked !== 'unclassified'
    && it.finalRate == null && it.kypComplete === true && !it.kypMissing?.length && !isOpenSpecFlag(it) && itemNeedsRates(it);
}

// Prefetch in parallel with the queue. One subscription per desk, not per card.
export function usePurchasePrices() {
  return useLiveQuery(fetchPurchasePrices, {
    events: ['enquiries', 'product-line'], pollMs: 60000, clearOnError: true,
  });
}
const Prices = createContext<ReturnType<typeof usePurchasePrices> | null>(null);
export const PurchasePriceProvider = Prices.Provider;
export const usePriceFlash = () => useContext(Prices);
