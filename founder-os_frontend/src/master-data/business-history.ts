// business-history.ts — a client's per-year accepted/declined business history.
//
// Frontend mirror of the backend domain module. The source of truth is
// resources/json/Brindavan_Udyog_Client_History_KYP.json: one entry per client,
// then per year, with item_accepted/{items,business_value} and
// item_declined/{items}. This module normalises BOTH that raw shape and the
// compact stored shape to ONE contract:
//
//   { v: 1, remarks?: string, years: {
//       "2026": {
//         accepted: { "<category>": { valuePaise: 612000, items: ["…"] } },
//         declined: { "<category>": { items: ["…"] } },
//       },
//   } }
//
// Paise integers (never formatted rupees), empty buckets omitted, and the
// display allowlist is the founder's complete 11-category range (2026-12-06).
// `miscellaneous` is legacy Zoho noise: it is preserved in storage but never
// rendered, so the column keeps every historical line.
//
// MIRROR: founder-os_backend/src/modules/master-data/business-history.ts —
// keep the types, parsing, normalisation and selectors in lockstep. Guard
// scripts/guards/master-business-history.test.mjs compares both bundles.

export const BUSINESS_HISTORY_VERSION = 1 as const;

/** The complete display range given by the founder (2026-12-06). */
export const DISPLAY_CATEGORIES = [
  "conveying_accessories",
  "jet_filter_accessories",
  "magnets_and_separators",
  "miscellaneous_mill_spares",
  "perforated_sheets",
  "pipe_and_duct_accessories",
  "plansifter_accessories",
  "power_transmission_elements",
  "purifier_accessories",
  "roller_mill_accessories",
  "scourer_and_destoner_wire_mesh",
] as const;

export type DisplayCategory = (typeof DISPLAY_CATEGORIES)[number];
export const DISPLAY_CATEGORY_SET: ReadonlySet<string> = new Set(DISPLAY_CATEGORIES);

export interface BusinessHistoryAccepted {
  /** Integer paise; ₹6,120.00 is 612000. */
  valuePaise: number;
  items: string[];
}

export interface BusinessHistoryDeclined {
  /** Declines carry no value in the source; the object leaves room for it. */
  items: string[];
}

export interface BusinessHistoryYear {
  accepted: Record<string, BusinessHistoryAccepted>;
  declined: Record<string, BusinessHistoryDeclined>;
}

export interface BusinessHistory {
  v: typeof BUSINESS_HISTORY_VERSION;
  remarks?: string;
  years: Record<string, BusinessHistoryYear>;
}

export interface BusinessHistoryCard {
  category: DisplayCategory;
  accepted: BusinessHistoryAccepted | null;
  declined: BusinessHistoryDeclined | null;
}

export interface BusinessHistoryYearEntry {
  year: string;
  accepted: BusinessHistoryAccepted | null;
  declined: BusinessHistoryDeclined | null;
}

const MAX_YEARS = 60;
const MAX_CATEGORIES_PER_YEAR = 40;
const MAX_ITEMS_PER_BUCKET = 500;
const MAX_ITEM_CHARS = 4000;
const MAX_REMARKS = 2000;
const MAX_PAISE = 1_000_000_000_000_000;
const SLUG = /^[a-z][a-z0-9_]{0,63}$/;
const YEAR = /^(19|20)\d{2}$/;
const RESERVED = new Set(["__proto__", "constructor", "prototype"]);

export function emptyBusinessHistory(): BusinessHistory {
  return { v: BUSINESS_HISTORY_VERSION, years: {} };
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cleanText(value: unknown, max: number): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function validSlug(key: string): boolean {
  return SLUG.test(key) && !RESERVED.has(key);
}

function paise(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_PAISE, Math.floor(n));
}

