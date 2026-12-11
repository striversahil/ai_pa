// permissions.ts — client-side mirror of the master-data access rules.
//
// MIRROR: founder-os_backend/src/modules/master-data/editors.ts
// The server is the enforcement point; this only hides controls the server
// would reject (never grants anything).
import { grantedScopes, type AuthUserMe } from "@/auth/permissions";

export interface MasterCapabilitiesClient {
  canView: boolean;
  canEdit: boolean;
  canAppoint: boolean;
  canCreate: boolean;
  canImport: boolean;
  canExport: boolean;
  canDelete: boolean;
}

export function masterCapabilities(me: AuthUserMe | null): MasterCapabilitiesClient {
  const scopes = grantedScopes(me);
  const isManager = masterIsManager(me);
  return {
    canView: isManager || scopes.has("master-data") || scopes.has("enquiry-tracker"),
    canEdit: isManager || scopes.has("master-data-edit"),
    canAppoint: isManager,
    canCreate: isManager,
    // Data transfer is root only (founder decision 2026-12-10).
    canImport: !!me?.isRoot,
    canExport: !!me?.isRoot,
    canDelete: masterIsSalesHead(me),
  };
}

/** Sales-head / root — also the only people who may reassign region,
 *  sub-area and state on a record. */
export function masterIsManager(me: AuthUserMe | null): boolean {
  if (!me) return false;
  if (me.isAdmin) return true;
  const scopes = grantedScopes(me);
  return scopes.has("sales-head");
}

/** Delete is sales-head-only (root as system owner). */
export function masterIsSalesHead(me: AuthUserMe | null): boolean {
  if (!me) return false;
  if (me.isAdmin) return true;
  return grantedScopes(me).has("sales-head");
}
