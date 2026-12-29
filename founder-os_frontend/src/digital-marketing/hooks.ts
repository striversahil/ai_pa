// digital-marketing/hooks.ts — digital marketing data hooks (components stay render-only).
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchDmProductDatabase, fetchOrderSheetTemplate } from "./api";
import type { DmProductDatabasePayload, OrderSheetTemplatePayload } from "./types";

/** Product Database tab: catalogue + type choices + attachment counts. */
export function useDmProductDatabase() {
  return useLiveQuery<DmProductDatabasePayload>(() => fetchDmProductDatabase(), {
    events: ["product-line", "digital-marketing"],
    pollMs: 60000,
  });
}

/** Base Order Sheet template (editable HTML/CSS) for DM Product Database. */
export function useOrderSheetTemplate() {
  return useLiveQuery<OrderSheetTemplatePayload>(() => fetchOrderSheetTemplate(), {
    events: ["product-line", "digital-marketing"],
  });
}
