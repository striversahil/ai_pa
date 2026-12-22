// enquiry/normalize.ts — API → UI row normalization for enquiries/comments.
//
// Extracted from hooks/useEnquiryData.ts (no behavior change). Pure mappers
// shared by all three dashboards (sales tracker, procurement queue,
// management review) so server-shape drift is fixed in one place.
import type { Enquiry, Comment, Activity, EnquiryItem } from '../types';
import { parseLoopRecords } from './loops';

export function toComment(raw: any): Comment {
  return {
    id: raw.id,
    enquiryId: raw.enquiryId,
    agentId: String(raw.agentId ?? ''),
    content: raw.content,
    createdAt: raw.createdAt,
    parentId: raw.parentId ?? null,
    imageUrl: raw.imageUrl || undefined,
    visibility: raw.visibility === 'procurement' ? 'procurement' : 'sales',
  };
}

export function initialsOf(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?';
}

export function toEnquiry(raw: any): Enquiry {
  const imageUrls = Array.isArray(raw.imageUrls) ? raw.imageUrls : [];
  const activities = Array.isArray(raw.activities) ? raw.activities : [];
  const additionalRequirements = Array.isArray(raw.additionalRequirements)
    ? raw.additionalRequirements.map((r: any) => (typeof r === "string" ? { text: r } : { text: String(r?.text ?? ""), imageUrl: r?.imageUrl || undefined }))
    : [];
  const items = Array.isArray(raw.items)
    ? raw.items.map((r: any) => ({
        name: String(r?.name ?? ""),
        qty: String(r?.qty ?? ""),
        spec: String(r?.spec ?? ""),
        category: r?.category ? String(r.category) : undefined,
        verbatim: r?.verbatim ? String(r.verbatim) : undefined,
        lineId: r?.lineId ? String(r.lineId) : undefined,
        productId: r?.productId ? String(r.productId) : undefined,
        kypItem: r?.kypItem ? String(r.kypItem) : undefined,
        kypMissing: Array.isArray(r?.kypMissing) ? r.kypMissing.map((s: any) => String(s)) : undefined,
        kypComplete: typeof r?.kypComplete === 'boolean' ? r.kypComplete : undefined,
        aiInferredProducts: Array.isArray(r?.aiInferredProducts)
          ? r.aiInferredProducts
              .map((c: any) => ({ id: String(c?.id ?? ""), name: String(c?.name ?? ""), category: String(c?.category ?? "") }))
              .filter((c: any) => c.id && c.name)
          : undefined,
        classificationMarked: r?.classificationMarked === "unclassified" ? "unclassified" : undefined,
        aiSpecRemark: r?.aiSpecRemark ? String(r.aiSpecRemark) : undefined,
        aiSpecCheckedAt: r?.aiSpecCheckedAt ? String(r.aiSpecCheckedAt) : undefined,
        media: Array.isArray(r?.media)
          ? r.media
              .map((m: any) => ({
                type: m?.type === "video" ? "video" : m?.type === "pdf" ? "pdf" : "image",
                url: String(m?.url ?? ""),
                name: m?.name ? String(m.name) : undefined,
              }))
              .filter((m: any) => m.url.length > 0)
          : [],
        rates: Array.isArray(r?.rates)
          ? r.rates
              .map((q: any) => ({
                vendor: String(q?.vendor ?? ""),
                rate: Number(q?.rate ?? NaN),
                size: q?.size ? String(q.size).slice(0, 120) : undefined,
                discountPercent: q?.discountPercent !== undefined && q?.discountPercent !== null && q?.discountPercent !== "" ? Number(q.discountPercent) : undefined,
                description: q?.description ? String(q.description) : undefined,
                // mirror: founder-os_backend/src/modules/enquiries/scopes.ts
              // #pickOrderBriefRate — the server projects the ORDER BRIEF per
              // item because the rows carrying it are vendor-stripped and
              // mostly dropped by the filter below. Guarded by
              // scripts/guards/enquiry-order-brief.test.mjs.
              salesNote: (r as any)?.orderBrief?.salesNote ? String((r as any).orderBrief.salesNote) : q?.salesNote ? String(q.salesNote) : undefined,
                sharedWithSales: q?.sharedWithSales === true ? true : undefined,
                sharedFinalRate: q?.sharedFinalRate !== undefined && q?.sharedFinalRate !== null && q?.sharedFinalRate !== "" && Number.isFinite(Number(q.sharedFinalRate)) && Number(q.sharedFinalRate) >= 0 ? Number(q.sharedFinalRate) : undefined,
                specSame: q?.specSame === false ? false : true,
                specDiff: q?.specSame === false && q?.specDiff ? String(q.specDiff) : undefined,
                quotedAt: q?.quotedAt ? String(q.quotedAt) : undefined,
                selected: q?.selected === true,
                anonymous: q?.anonymous === true ? true : undefined,
                references: Array.isArray(q?.references)
                  ? q.references
                      .map((m: any) => ({
                        type: m?.type === "video" ? "video" : m?.type === "pdf" ? "pdf" : "image",
                        url: String(m?.url ?? ""),
                        name: m?.name ? String(m.name) : undefined,
                      }))
                      .filter((m: any) => m.url.length > 0)
                  : [],
              }))
              // A sales payload has NO vendor name on the rows it forwards
              // (founder rule) — they carry `anonymous: true` instead. Filtering
              // on the vendor name alone silently dropped the ORDER BRIEF
              // ("order this spec" / "note from management") for every
              // non-root login while root kept the names and saw it.
              .filter((q: any) => (q.vendor.trim() || q.anonymous === true) && Number.isFinite(q.rate))
          : [],
        // mirror: scopes.ts#pickOrderBriefRate — the server resolves the ORDER
        // BRIEF per item (its text lives on a quote row sales may never get).
        orderBrief: (r as any)?.orderBrief && typeof (r as any).orderBrief === "object"
          ? {
              salesNote: (r as any).orderBrief.salesNote ? String((r as any).orderBrief.salesNote) : undefined,
              specDiff: (r as any).orderBrief.specDiff ? String((r as any).orderBrief.specDiff) : undefined,
            }
          : undefined,
        selectedVendor: r?.selectedVendor ? String(r.selectedVendor) : undefined,
        selectedRateIdx: Number.isInteger(Number(r?.selectedRateIdx)) && Number(r?.selectedRateIdx) >= 0 ? Number(r.selectedRateIdx) : undefined,
        markup: r?.markup !== undefined && r?.markup !== null && r?.markup !== "" ? Number(r.markup) : undefined,
        finalRate: r?.finalRate !== undefined && r?.finalRate !== null && r?.finalRate !== "" ? Number(r.finalRate) : undefined,
        rateUnit: r?.rateUnit ? String(r.rateUnit).slice(0, 24) : undefined,
        finalDiscountPercent: (r as any)?.finalDiscountPercent !== undefined && (r as any)?.finalDiscountPercent !== null && (r as any)?.finalDiscountPercent !== "" ? Number((r as any).finalDiscountPercent) : undefined,
        finalVendorDiscountPercent: (r as any)?.finalVendorDiscountPercent !== undefined && (r as any)?.finalVendorDiscountPercent !== null && (r as any)?.finalVendorDiscountPercent !== "" ? Number((r as any).finalVendorDiscountPercent) : undefined,
        discountReviewSkippedAt: (r as any)?.discountReviewSkippedAt ? String((r as any).discountReviewSkippedAt) : undefined,
        finalizedAt: r?.finalizedAt ? String(r.finalizedAt) : undefined,
        rateAvailable: r?.rateAvailable === true,
        rateAvailableNote: (r as any)?.rateAvailableNote ? String((r as any).rateAvailableNote) : undefined,
        rateAvailableAt: (r as any)?.rateAvailableAt ? String((r as any).rateAvailableAt) : undefined,
        notAvailable: (r as any)?.notAvailable === true,
        notAvailableReason: (r as any)?.notAvailableReason ? String((r as any).notAvailableReason) : undefined,
        notAvailableAt: (r as any)?.notAvailableAt ? String((r as any).notAvailableAt) : undefined,
        internalRates: r?.internalRates === true,
        internalRatesAt: r?.internalRatesAt ? String(r.internalRatesAt) : undefined,
        loops: parseLoopRecords((r as any)?.loops),
        aiPending: r?.aiPending === true ? true : undefined,
        expectedRate: r?.expectedRate !== undefined && r?.expectedRate !== null && r?.expectedRate !== "" ? Number(r.expectedRate) : undefined,
        expectedNote: r?.expectedNote ? String(r.expectedNote) : undefined,
      })).filter((r: any) => r.name.trim() || r.qty.trim() || r.spec.trim() || r.media.length > 0 || (r.rates ?? []).length > 0)
    : [];
  return {
    id: raw.id,
    estNumber: raw.estNumber || '',
    organizationId: (raw as any).organizationId ? String((raw as any).organizationId) : undefined,
    dailyNo: raw.dailyNo === undefined || raw.dailyNo === null ? null : Number(raw.dailyNo),
    source: raw.source || 'TL',
    enquiryNumber: raw.enquiryNumber || '',
    sourceLead: raw.sourceLead || '',
    location: raw.location || '',
    clientCompany: raw.clientCompany,
    contactName: raw.contactName,
    contactEmail: raw.contactEmail,
    contactPhone: raw.contactPhone,
    title: raw.title,
    description: raw.description,
    priority: raw.priority || 'medium',
    status: raw.status || 'new',
    rateStatus: raw.rateStatus || '',
    procurementSubmittedAt: raw.procurementSubmittedAt ? String(raw.procurementSubmittedAt) : undefined,
    sentRevisionAt: (raw as any).sentRevisionAt ? String((raw as any).sentRevisionAt) : undefined,
    assignedAgentId: String(raw.assignedAgentId ?? ''),
    fieldStaffId: String((raw as any).fieldStaffId ?? ''),
    loggedByAgentId: String((raw as any).loggedByAgentId ?? ''),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt || raw.createdAt,
    activities,
    imageUrls,
    additionalRequirements,
    items,
    zohoStatus: (raw as any).zohoStatus ? String((raw as any).zohoStatus) : null,
    zohoCustomerName: (raw as any).zohoCustomerName ? String((raw as any).zohoCustomerName) : null,
    quoteStatus: (raw as any).quoteStatus ? String((raw as any).quoteStatus) : null,
    quoteNo: (raw as any).quoteNo ? String((raw as any).quoteNo) : null,
    quoteId: (raw as any).quoteId ? String((raw as any).quoteId) : null,
  } as any;
}

export type { Enquiry, Comment, Activity, EnquiryItem };
