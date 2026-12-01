// format.ts — display helpers for stock surfaces (no fetching, no state).
import { inr } from "@/lib/format";
import type { MovementKind, StockStatus } from "./types";

export const fmtQty = (n: number | null | undefined): string => {
  const v = Number(n);
  if (!Number.isFinite(v)) return "0";
  return v.toLocaleString("en-IN", { maximumFractionDigits: 3 });
};

export const money = (n: number | null | undefined): string => inr(Number(n) || 0);

export const STATUS_LABEL: Record<StockStatus, string> = { out: "Out", low: "Low", ok: "OK" };

export function statusClass(status: StockStatus): string {
  if (status === "out") return "bg-[color-mix(in_srgb,var(--color-danger)_14%,transparent)] text-[var(--color-danger)]";
  if (status === "low") return "bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] text-[var(--color-warning)]";
  return "bg-[color-mix(in_srgb,var(--color-success)_13%,transparent)] text-[var(--color-success)]";
}

export const MOVEMENT_LABEL: Record<MovementKind, string> = {
  opening: "Opening",
  "purchase-in": "Purchase in",
  "sales-out": "Sales out",
  transfer: "Transfer",
  adjustment: "Adjustment",
  "return-in": "Return in",
  "scrap-out": "Scrap out",
};

/** Badge tone for a movement kind (in = success, out = danger, special = info). */
export function kindClass(kind: MovementKind): string {
  if (kind === "purchase-in" || kind === "return-in" || kind === "opening") return "text-[var(--color-success)]";
  if (kind === "sales-out" || kind === "scrap-out") return "text-[var(--color-danger)]";
  if (kind === "adjustment") return "text-[var(--color-warning)]";
  return "text-[var(--color-info)]";
}

/** Trim trailing zeros: 12.500 → 12.5, 12.000 → 12. */
export const trimNum = (n: number | null | undefined): string =>
  String(Math.round((Number(n) || 0) * 1e6) / 1e6);
