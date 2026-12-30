// parse.ts — pure parsers/normalizers for the enquiry domain.
//
// Extracted from store.ts (no behavior change). Everything here is pure
// (no I/O): media/rate/thread parsing, money/quantity/ISO coercion, and the
// JSON-column parsers for items + requirements.
import { withLineIds } from "./line-id";
import type {
  Enquiry,
  EnquiryItem,
  EnquiryItemRate,
  EnquiryMedia,
  EnquiryRequirement,
  LoopRecord,
  FlagThreadBy,
  FlagThreadEntry,
} from "./types";
import { migrateItemLoops } from "./loops";
import { normalizeEnquirySource } from "./types";
import { parseItemMedia, MAX_ITEM_MEDIA_URL_CHARS, MAX_ITEM_MEDIA_COUNT } from '../../shared/item-media';
import { parseAiInferredProducts, parseClassificationMark } from './item-meta';
export { parseItemMedia, MAX_ITEM_MEDIA_URL_CHARS, MAX_ITEM_MEDIA_COUNT } from '../../shared/item-media';
export { parseAiInferredProducts, parseClassificationMark } from './item-meta';

const THREAD_BY = new Set(['sales', 'procurement', 'management']);
const THREAD_KIND = new Set(['flag', 'remark', 'fix', 'request', 'quoted']);

export function parseFlagThread(raw: unknown): FlagThreadEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((e: any) => ({
      by: (THREAD_BY.has(String(e?.by)) ? String(e.by) : 'sales') as FlagThreadBy,
      kind: (THREAD_KIND.has(String(e?.kind)) ? String(e.kind) : 'remark') as FlagThreadEntry['kind'],
      text: String(e?.text ?? '').slice(0, 2000),
      at: isoOrUndefined(e?.at) ?? new Date(0).toISOString(),
      media: parseItemMedia(e?.media),
    }))
    .filter((e: FlagThreadEntry) => e.text.trim().length > 0 || (e.media ?? []).length > 0)
    .slice(-50);
}

/** Normalize a visibility value from any writer (forge-proof). */
export function normalizeVisibility(v: unknown): 'sales' | 'procurement' {
  return String(v ?? '').trim().toLowerCase() === 'procurement' ? 'procurement' : 'sales';
}

/** ISO instant passthrough — invalid values dropped. */
export const isoOrUndefined = (v: unknown): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
};

/** Rate-row index passthrough — invalid values dropped. */
export const rateIdxOrUndefined = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isInteger(n) && (n as number) >= 0 ? (n as number) : undefined;
};

/** Quantity keeps digits + units (`3 PCS`); anything without a digit → "". */
export function normalizeQty(v: unknown): string {
  const s = String(v ?? '').trim().slice(0, 120);
  return /\d/.test(s) ? s : '';
}

export function parseDiscountPercent(v: unknown): number | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(String(v).trim());
  if (!Number.isFinite(n) || n < 0 || n > 100) return undefined;
  return Math.round(n * 100) / 100;
}

/** Sales-facing unit of the final rate ("pc", "mtr", "kg / bag"): the
 * Management override the sales desk prints with the shared rate. Short
 * free text, collapsed whitespace — never a number or a vendor. */
export const RATE_UNIT_MAX = 24;
export function parseRateUnit(v: unknown): string | undefined {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, RATE_UNIT_MAX);
  return s || undefined;
}

export function parseItemRates(raw: unknown): EnquiryItemRate[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((r: any) => {
      const specSame = r?.specSame === false ? false : true;
      return {
        vendor: String(r?.vendor ?? '').slice(0, 200),
        rate: strictNum(r?.rate) ?? NaN,
        size: r?.size ? String(r.size).slice(0, 120) : undefined,
        discountPercent: parseDiscountPercent(r?.discountPercent),
        description: r?.description ? String(r.description).slice(0, 2000) : undefined,
        salesNote: r?.salesNote ? String(r.salesNote).slice(0, 2000) : undefined,
        sharedWithSales: r?.sharedWithSales === true ? true : undefined,
        sharedFinalRate: (() => {
          const v = strictNum(r?.sharedFinalRate);
          return v !== undefined && v >= 0 ? v : undefined;
        })(),
        specSame,
        specDiff: !specSame && r?.specDiff ? String(r.specDiff).slice(0, 2000) : undefined,
        references: parseItemMedia(r?.references),
        quotedAt: isoOrUndefined(r?.quotedAt),
      };
    })
    .filter((r) => r.vendor.trim().length > 0 && Number.isFinite(r.rate) && r.rate >= 0)
    .slice(0, 50);
}

