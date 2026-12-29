// sales-products/api.ts — Sales → Products HTTP surface.
import { api } from "@/api/client";
import type { SalesEncyclopediaPayload } from "./types";

export const fetchSalesEncyclopedia = () =>
  api.get<SalesEncyclopediaPayload>("/sales/products");
