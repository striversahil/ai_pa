// order-sheet/hooks.ts — live rendered order sheet for one product/type.
import { useCallback } from "react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchOrderSheet, type OrderSheetRenderPayload } from "./api";

export function useOrderSheet(productId: string, type = "") {
  return useLiveQuery<OrderSheetRenderPayload>(
    useCallback(() => fetchOrderSheet(productId, type), [productId, type]),
    { events: ["product-line"], deps: [productId, type] },
  );
}
