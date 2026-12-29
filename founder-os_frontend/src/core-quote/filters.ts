// core-quote/filters.ts — quote-list sort + value-filter helpers (pure).
// mirror: founder-os_backend/src/modules/core-quote/facets.ts (sort keys +
// reverse semantics; guard quote-filters-nav).
export type QuoteSortKey =
  | "priority"
  | "newest" | "oldest"
  | "value_desc" | "value_asc"
  | "activity_desc" | "activity_asc"
  | "due";

export const QUOTE_SORT_OPTIONS: Array<{ key: QuoteSortKey; label: string }> = [
  { key: "priority", label: "Priority" },
  { key: "newest", label: "Newest first" },
  { key: "oldest", label: "Oldest first" },
  { key: "value_desc", label: "Value high → low" },
  { key: "value_asc", label: "Value low → high" },
  { key: "activity_desc", label: "Most recently commented" },
  { key: "activity_asc", label: "Least recently commented" },
  { key: "due", label: "Follow-up due first" },
];

/** One-click reverse for a directional sort (priority/due stay as-is). */
export function reverseQuoteSort(sort: string): string {
  switch (sort) {
    case "newest": return "oldest";
    case "oldest": return "newest";
    case "value_desc": return "value_asc";
    case "value_asc": return "value_desc";
    case "activity_desc": return "activity_asc";
    case "activity_asc": return "activity_desc";
    default: return sort === "due" || sort === "priority" ? sort : "newest";
  }
}

export type QuoteValueOp = "above" | "below" | "between";

export interface QuoteValueFilterState {
  op: QuoteValueOp;
  a: string;
  b: string;
}

const amount = (raw: string): number | undefined => {
  const v = String(raw ?? "").trim();
  if (!v) return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Above/Below/Between → inclusive server valueMin/valueMax bounds. */
export function quoteValueBounds(
  op: QuoteValueOp, a: string, b: string,
): { valueMin?: number; valueMax?: number } {
  const x = amount(a);
  const y = amount(b);
  if (op === "above") return x === undefined ? {} : { valueMin: x };
  if (op === "below") return x === undefined ? {} : { valueMax: x };
  const lo = x !== undefined && y !== undefined ? Math.min(x, y) : x ?? y;
  const hi = x !== undefined && y !== undefined ? Math.max(x, y) : undefined;
  return {
    ...(lo !== undefined ? { valueMin: lo } : {}),
    ...(hi !== undefined ? { valueMax: hi } : {}),
  };
}

/** Human label for an active value chip, e.g. "Value above ₹80,000". */
export function quoteValueLabel(op: QuoteValueOp, a: string, b: string): string {
  const fmt = (v: string) => {
    const n = amount(v);
    return n === undefined ? v : `₹${Math.round(n).toLocaleString("en-IN")}`;
  };
  const x = amount(a);
  const y = amount(b);
  if (op === "between") {
    if (x !== undefined && y !== undefined) {
      const lo = Math.min(x, y); const hi = Math.max(x, y);
      return `Value ₹${Math.round(lo).toLocaleString("en-IN")}–₹${Math.round(hi).toLocaleString("en-IN")}`;
    }
    return x !== undefined ? `Value above ${fmt(a)}` : `Value below ${fmt(b)}`;
  }
  return `Value ${op} ${fmt(a)}`;
}
