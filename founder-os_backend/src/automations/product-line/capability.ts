// capability.ts — who may write what in the Product Line, once it lives inside
// the Procurement and Management panels (founder decision 2026-12-16).
//
//   full        — root/admin, `product-line` or Management Panel
//                 (`enquiry-management`): every write, incl. concluding a
//                 product, Sales Rate and deciding change requests.
//   restricted  — `procurement`: vendors + rates + editing the definition of a
//                 NOT-yet-concluded product; must raise a PriceRequest to change
//                 a concluded product or add a new one.
//
// The concluded lock is enforced HERE (domain level) because it needs the
// product row, not just the scope.
import { ScopeKeys } from '../../modules/auth/types';

export type CatalogueCapability = 'full' | 'restricted';

export interface CapabilityViewer {
  isAdmin?: boolean;
  scopes?: string[];
}

const scopesOf = (me: CapabilityViewer | null | undefined): string[] => (me?.scopes ?? []).map(String);

/** Full catalogue authority (management). */
export function isFullCatalogue(me: CapabilityViewer | null | undefined): boolean {
  if (me?.isAdmin) return true;
  const s = scopesOf(me);
  return s.includes(ScopeKeys.ProductLine) || s.includes('enquiry-management');
}

/** May this viewer write the catalogue at all (any tier)? */
export function canWriteCatalogue(me: CapabilityViewer | null | undefined): boolean {
  if (isFullCatalogue(me)) return true;
  return scopesOf(me).includes('procurement');
}

/** May this viewer read the Product Line surface (panels + headless data)?
 *  Same scope set as writers: Management Panel, `product-line`, `procurement`. */
export function canReadCatalogue(me: CapabilityViewer | null | undefined): boolean {
  return canWriteCatalogue(me);
}

/** The write tier, once `canWriteCatalogue` is known true. */
export function catalogueCapability(me: CapabilityViewer | null | undefined): CatalogueCapability {
  return isFullCatalogue(me) ? 'full' : 'restricted';
}

/** Product media is shared with the Digital Marketing Product Database tab
 *  and Sales → Products (read-only). Product Line readers/writers keep access;
 *  `digital-marketing` may read and manage attachments; Sales workspace viewers
 *  (`telecalling` / `sales-head` / `sales`) may read previews/downloads only
 *  (never rates, definitions or attachment writes). */
export function canReadProductAttachments(me: CapabilityViewer | null | undefined): boolean {
  if (me?.isAdmin) return true;
  if (canReadCatalogue(me)) return true;
  const s = scopesOf(me);
  return s.includes(ScopeKeys.DigitalMarketing)
    || s.includes(ScopeKeys.Telecalling)
    || s.includes(ScopeKeys.SalesHead)
    || s.includes(ScopeKeys.Sales);
}

export function canWriteProductAttachments(me: CapabilityViewer | null | undefined): boolean {
  if (me?.isAdmin) return true;
  if (canWriteCatalogue(me)) return true;
  return scopesOf(me).includes(ScopeKeys.DigitalMarketing);
}

const isConcluded = (product: any): boolean => product?.concluded === 1 || product?.concluded === true;

/** A concluded product's definition is frozen to restricted writers — they must
 *  raise a PriceRequest. Vendor rates stay editable (a separate route). */
export function assertDefinitionEditable(cap: CatalogueCapability, product: any): void {
  if (cap === 'full') return;
  if (!isConcluded(product)) return;
  const e: any = new Error('This product is concluded — raise a change request for management to approve.');
  e.status = 403;
  throw e;
}
