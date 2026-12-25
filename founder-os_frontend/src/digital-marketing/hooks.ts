// digital-marketing/hooks.ts — digital marketing data hooks (components stay render-only).
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchDmProductDatabase } from "./api";
import type { DmProductDatabasePayload } from "./types";

/** Product Database tab: catalogue + type choices + attachment counts. */
export function useDmProductDatabase() {
  return useLiveQuery<DmProductDatabasePayload>(() => fetchDmProductDatabase(), {
    events: ["product-line", "digital-marketing"],
    pollMs: 60000,
  });
}
