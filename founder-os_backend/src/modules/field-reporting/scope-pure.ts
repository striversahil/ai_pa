// scope-pure.ts — pure regional-scope predicates (no database imports).
export interface FieldReportScope {
  allRegions: boolean;
  regions: string[];
  canView: boolean;
}

export function canAccessFieldRegion(scope: FieldReportScope, region: string): boolean {
  if (scope.allRegions) return true;
  const code = String(region ?? "").trim().toUpperCase();
  return !!code && scope.regions.includes(code);
}
