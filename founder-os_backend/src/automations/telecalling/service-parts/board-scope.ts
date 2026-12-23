// board-scope.ts — one team leaderboard, narrowed per viewer (pure).
//
// The aggregation used to run once PER PERSON although only four things differ
// between viewers: the at-risk list, the recent list, the unmapped block and
// the viewer header. The team board is now computed once and cached; this
// narrows it on the way out. `_scope` carries the unfiltered lists and must
// never reach a client: `scopeBoard` is the only way out of the cache.
import { RISK_LIST_CAP } from './pure';

export interface BoardStaff { name: string; region: string; regions: string[]; tlLevel: string | null }
export interface BoardScopeSource {
  risk: any[];
  recent: any[];
  staff: Record<string, BoardStaff>;
}

export function riskBlock(items: any[]) {
  const count = (risk: string) => items.filter((r) => r.risk === risk).length;
  const late = items.filter((r) => r.risk === 'red' || r.risk === 'zombie');
  return {
    counts: { open: items.length, ok: count('ok'), pending: count('pending'), red: count('red'), zombie: count('zombie') },
    valueAtRisk: late.reduce((s, r) => s + r.total, 0),
    atRisk: [...late].sort((a, b) => b.total - a.total).slice(0, RISK_LIST_CAP),
  };
}

/** `selfAgentId` is injected by the route for NON-managers only; '' = manager. */
export function scopeBoard(board: any, selfAgentId: string): any {
  const { _scope, unmapped, ...rest } = board as { _scope: BoardScopeSource; unmapped?: unknown; meta?: any };
  const canManage = !selfAgentId;
  const self = canManage ? null : _scope.staff[selfAgentId] ?? null;
  const regions = self?.regions ?? [];
  // Staff see at-risk/recent rows of their OWN region(s); no region = only
  // rows without one. The region cards stay visible to everyone.
  const mine = (r: any): boolean => {
    const region = String(r?.region ?? '');
    return canManage || (regions.length === 0 ? !region : regions.includes(region));
  };
  return {
    ...rest,
    meta: {
      ...(rest as any).meta,
      canManage,
      selfAgentId: selfAgentId || null,
      viewer: {
        staffId: selfAgentId || null,
        name: self?.name ?? null,
        region: self?.region || null,
        tlLevel: self?.tlLevel ?? null,
      },
    },
    risk: riskBlock(_scope.risk.filter(mine)),
    recent: _scope.recent.filter(mine),
    ...(canManage && unmapped !== undefined ? { unmapped } : {}),
  };
}