/** Strict numeric for money fields: plain digits + optional decimal only.
 *  Strips ₹/commas/spaces first ("₹1,200.50" → 1200.50). Rejects empties
 *  (Number('') is 0!), hex, exponents, trailing words. */
export const strictNum = (v: unknown): number | undefined => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().replace(/[₹\s,]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};

/** Signed variant for MARKUP only: net/below-cost rates carry a negative ₹
 *  markup (final below vendor cost). Same junk rejection as strictNum, but a
 *  leading `-` is accepted. Never use for prices themselves (vendor rate,
 *  final, expected) — those stay non-negative. */
export const strictSignedNum = (v: unknown): number | undefined => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim().replace(/[₹\s,]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};

export const numOrUndefined = (v: unknown): number | undefined => strictNum(v);

/** Signed markup parse (see strictSignedNum). */
export const signedNumOrUndefined = (v: unknown): number | undefined => strictSignedNum(v);

export function parseItems(raw: string | null): EnquiryItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return withLineIds(parsed
      .map((r: any) => ({
        name: String(r?.name ?? '').slice(0, 300),
        qty: normalizeQty(r?.qty).slice(0, 120),
        spec: String(r?.spec ?? '').slice(0, 2000),
        media: parseItemMedia(r?.media),
        category: r?.category ? String(r.category).slice(0, 120) : undefined,
        verbatim: r?.verbatim ? String(r.verbatim).slice(0, 500) : undefined,
        lineId: r?.lineId ? String(r.lineId).slice(0, 80) : undefined,
        productId: r?.productId ? String(r.productId).slice(0, 120) : undefined,
        aiInferredProducts: parseAiInferredProducts(r?.aiInferredProducts),
        classificationMarked: parseClassificationMark(r?.classificationMarked),
        aiSpecRemark: r?.aiSpecRemark ? String(r.aiSpecRemark).slice(0, 500) : undefined,
        aiSpecCheckedAt: isoOrUndefined(r?.aiSpecCheckedAt),
        kypItem: r?.kypItem ? String(r.kypItem).slice(0, 120) : undefined,
        kypMissing: Array.isArray(r?.kypMissing) ? r.kypMissing.slice(0, 25).map((s: any) => String(s).slice(0, 500)) : undefined,
        kypComplete: typeof r?.kypComplete === 'boolean' ? r.kypComplete : undefined,
        specValues: r?.specValues,
        rates: parseItemRates(r?.rates),
        selectedVendor: r?.selectedVendor ? String(r.selectedVendor).slice(0, 200) : undefined,
        selectedRateIdx: rateIdxOrUndefined(r?.selectedRateIdx),
        markup: signedNumOrUndefined(r?.markup),
        finalRate: numOrUndefined(r?.finalRate),
        rateUnit: parseRateUnit(r?.rateUnit),
        finalDiscountPercent: parseDiscountPercent(r?.finalDiscountPercent),
        finalVendorDiscountPercent: parseDiscountPercent(r?.finalVendorDiscountPercent),
        discountReviewSkippedAt: isoOrUndefined(r?.discountReviewSkippedAt),
        finalizedAt: isoOrUndefined(r?.finalizedAt),
        rateAvailable: r?.rateAvailable === true,
        rateAvailableNote: r?.rateAvailableNote ? String(r.rateAvailableNote).slice(0, 500) : undefined,
        rateAvailableAt: isoOrUndefined(r?.rateAvailableAt),
        notAvailable: r?.notAvailable === true,
        notAvailableReason: r?.notAvailableReason ? String(r.notAvailableReason).slice(0, 500) : undefined,
        notAvailableAt: isoOrUndefined(r?.notAvailableAt),
        internalRates: r?.internalRates === true,
        internalRatesAt: isoOrUndefined(r?.internalRatesAt),
        // Legacy rows migrate on read: old text flags/requests/threads become
        // explicit loop records (idempotent — migrated rows pass through).
        loops: migrateItemLoops(r),
        aiPending: r?.aiPending === true ? true : undefined,
        expectedRate: numOrUndefined(r?.expectedRate),
        expectedNote: r?.expectedNote ? String(r.expectedNote).slice(0, 500) : undefined,
      }))
      .filter((r: EnquiryItem) => r.name.trim() || r.qty.trim() || r.spec.trim() || r.media.length > 0 || (r.rates ?? []).length > 0)
      .slice(0, 100));
  } catch {
    return [];
  }
}

