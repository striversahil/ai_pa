// order-sheet/api.ts — rendered Product Order Sheet HTTP surface.
import { api } from "@/api/client";

export interface OrderSheetRenderPayload {
  html: string;
  selectedType: string;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
  product: { id: string; key: string; label: string; category: string };
  orderSheetEnabled: boolean;
}

export const fetchOrderSheet = (productId: string, type = "") =>
  api.get<OrderSheetRenderPayload>(
    `/order-sheets/${encodeURIComponent(productId)}${type ? `?type=${encodeURIComponent(type)}` : ""}`,
  );
