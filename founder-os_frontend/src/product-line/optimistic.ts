// optimistic.ts — pure local patches so the catalogue UI paints instantly.
//
// Every function returns a NEW object and never mutates its input, so it can be
// handed straight to a live query's `setData`. The server response later
// replaces the guess (or a refetch does), so a wrong patch can only ever be
// visible for one round trip.
//
// Two coupled datasets are patched together (the dashboard reads BOTH):
//   · `LiveCatalog` — the typed catalogue the editors/export use;
//   · `Payload`     — product rows + `guide[productId]` the editor edits.
// mirror-by-shape: the server is authoritative for both; see
// founder-os_backend/src/automations/product-line/catalog-live.ts
import type { GuideRow, KypProduct, KypSpec, LiveCatalog, Payload, ProductRow } from "./types";
import type { GuideWrite } from "./api";
import { parseConditions } from "./spec-conditions";

const errless = <T,>(v: T): T | undefined => v;

/** Enum text (`enumJson` column) → members. */
export function enumOf(raw?: string | null): string[] | undefined {
  if (!raw) return undefined;
  try {
    const v = JSON.parse(raw);
    const list = Array.isArray(v) ? v.map(String).filter(Boolean) : [];
    return list.length ? list : undefined;
  } catch {
    const list = String(raw).split(",").map((s) => s.trim()).filter(Boolean);
    return list.length ? list : undefined;
  }
}

/** Stored default (JSON text) → the typed value a new quote starts with. */
export function defaultOf(raw?: string | null): string | number | boolean | undefined {
  if (raw === null || raw === undefined || raw === "") return undefined;
  try {
    const v = JSON.parse(raw);
    return typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? v : undefined;
  } catch {
    return String(raw);
  }
}

/** The catalogue's typed spec for one guide row. */
export function specFromGuideRow(row: GuideRow): KypSpec {
  const prop: KypSpec = {
    type: ((row.type as KypSpec["type"]) ?? "string") as KypSpec["type"],
    label: row.question,
  };
  const list = enumOf(row.enumJson);
  if (list) prop.enum = list;
  if (typeof row.minNum === "number") prop.min = row.minNum;
  if (typeof row.maxNum === "number") prop.max = row.maxNum;
  const dflt = defaultOf(row.defaultValue);
  if (dflt !== undefined) prop.default = dflt;
  return prop;
}

/** Body → the row as the server would return it (best local guess). */
export function mergeGuideRow(row: GuideRow, body: GuideWrite): GuideRow {
  const next: GuideRow = { ...row };
  if (body.question !== undefined) next.question = body.question;
  if (body.guideNote !== undefined) next.guideNote = body.guideNote ?? null;
  if (body.sortOrder !== undefined) next.sortOrder = body.sortOrder;
  if (body.isRequired !== undefined) next.isRequired = body.isRequired;
  if (body.type !== undefined) next.type = body.type;
  if (body.enum !== undefined) next.enumJson = body.enum && body.enum.length ? JSON.stringify(body.enum) : null;
  if (body.min !== undefined) next.minNum = body.min;
  if (body.max !== undefined) next.maxNum = body.max;
  if (body.default !== undefined) {
    next.defaultValue = body.default === null ? null : JSON.stringify(body.default);
  }
  if (body.conditions !== undefined) {
    const bounds = Array.isArray(row.condition) ? row.condition.filter((r: any) => r?.effect === undefined) : [];
    next.condition = [...bounds, ...(body.conditions ?? [])] as unknown as Record<string, unknown>;
  }
  return next;
}

/** A brand-new guide row as it will look the moment the server answers. */
export function draftGuideRow(productId: string, body: GuideWrite, index: number): GuideRow {
  return {
    id: `pending-${index}-${String(body.question ?? "spec")}`,
    productId,
    attrKey: String(body.question ?? "spec").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48) || "attr",
    question: String(body.question ?? ""),
    guideNote: body.guideNote ?? null,
    sortOrder: body.sortOrder ?? index,
    isRequired: body.isRequired !== false,
    condition: (body.conditions ?? []) as unknown as Record<string, unknown>,
    type: body.type ?? "string",
    enumJson: body.enum && body.enum.length ? JSON.stringify(body.enum) : null,
    minNum: body.min ?? null,
    maxNum: body.max ?? null,
    defaultValue: body.default === undefined || body.default === null ? null : JSON.stringify(body.default),
    active: body.active !== false,
  };
}

const sortRows = (rows: GuideRow[]) => [...rows].sort((a, b) => a.sortOrder - b.sortOrder);

/**
 * Insert/replace one spec in the typed catalogue: props, required list AND the
 * conditional rules (the quote drawer reads those straight off the catalogue, so
 * a condition edit must land here too or the drawer stays stale).
 */