export function parseRequirements(raw: string | null): EnquiryRequirement[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((r: any) => (typeof r === "string" ? { text: r } : { text: String(r?.text ?? ""), imageUrl: r?.imageUrl || undefined }))
      .filter((r: EnquiryRequirement) => r.text.trim().length > 0);
  } catch {
    return [];
  }
}

/** Request-body → writable enquiry fields (whitelist + coerce). Pure input
 *  normalization for create/update: drops unknown keys, clamps lengths,
 *  parses nested item rows. Moved verbatim from routes.ts (Phase-1 split). */
export function pickEnquiryFields(data: any): Partial<Enquiry> | null {
  const map: any = {
    enquiryNumber: "enquiryNumber", sourceLead: "sourceLead", location: "location",
    clientCompany: "clientCompany", contactName: "contactName",
    contactEmail: "contactEmail", contactPhone: "contactPhone",
    title: "title", description: "description",
    priority: "priority", status: "status", assignedAgentId: "assignedAgentId",
    fieldStaffId: "fieldStaffId",
    imageUrls: "imageUrls", activities: "activities",
  };
  const out: any = {};
  for (const [k, v] of Object.entries(map)) {
    if (data[k] !== undefined) out[k] = data[k];
  }
  // Source is editable (drives the label); the daily number is server-assigned
  // and never client-writable.
  if (data.source !== undefined) out.source = normalizeEnquirySource(data.source);
  if (data.additionalRequirements !== undefined) {
    out.additionalRequirements = (Array.isArray(data.additionalRequirements) ? data.additionalRequirements : [])
      .map((r: any) => (typeof r === "string" ? { text: r } : { text: String(r?.text ?? ""), imageUrl: r?.imageUrl || undefined }))
      .filter((r: any) => r.text.trim().length > 0);
  }
  if (data.items !== undefined) {
    const parseDiscount = (v: unknown): number | undefined => {
      if (v === undefined || v === null || v === '') return undefined;
      const n = Number(String(v).trim());
      if (!Number.isFinite(n) || n < 0 || n > 100) return undefined;
      return Math.round(n * 100) / 100;
    };
    out.items = (Array.isArray(data.items) ? data.items : [])
      .map((r: any) => ({
        name: String(r?.name ?? '').slice(0, 300),
        qty: normalizeQty(r?.qty).slice(0, 120),
        spec: String(r?.spec ?? '').slice(0, 2000),
        media: parseItemMedia(r?.media),
        category: r?.category ? String(r.category).slice(0, 120) : undefined,
        verbatim: r?.verbatim ? String(r.verbatim).slice(0, 500) : undefined,
        lineId: r?.lineId ? String(r.lineId).slice(0, 80) : undefined,
        productId: r?.productId ? String(r.productId).slice(0, 120) : undefined,
        aiInferredProducts: parseAiInferredProducts(r?.aiInferredProducts),
        classificationMarked: parseClassificationMark(r?.classificationMarked),
        aiSpecRemark: r?.aiSpecRemark ? String(r.aiSpecRemark).slice(0, 500) : undefined,
        aiSpecCheckedAt: isoOrUndefined(r?.aiSpecCheckedAt),
        rates: parseItemRates(r?.rates),
        selectedVendor: r?.selectedVendor ? String(r.selectedVendor).slice(0, 200) : undefined,
        selectedRateIdx: rateIdxOrUndefined(r?.selectedRateIdx),
        markup: signedNumOrUndefined(r?.markup),
        finalRate: numOrUndefined(r?.finalRate),
        rateUnit: parseRateUnit(r?.rateUnit),
        finalDiscountPercent: parseDiscount(r?.finalDiscountPercent),
        finalVendorDiscountPercent: parseDiscount(r?.finalVendorDiscountPercent),
        discountReviewSkippedAt: isoOrUndefined(r?.discountReviewSkippedAt),
        finalizedAt: isoOrUndefined(r?.finalizedAt),
        specIssue: r?.specIssue ? String(r.specIssue).slice(0, 2000) : undefined,
        specFlaggedAt: isoOrUndefined(r?.specFlaggedAt),
        rateAvailable: r?.rateAvailable === true,
        rateAvailableNote: r?.rateAvailableNote ? String(r.rateAvailableNote).slice(0, 500) : undefined,
        rateAvailableAt: isoOrUndefined(r?.rateAvailableAt),
        notAvailable: (r as any)?.notAvailable !== undefined ? (r as any).notAvailable === true : undefined,
        notAvailableReason: (r as any)?.notAvailableReason !== undefined ? String((r as any).notAvailableReason).slice(0, 500) : undefined,
        notAvailableAt: isoOrUndefined((r as any)?.notAvailableAt),
        notAvailableRequested: (r as any)?.notAvailableRequested !== undefined ? String((r as any).notAvailableRequested).slice(0, 500) : undefined,
        notAvailableRequestedAt: isoOrUndefined((r as any)?.notAvailableRequestedAt),
        internalRates: r?.internalRates === true,
        internalRatesAt: isoOrUndefined(r?.internalRatesAt),
        // ""-preserving: management withdraws a rate request by saving an
        // explicit empty string (mirrors variationRequest below). Absent =
        // leave stored; answering procurement clears via rate change.
        ratesRequested: (r as any)?.ratesRequested !== undefined ? String((r as any).ratesRequested).slice(0, 500) : undefined,
        ratesRequestedAt: isoOrUndefined(r?.ratesRequestedAt),
        // ""-preserving (unlike the fields above): sales withdraws a
        // variation request by saving an explicit empty string.
        variationRequest: (r as any)?.variationRequest !== undefined ? String((r as any).variationRequest).slice(0, 500) : undefined,
        variationRequestMedia: (r as any)?.variationRequestMedia !== undefined ? parseItemMedia((r as any).variationRequestMedia) : undefined,
        // Sales-query routing (management ↔ procurement): explicit marker,
        // scope-enforced in normalizeItemWrites (privileged only; other
        // roles follow stored). '' = clear alongside the request.
        queryWith: (r as any)?.queryWith !== undefined
          ? ((r as any).queryWith === 'procurement' ? 'procurement' : (r as any).queryWith === 'management' ? 'management' : '')
          : undefined,
        // Explicit management answer marker (privileged only): the reply
        // text rides in the appended thread remark; this flag authorizes the
        // clear + resolved stamp. Never persisted.
        queryAnswer: (r as any)?.queryAnswer === true ? true : undefined,
        // Deterministic loop verbs (open/answer/forward/withdraw/reject).
        // Validated + permission-checked in normalizeItemWrites; the bridge
        // above keeps older clients working. Never persisted as-is.
        loopOpen: (r as any)?.loopOpen !== undefined ? {
          kind: String((r as any)?.loopOpen?.kind ?? ''),
          text: String((r as any)?.loopOpen?.text ?? '').slice(0, 2000),
          media: (r as any)?.loopOpen?.media !== undefined ? parseItemMedia((r as any)?.loopOpen?.media) : undefined,
        } : undefined,
        loopAnswer: (r as any)?.loopAnswer !== undefined ? {
          id: String((r as any)?.loopAnswer?.id ?? '').slice(0, 64),
          text: String((r as any)?.loopAnswer?.text ?? '').slice(0, 2000),
          media: (r as any)?.loopAnswer?.media !== undefined ? parseItemMedia((r as any)?.loopAnswer?.media) : undefined,
          ...(Array.isArray((r as any)?.loopAnswer?.answers) ? {
            answers: (r as any).loopAnswer.answers.slice(0, 25).map((a: any) => ({
              ...(a?.key ? { key: String(a.key).slice(0, 120) } : {}),
              ...(a?.question ? { question: String(a.question).slice(0, 2000) } : {}),
              answer: String(a?.answer ?? '').slice(0, 2000),
            })),
          } : {}),
        } : undefined,
        loopForward: (r as any)?.loopForward !== undefined ? {
          id: String((r as any)?.loopForward?.id ?? '').slice(0, 64),
          to: String((r as any)?.loopForward?.to ?? ''),
          // Management may edit a procurement spec draft before transmitting
          // it to Sales; media is ""-preserving via presence (empty clears).
          ...((r as any)?.loopForward?.text !== undefined
            ? { text: String((r as any).loopForward.text).slice(0, 2000) }
            : {}),
          ...((r as any)?.loopForward?.media !== undefined
            ? { media: parseItemMedia((r as any).loopForward.media) }
            : {}),
        } : undefined,
        loopWithdraw: (r as any)?.loopWithdraw !== undefined ? {
          id: String((r as any)?.loopWithdraw?.id ?? '').slice(0, 64),
        } : undefined,
        loopReject: (r as any)?.loopReject !== undefined ? {
          id: String((r as any)?.loopReject?.id ?? '').slice(0, 64),
          text: String((r as any)?.loopReject?.text ?? '').slice(0, 500),
        } : undefined,
        thread: parseFlagThread(r?.thread),
        threadResolved: (r as any)?.threadResolved === true ? true : (r as any)?.threadResolved === false ? false : undefined,
        threadResolvedBy: (r as any)?.threadResolvedBy ? String((r as any).threadResolvedBy).slice(0, 20) : undefined,
        threadResolvedAt: isoOrUndefined((r as any)?.threadResolvedAt),
        // Detail-view "Add via AI" flag — the GH intake action replaces
        // these raw rows with vision-split lines (applyIntakeBulkResult).
        // Dropped here, the runner computes lines the merge then discards.
        aiPending: r?.aiPending === true ? true : undefined,
        // Sales-owned negotiation target (client-expected price + note).
        expectedRate: numOrUndefined(r?.expectedRate),
        expectedNote: r?.expectedNote ? String(r.expectedNote).slice(0, 500) : undefined,
        // Explicit rate-removal marker (both rate-delete buttons send it).
        // The ONLY path that deletes a stored quote — a filtered rates array
        // alone removes nothing (union rule in normalizeItemWrites).
        removedRates: Array.isArray((r as any)?.removedRates)
          ? (r as any).removedRates.map((k: any) => String(k ?? '').slice(0, 300)).filter((k: string) => k.length > 0)
          : undefined,
        // Explicit media-removal marker (every attachment × button sends it).
        // The ONLY path that deletes the LAST attachment — an empty incoming
        // media array alone restores stored media (stale-empty guard in
        // normalizeItemWrites), so without this the photo keeps coming back.
        // Cap mirrors parseItemMedia (locker URLs are short; legacy embedded
        // data-URIs can be megabytes, so no 300-char squeeze like rates).
        removedMedia: Array.isArray((r as any)?.removedMedia)
          ? (r as any).removedMedia.map((k: any) => String(k ?? '').slice(0, MAX_ITEM_MEDIA_URL_CHARS + 10)).filter((k: string) => k.length > 0).slice(0, 20)
          : undefined,
      }))
      .filter((r: any) => String(r.name ?? '').trim() || String(r.qty ?? '').trim() || String(r.spec ?? '').trim() || r.media.length > 0 || (r.rates ?? []).length > 0)
      .slice(0, 100);
  }
  if (data.rateStatus !== undefined) {
    const rs = String(data.rateStatus ?? '');
    if (['', 'rate_pending', 'rates_received', 'finalized', 'sent'].includes(rs)) (out as any).rateStatus = rs;
  }
  // Procurement handoff flag: ISO instant or '' (clear). Scope-enforced in
  // enquiryUpdate (sales can never touch it); validated here only.
  if (data.procurementSubmittedAt !== undefined) {
    const v = String(data.procurementSubmittedAt ?? '').trim();
    (out as any).procurementSubmittedAt = v ? (isoOrUndefined(v) ?? '') : '';
  }
  return Object.keys(out).length ? out : null;
}


