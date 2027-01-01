// Frontend mirror of founder-os_backend/src/shared/employee-name.ts.
// Keep the mode semantics and fallback behaviour byte-identical.
// Guard: scripts/guards/employee-display-name.test.mjs
// mirror: founder-os_backend/src/shared/employee-name.ts

export const DISPLAY_NAME_MODES = ['legal', 'character', 'designation'] as const;
export type DisplayNameMode = (typeof DISPLAY_NAME_MODES)[number];

export function cleanDisplayNameMode(value: unknown): DisplayNameMode {
  const mode = String(value ?? '').trim().toLowerCase();
  return (DISPLAY_NAME_MODES as readonly string[]).includes(mode) ? (mode as DisplayNameMode) : 'legal';
}

export interface EmployeeNameFields {
  name?: string | null;
  /** Computed payload label (never the source of truth for employeeDisplayName). */
  displayName?: string | null;
  characterName?: string | null;
  useCharacterName?: boolean | null;
  displayNameMode?: string | null;
  designation?: string | null;
}

export function cleanDisplayName(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

export function employeeDisplayName(member: EmployeeNameFields | null | undefined): string {
  if (!member) return "";
  const legal = cleanDisplayName(member.name);
  const character = cleanDisplayName(member.characterName);
  const title = cleanDisplayName(member.designation);
  const rawMode = String((member as any).displayNameMode ?? '').trim().toLowerCase();
  const mode: DisplayNameMode = (DISPLAY_NAME_MODES as readonly string[]).includes(rawMode)
    ? (rawMode as DisplayNameMode)
    : (member.useCharacterName ? 'character' : 'legal');
  if (mode === 'character' && character) {
    if (character.toLowerCase() === legal.toLowerCase()) return legal;
    return character;
  }
  if (mode === 'designation' && title) {
    if (title.toLowerCase() === legal.toLowerCase()) return legal;
    return title;
  }
  if (mode === 'character' || mode === 'designation') return legal;
  return legal;
}

/**
 * The original/legal name (the HR register's `name`). Used ONLY by the HR
 * dashboard, which always shows the Full name; every other surface uses the
 * employee's chosen `employeeDisplayName()`. Falls back to a computed display
 * label only when the legal name is blank.
 */
export function employeeLegalName(member: EmployeeNameFields | null | undefined): string {
  if (!member) return "";
  return cleanDisplayName(member.name) || cleanDisplayName(member.displayName) || employeeDisplayName(member);
}
