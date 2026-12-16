// modules/sales-organizations/types.ts — the Sales business-unit catalog.
//
// A Business Unit (BU) is a local legal entity / brand. It is picked when an
// enquiry is logged, owns its own quotation template (logo / letterhead) and
// segments the Quotes board, the Analyzer and both dispatch surfaces.
//
// `code` is the key stored on every row a BU segments — `Enquiry.organizationId`,
// `core_quote.org` (copied from the enquiry) and `CrmSalesOrder.org`. For the two
// organizations seeded by migration 0244 the code IS the Zoho Books org id the
// data already carried, so not one row was re-keyed.
export interface SalesOrganization {
  id: string;
  /** Stable key stored on the rows this BU segments. Never re-keyed. */
  code: string;
  name: string;
  shortName: string;
  active: boolean;
  sortOrder: number;
  /** Pre-selects the enquiry form. Exactly one active default. */
  isDefault: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

const s = (v: unknown) => String(v ?? '');
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : s(v));
const bool = (v: unknown) => v === true || v === 1 || v === '1';

export function toOrganization(r: any): SalesOrganization {
  return {
    id: s(r?.id), code: s(r?.code), name: s(r?.name), shortName: s(r?.shortName),
    active: bool(r?.active), sortOrder: Number(r?.sortOrder) || 0, isDefault: bool(r?.isDefault),
    createdBy: s(r?.createdBy), updatedBy: s(r?.updatedBy),
    createdAt: iso(r?.createdAt), updatedAt: iso(r?.updatedAt),
  };
}