function rupeesToPaise(value: unknown): number {
  const n = Number(String(value ?? "").replace(/[^0-9.-]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MAX_PAISE, Math.round(n * 100));
}

function items(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (out.length >= MAX_ITEMS_PER_BUCKET) break;
    const text = cleanText(raw, MAX_ITEM_CHARS);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

function acceptedEntry(value: unknown): BusinessHistoryAccepted | null {
  const raw = record(value);
  if (!raw) return null;
  const list = items(raw.items);
  const valuePaise = "valuePaise" in raw ? paise(raw.valuePaise) : rupeesToPaise(raw.business_value);
  if (list.length === 0 && valuePaise === 0) return null;
  return { valuePaise, items: list };
}

function declinedEntry(value: unknown): BusinessHistoryDeclined | null {
  const raw = record(value);
  if (!raw) return null;
  const list = items(raw.items);
  return list.length > 0 ? { items: list } : null;
}

function acceptedMap(value: unknown): Record<string, BusinessHistoryAccepted> {
  const raw = record(value);
  const out: Record<string, BusinessHistoryAccepted> = {};
  if (!raw) return out;
  let count = 0;
  for (const key of Object.keys(raw).sort()) {
    if (count >= MAX_CATEGORIES_PER_YEAR) break;
    if (!validSlug(key)) continue;
    const entry = acceptedEntry(raw[key]);
    if (!entry) continue;
    out[key] = entry;
    count++;
  }
  return out;
}

function declinedMap(value: unknown): Record<string, BusinessHistoryDeclined> {
  const raw = record(value);
  const out: Record<string, BusinessHistoryDeclined> = {};
  if (!raw) return out;
  let count = 0;
  for (const key of Object.keys(raw).sort()) {
    if (count >= MAX_CATEGORIES_PER_YEAR) break;
    if (!validSlug(key)) continue;
    const entry = declinedEntry(raw[key]);
    if (!entry) continue;
    out[key] = entry;
    count++;
  }
  return out;
}

/** Raw KYP clients carry year keys at the root (zoho_id + remarks alongside). */
function rawYears(root: Record<string, unknown>): Record<string, unknown> | null {
  const years: Record<string, unknown> = {};
  for (const key of Object.keys(root)) {
    if (!YEAR.test(key)) continue;
    if (record(root[key])) years[key] = root[key];
  }
  return Object.keys(years).length > 0 ? years : null;
}

/** Accept a canonical envelope, a raw KYP client, or an already-parsed object. */
export function normalizeBusinessHistory(value: unknown): BusinessHistory {
  const root = record(value);
  if (!root) return emptyBusinessHistory();
  const yearsRaw = record(root.years) ?? rawYears(root);
  if (!yearsRaw) return emptyBusinessHistory();

  const years: Record<string, BusinessHistoryYear> = {};
  let count = 0;
  for (const year of Object.keys(yearsRaw).sort().reverse()) {
    if (count >= MAX_YEARS) break;
    if (!YEAR.test(year)) continue;
    const raw = record(yearsRaw[year]);
    if (!raw) continue;
    const accepted = acceptedMap(raw.accepted ?? raw.item_accepted);
    const declined = declinedMap(raw.declined ?? raw.item_declined);
    if (Object.keys(accepted).length === 0 && Object.keys(declined).length === 0) continue;
    years[year] = { accepted, declined };
    count++;
  }

  const out: BusinessHistory = { v: BUSINESS_HISTORY_VERSION, years };
  const remarks = cleanText(root.remarks, MAX_REMARKS);
  if (remarks) out.remarks = remarks;
  return out;
}

/** Parse the D1 TEXT column (tolerant: invalid JSON is an empty history). */
export function parseBusinessHistory(value: unknown): BusinessHistory {
  if (typeof value === "string") {
    if (value.trim() === "") return emptyBusinessHistory();
    try {
      return normalizeBusinessHistory(JSON.parse(value));
    } catch {
      return emptyBusinessHistory();
    }
  }
  return normalizeBusinessHistory(value);
}

/** Seed-only alias: a raw KYP client → the compact stored document. */
export function encodeClientHistory(value: unknown): BusinessHistory {
  return normalizeBusinessHistory(value);
}

export function isDisplayCategory(category: string): category is DisplayCategory {
  return DISPLAY_CATEGORY_SET.has(category);
}

/** Display years newest-first; a year with only hidden categories is skipped. */
export function businessYears(history: BusinessHistory | null | undefined): string[] {
  const out: string[] = [];
  if (!history) return out;
  for (const year of Object.keys(history.years)) {
    if (!YEAR.test(year)) continue;
    const row = history.years[year];
    if (!row) continue;
    const hasDisplay = Object.keys(row.accepted).some(isDisplayCategory)
      || Object.keys(row.declined).some(isDisplayCategory);
    if (hasDisplay) out.push(year);
  }
  return out.sort().reverse();
}

/** Accepted cards (value desc) then declined-only cards (canonical order). */
export function categoryCards(
  history: BusinessHistory | null | undefined,
  year: string,
): BusinessHistoryCard[] {
  const row = history?.years?.[year];
  if (!row) return [];
  const accepted: BusinessHistoryCard[] = [];
  const declined: BusinessHistoryCard[] = [];
  for (const category of DISPLAY_CATEGORIES) {
    const value = row.accepted[category] ?? null;
    const decline = row.declined[category] ?? null;
    if (!value && !decline) continue;
    (value ? accepted : declined).push({ category, accepted: value, declined: decline });
  }
  accepted.sort((a, b) => (b.accepted?.valuePaise ?? 0) - (a.accepted?.valuePaise ?? 0));
  return [...accepted, ...declined];
}

/** Every tracked year this one category appears in (newest first) — modal. */
export function categoryHistory(
  history: BusinessHistory | null | undefined,
  category: string,
): BusinessHistoryYearEntry[] {
  if (!history || !isDisplayCategory(category)) return [];
  const out: BusinessHistoryYearEntry[] = [];
  for (const year of Object.keys(history.years).filter((y) => YEAR.test(y)).sort().reverse()) {
    const row = history.years[year];
    const accepted = row.accepted[category] ?? null;
    const declined = row.declined[category] ?? null;
    if (accepted || declined) out.push({ year, accepted, declined });
  }
  return out;
}

function groupIndian(value: number): string {
  const text = String(value);
  if (text.length <= 3) return text;
  const tail = text.slice(-3);
  const head = text.slice(0, -3);
  return head.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + tail;
}

/** ₹ + Indian grouping + exactly two decimals: 446156994 → ₹44,61,569.94. */
export function formatBusinessValue(valuePaise: number): string {
  const total = Math.max(0, Math.round(Number(valuePaise) || 0));
  const rupees = Math.floor(total / 100);
  const fraction = String(total % 100).padStart(2, "0");
  return `₹${groupIndian(rupees)}.${fraction}`;
}

// ── Display vocabulary (frontend only) ──────────────────────────────────────

/** The founder's 11 categories. `miscellaneous` is deliberately absent. */
export const CATEGORY_LABELS: Record<DisplayCategory, string> = {
  conveying_accessories: "Conveying Accessories",
  jet_filter_accessories: "Jet Filter Accessories",
  magnets_and_separators: "Magnets & Separators",
  miscellaneous_mill_spares: "Miscellaneous Mill Spares",
  perforated_sheets: "Perforated Sheets",
  pipe_and_duct_accessories: "Pipe & Duct Accessories",
  plansifter_accessories: "Plansifter Accessories",
  power_transmission_elements: "Power Transmission Elements",
  purifier_accessories: "Purifier Accessories",
  roller_mill_accessories: "Roller Mill Accessories",
  scourer_and_destoner_wire_mesh: "Scourer & Destoner Wire Mesh",
};

/** Known label, or a title-cased fallback for a future slug. */
export function categoryLabel(category: string): string {
  const known = CATEGORY_LABELS[category as DisplayCategory];
  if (known) return known;
  return category
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}
