// modules/lead-followups/access.ts — who may use the shared Quick Capture
// desk (and therefore read/add lead follow-ups). One home for the rule.
export function canUseCaptureDesk(me: any): boolean {
  if (!me) return false;
  if (me.isRoot || me.isAdmin) return true;
  const scopes = (me.scopes ?? []).map((s: any) => String(s).toLowerCase());
  const roles = (me.roles ?? []).map((s: any) => String(s).toLowerCase());
  return scopes.includes('telecalling') || scopes.includes('enquiry-tracker')
    || scopes.includes('sales') || scopes.includes('sales-head')
    || roles.includes('sales') || roles.includes('sales-head');
}
