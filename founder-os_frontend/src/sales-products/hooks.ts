// sales-products/hooks.ts — live Product Line catalogue for the Sales Products tab.
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchSalesEncyclopedia } from "./api";
import type { SalesEncyclopediaPayload } from "./types";

export function useSalesEncyclopedia() {
  return useLiveQuery<SalesEncyclopediaPayload>(() => fetchSalesEncyclopedia(), {
    events: ["product-line"],
    pollMs: 60000,
  });
}