export function catalogWithGuide(cat: LiveCatalog, productId: string, row: GuideRow): LiveCatalog {
  return {
    ...cat,
    products: cat.products.map((p) => {
      if (p.id !== productId) return p;
      const props = { ...p.props, [row.attrKey]: specFromGuideRow(row) };
      const required = row.isRequired
        ? [...new Set([...p.required, row.attrKey])]
        : p.required.filter((k) => k !== row.attrKey);
      const elsewhere = (p.conditions ?? []).filter((c) => c.key !== row.attrKey);
      const conditions = [...elsewhere, ...parseConditions(row.condition, row.attrKey)];
      return { ...p, props, required, conditions };
    }),
  };
}

/** Drop one spec from the typed catalogue (and any rule that referenced it). */
export function catalogWithoutGuide(cat: LiveCatalog, productId: string, attrKey: string): LiveCatalog {
  return {
    ...cat,
    products: cat.products.map((p) => {
      if (p.id !== productId) return p;
      const props = { ...p.props };
      delete props[attrKey];
      return {
        ...p,
        props,
        required: p.required.filter((k) => k !== attrKey),
        conditions: (p.conditions ?? []).filter((c) => c.key !== attrKey && c.whenKey !== attrKey),
      };
    }),
  };
}

/** Upsert/remove one spec in the payload's per-product guide. */
export function payloadWithGuide(payload: Payload, productId: string, row: GuideRow, mode: "upsert" | "remove"): Payload {
  const guide = { ...(payload.guide ?? {}) };
  const rows = guide[productId] ?? [];
  const byId = new Map(rows.map((r) => [r.id, r]));
  const byKey = new Map(rows.map((r) => [r.attrKey, r]));
  if (mode === "remove") {
    const drop = byId.get(row.id) ?? byKey.get(row.attrKey);
    if (drop) {
      byId.delete(drop.id);
      byKey.delete(drop.attrKey);
    }
  } else if (byId.has(row.id)) {
    byId.set(row.id, row);
    byKey.set(row.attrKey, row);
  } else if (byKey.has(row.attrKey)) {
    const prev = byKey.get(row.attrKey)!;
    byId.set(prev.id, { ...row, id: prev.id });
    byKey.set(row.attrKey, { ...row, id: prev.id });
  } else {
    byId.set(row.id, row);
    byKey.set(row.attrKey, row);
  }
  guide[productId] = sortRows([...byId.values()]);
  const guideCount = guide[productId].length;
  return {
    ...payload,
    guide,
    products: (payload.products ?? []).map((p) => (p.id === productId ? { ...p, guideCount } : p)),
  };
}

/** Rewrite the spec order for one product (drag). */
export function withGuideOrder(cat: LiveCatalog, payload: Payload, productId: string, ids: string[]): { cat: LiveCatalog; payload: Payload } {
  const order = new Map(ids.map((id, i) => [id, i]));
  const rows = payload.guide?.[productId] ?? [];
  const next = sortRows(rows.map((r) => (order.has(r.id) ? { ...r, sortOrder: order.get(r.id)! } : r)));
  const props: Record<string, KypSpec> = {};
  for (const r of next) props[r.attrKey] = specFromGuideRow(r);
  return {
    cat: {
      ...cat,
      products: cat.products.map((p) => (p.id === productId ? { ...p, props, required: p.required.filter((k) => k in props) } : p)),
    },
    payload: { ...payload, guide: { ...(payload.guide ?? {}), [productId]: next } },
  };
}

/** Upsert/remove a product row in the typed catalogue. */
export function catalogWithProduct(cat: LiveCatalog, product: KypProduct): LiveCatalog {
  const exists = cat.products.some((p) => p.id === product.id);
  const products = exists ? cat.products.map((p) => (p.id === product.id ? product : p)) : [...cat.products, product];
  const categories = [...new Set([...cat.categories, product.category])].sort();
  return { ...cat, products, categories };
}

export function catalogWithoutProduct(cat: LiveCatalog, productId: string): LiveCatalog {
  return { ...cat, products: cat.products.filter((p) => p.id !== productId) };
}

export function payloadWithProduct(payload: Payload, row: ProductRow): Payload {
  const exists = (payload.products ?? []).some((p) => p.id === row.id);
  return {
    ...payload,
    products: exists ? (payload.products ?? []).map((p) => (p.id === row.id ? { ...p, ...row } : p)) : [...(payload.products ?? []), row],
  };
}

export function payloadWithoutProduct(payload: Payload, productId: string): Payload {
  const guide = { ...(payload.guide ?? {}) };
  delete guide[productId];
  return { ...payload, products: (payload.products ?? []).filter((p) => p.id !== productId), guide };
}

/** A product row for a just-created product (server id/key filled in after). */
export function draftProductRow(id: string, body: Record<string, unknown>, key: string): ProductRow & { key: string } {
  return {
    id,
    key,
    category: String(body.category ?? ""),
    name: String(body.name ?? ""),
    aliases: Array.isArray(body.aliases) ? body.aliases.map(String) : [],
    active: body.active !== false,
    guideCount: 0,
    rateCount: 0,
    bestPrice: null,
    attachmentCount: 0,
  };
}

export { errless };