// Extracted verbatim from service.ts by scripts/refactor/split-module.mjs.
// service.ts re-exports everything public here, so existing imports keep working.


// ── Scale path: per-product accessors (no full-table load) ──────────────
// The dashboard payload contains products/guide/vendors + counted totals only;
// quotes page via GET /api/product-line/rates (<=500/page). Hot paths (sales
// chat, intake, pricing, spec checks) MUST use these targeted, per-product
// cached queries instead of loading every table.

export interface ProductIndexRow {
  id: string;
  category: string;
  name: string;
  aliases: string[];
  active: boolean;
}

export interface VendorIndexRow {
  id: string;
  name: string;
  vendorType: string;
  location: string | null;
  active: boolean;
}
