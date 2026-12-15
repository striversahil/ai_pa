// modules/inbox/levels.ts — the 1..5 notification palette (PURE).
//
// What survives the retirement of the rule engine (P3-8): the founder's palette
// that colours the bell, the toasts and the panel. The engine that *assigned*
// levels is gone; the palette stays because historical and future inbox rows
// still render a level, and level 1 ("Normal / Resolved") is still never toasted.
//
// The live copy is Setting `notifications:levels` (so a customised palette still
// renders); anything missing or invalid falls back to the founder default.
import type { NotificationLevelDef } from './types';

export const DEFAULT_LEVELS: readonly NotificationLevelDef[] = [
  { level: 1, colorName: 'Green', hexColor: '#2E7D32', label: 'Normal / Resolved', description: 'Everything is operating normally, or a previous issue has been fixed.' },
  { level: 2, colorName: 'Light Green', hexColor: '#689F38', label: 'Info / Low', description: 'A minor update or routine event occurred.' },
  { level: 3, colorName: 'Yellow', hexColor: '#FBC02D', label: 'Warning / Moderate', description: 'An unusual spike or minor issue is detected.' },
  { level: 4, colorName: 'Orange', hexColor: '#F57C00', label: 'High / Major', description: 'A significant problem is affecting users or operations.' },
  { level: 5, colorName: 'Dark Red', hexColor: '#B71C1C', label: 'Critical / Severe', description: 'Total outage, security breach, or emergency.' },
];

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 5;

/** Coerce anything to a usable 1..5 level (unknown → 2 = "Info / Low"). */
export function clampLevel(value: unknown): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 2;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, n));
}

function cleanHex(v: unknown, fallback: string): string {
  const s = String(v ?? '').trim();
  return /^#?[0-9a-f]{6}$/i.test(s) ? (s.startsWith('#') ? s : `#${s}`).toUpperCase() : fallback;
}

/**
 * Parse a levels payload (JSON string or array) into exactly five sorted defs.
 * Bad input never throws — it falls back to the founder palette, so a typo can
 * never blank the UI.
 */
export function normalizeLevels(raw: unknown): NotificationLevelDef[] {
  let parsed: any = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    parsed = (parsed as any).escalationLevels ?? (parsed as any).levels ?? null;
  }
  const list: any[] = Array.isArray(parsed) ? parsed : [];
  return DEFAULT_LEVELS.map((def) => {
    const hit = list.find((x) => Number(x?.level) === def.level) ?? {};
    return {
      level: def.level,
      colorName: String(hit.colorName ?? '').trim() || def.colorName,
      hexColor: cleanHex(hit.hexColor, def.hexColor),
      label: String(hit.label ?? '').trim() || def.label,
      description: String(hit.description ?? '').trim() || def.description,
    };
  });
}

export function levelDefOf(levels: readonly NotificationLevelDef[], level: unknown): NotificationLevelDef {
  const n = clampLevel(level);
  return levels.find((l) => l.level === n) ?? DEFAULT_LEVELS[n - 1];
}