// ── Search identity (migration 0058) ─────────────────────────────────────────
// Write-maintained, lowercased, ≤2000 chars: scalars + description prefix +
// item names/qtys/specs/categories + vendor names. Deliberately EXCLUDED:
// media data-URIs (the megabytes), thread text, rates amounts, comments.
// The search path LIKEs this one tight column instead of sweeping blobs —
// the same exclusion Zoho enforces in COQL criteria (no Description, no line
// items, no Notes/Attachments in WHERE).
export function composeSearchText(e: any): string {
  const s = (v: unknown, n = 300): string => String(v ?? '').trim().slice(0, n);
  const parts: string[] = [
    s((e as any)?.estNumber, 40), s((e as any)?.enquiryNumber, 40),
    s((e as any)?.title), s((e as any)?.clientCompany), s((e as any)?.contactName),
    s((e as any)?.contactPhone, 40), s((e as any)?.sourceLead), s((e as any)?.location, 120),
    s((e as any)?.description, 300),
  ];
  for (const it of (Array.isArray((e as any)?.items) ? (e as any).items : [])) {
    parts.push(s(it?.name), s(it?.qty, 120), s(it?.spec, 500), s(it?.category, 120), s(it?.kypItem, 120));
    for (const r of (Array.isArray(it?.rates) ? it.rates : [])) parts.push(s(r?.vendor, 200), s((r as any)?.size, 120));
  }
  for (const r of (Array.isArray((e as any)?.additionalRequirements) ? (e as any).additionalRequirements : [])) {
    parts.push(s(typeof r === 'string' ? r : r?.text));
  }
  return parts.map((p) => p.trim()).filter(Boolean).join(' | ').slice(0, 2000).toLowerCase();
}
