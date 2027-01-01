// Canonical employee display-name rules.
//
// The HR register's `name` is the legal/statutory name and is NEVER replaced.
// HR picks one display source per employee (`displayNameMode`):
//   legal       → the Full name from Employee Master,
//   character   → the character/working name ALONE (never with the legal name),
//   designation → the job Designation/title ALONE.
// Salary slips and statutory documents always use the legal `name`, never this.
//
// Frontend mirror: founder-os_frontend/src/hr/display.ts (keep in lockstep).
// Guard: scripts/guards/employee-display-name.test.mjs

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

/** Trim + collapse whitespace; returns "" for null/blank. */
export function cleanDisplayName(value: unknown): string {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

/**
 * The dashboard label for one employee. Character and designation modes
 * render that source ALONE — no brackets, no legal name appended.
 * An empty selected source falls back to the legal name, never to "".
 * Rows without `displayNameMode` but with legacy `useCharacterName` behave
 * as character mode (migration 0240 backfill).
 */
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

/** Split a multi-address HR cell into normalized email tokens. */
export function employeeEmailTokens(value: unknown): string[] {
  return String(value ?? "")
    .split(/[,;\s]+/)
    .map((token) => token.trim().toLowerCase())
    .filter((token) => token.includes("@"));
}

/**
 * Email -> employee. `loginEmail` wins over the contact `email` cell, because
 * the login link is explicit and the contact cell may hold shared addresses.
 */
export function buildEmployeeNameIndex(rows: EmployeeEmailFields[]): Map<string, EmployeeNameFields> {
  const index = new Map<string, EmployeeNameFields>();
  const add = (email: unknown, row: EmployeeEmailFields) => {
    for (const token of employeeEmailTokens(email)) {
      if (!index.has(token)) index.set(token, row);
    }
  };
  for (const row of rows) add(row.loginEmail, row);
  for (const row of rows) {
    add(row.email, row);
    // A login email is often also the contact email; do not lose it if the
    // contact cell is blank.
    if (!row.email) add(row.loginEmail, row);
  }
  return index;
}

/** Email -> legal name (same precedence as buildEmployeeNameIndex). */
export function legalNameForEmail(
  index: Map<string, EmployeeNameFields>,
  email: unknown,
  fallback: string | null | undefined,
): string {
  const token = String(email ?? "").trim().toLowerCase();
  const hit = token ? index.get(token) : undefined;
  return hit ? employeeLegalName(hit) : cleanDisplayName(fallback);
}

export function displayNameForEmail(
  index: Map<string, EmployeeNameFields>,
  email: unknown,
  fallback: string | null | undefined,
): string {
  const token = String(email ?? "").trim().toLowerCase();
  const hit = token ? index.get(token) : undefined;
  return hit ? employeeDisplayName(hit) : cleanDisplayName(fallback);
}

export interface EmployeeEmailFields extends EmployeeNameFields {
  email?: string | null;
  loginEmail?: string | null;
}

export interface AuthNameFields {
  id?: string | null;
  name?: string | null;
  email?: string | null;
  displayName?: string | null;
}

export interface DisplayNameIndex {
  byEmail: Map<string, string>;
  byLabel: Map<string, string>;
  byAuthId: Map<string, string>;
  /** Parallel maps resolving the same keys to the original/legal name. */
  legalByEmail: Map<string, string>;
  legalByLabel: Map<string, string>;
  legalByAuthId: Map<string, string>;
}

/** Lowercase/collapse for free-text audit labels. */
export function labelKey(value: unknown): string {
  return cleanDisplayName(value).toLowerCase();
}

/**
 * One index for chat, leave audit labels, task logs and any other surface that
 * stores a person's login name. HR-linked emails always resolve to the current
 * display-name choice (legal / character / designation); auth-only accounts
 * fall back to their display override, then their login name.
 * Designation is an output only — shared job titles are never lookup keys.
 */
export function buildDisplayNameIndex(
  employees: EmployeeEmailFields[],
  authUsers: AuthNameFields[] = [],
): DisplayNameIndex {
  const byEmail = new Map<string, string>();
  const byLabel = new Map<string, string>();
  const byAuthId = new Map<string, string>();
  const legalByEmail = new Map<string, string>();
  const legalByLabel = new Map<string, string>();
  const legalByAuthId = new Map<string, string>();
  const addEmail = (email: unknown, display: string) => {
    for (const token of employeeEmailTokens(email)) {
      if (display && !byEmail.has(token)) byEmail.set(token, display);
    }
  };
  const addLabel = (label: unknown, display: string) => {
    const key = labelKey(label);
    if (key && display && !byLabel.has(key)) byLabel.set(key, display);
  };
  const addLegalEmail = (email: unknown, legal: string) => {
    for (const token of employeeEmailTokens(email)) {
      if (legal && !legalByEmail.has(token)) legalByEmail.set(token, legal);
    }
  };
  const addLegalLabel = (label: unknown, legal: string) => {
    const key = labelKey(label);
    if (key && legal && !legalByLabel.has(key)) legalByLabel.set(key, legal);
  };

  // Login emails first, then contact emails.
  for (const row of employees) {
    const display = employeeDisplayName(row);
    const legal = employeeLegalName(row);
    if (!display) continue;
    addEmail(row.loginEmail, display);
    addLabel(row.name, display);
    addLabel(row.characterName, display);
    addLabel(row.loginEmail, display);
    addLegalEmail(row.loginEmail, legal);
    addLegalLabel(row.name, legal);
    addLegalLabel(row.characterName, legal);
    addLegalLabel(row.loginEmail, legal);
  }
  for (const row of employees) {
    const display = employeeDisplayName(row);
    const legal = employeeLegalName(row);
    if (!display) continue;
    addEmail(row.email, display);
    addLabel(row.email, display);
    addLegalEmail(row.email, legal);
    addLegalLabel(row.email, legal);
  }

  for (const user of authUsers) {
    const email = String(user.email ?? "").trim().toLowerCase();
    const fallback = cleanDisplayName(user.displayName) || cleanDisplayName(user.name);
    const display = (email && byEmail.get(email)) || fallback;
    const legal = (email && legalByEmail.get(email)) || cleanDisplayName(user.name) || fallback;
    if (user.id && display) byAuthId.set(String(user.id), display);
    if (user.id && legal) legalByAuthId.set(String(user.id), legal);
    addLabel(user.name, display);
    addLabel(user.displayName, display);
    addEmail(email, display);
    addLegalLabel(user.name, legal);
    addLegalLabel(user.displayName, legal);
    addLegalEmail(email, legal);
  }
  return { byEmail, byLabel, byAuthId, legalByEmail, legalByLabel, legalByAuthId };
}

export function displayNameForEmailInIndex(
  index: DisplayNameIndex,
  email: unknown,
  fallback: string | null | undefined,
): string {
  const token = String(email ?? "").trim().toLowerCase();
  return (token && index.byEmail.get(token)) || cleanDisplayName(fallback);
}

export function displayNameForLabel(
  index: DisplayNameIndex,
  label: unknown,
  fallback?: string | null,
): string {
  const key = labelKey(label);
  return (key && index.byLabel.get(key)) || cleanDisplayName(fallback ?? label);
}

export function legalNameForEmailInIndex(
  index: DisplayNameIndex,
  email: unknown,
  fallback: string | null | undefined,
): string {
  const token = String(email ?? "").trim().toLowerCase();
  return (token && index.legalByEmail.get(token)) || cleanDisplayName(fallback);
}

export function legalNameForLabel(
  index: DisplayNameIndex,
  label: unknown,
  fallback?: string | null,
): string {
  const key = labelKey(label);
  return (key && index.legalByLabel.get(key)) || cleanDisplayName(fallback ?? label);
}

export function displayNameForAuthUser(
  index: DisplayNameIndex,
  user: AuthNameFields,
): string {
  const id = String(user.id ?? "");
  if (id && index.byAuthId.has(id)) return index.byAuthId.get(id) as string;
  return displayNameForEmailInIndex(index, user.email, user.displayName || user.name);
}
