// auth/sales-data-gate.ts — sales data needs an APPROVED login (founder decision
// 2026-12-23: "no public sales data"). Any Google account can sign in, so a
// session alone proves nothing; the auth gate in worker/context.ts also requires
// isApproved() (some scope or role) on these paths.
export const SALES_DATA_PREFIXES: readonly string[] = [
  '/api/workflows',
  '/api/enquiries',
  '/api/enquiry-threads',
  '/api/leads',
  '/api/estimates',
  '/api/core-quotes',
  '/api/client-link',
  '/api/crm',
  '/api/sales',
  '/api/telecalling',
  '/api/automations/telecalling/',
  '/api/session/workspaces/telecalling/',
];

export function isSalesDataPath(path: string): boolean {
  return SALES_DATA_PREFIXES.some((p) => path.startsWith(p));
}
