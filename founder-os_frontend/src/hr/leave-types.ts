// Leave type label/option helpers. The live list comes from HR Controller
// (HumanResourcesLeaveType); the built-in map is only a fallback for old
// payloads before the list has loaded.
import { LEAVE_TYPES, LEAVE_TYPE_LABEL, type HrLeaveType } from "./types";

export function leaveTypeName(code: string, types?: HrLeaveType[] | null): string {
  const key = String(code ?? "").trim();
  const hit = (types ?? []).find((type) => type.code === key);
  if (hit) return hit.name;
  if (LEAVE_TYPE_LABEL[key]) return LEAVE_TYPE_LABEL[key];
  return key ? key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Other";
}

export function activeLeaveTypes(types?: HrLeaveType[] | null): HrLeaveType[] {
  return (types ?? []).filter((type) => type.active !== false);
}

/** Built-in fallback rows when no Controller list is available yet. */
export function fallbackLeaveTypes(): HrLeaveType[] {
  return LEAVE_TYPES.map((code, index) => ({
    id: "builtin-" + code,
    code,
    name: LEAVE_TYPE_LABEL[code] ?? code,
    paidDefault: code !== "unpaid",
    active: true,
    order: index,
  }));
}

/** Selectable types: active ones, plus the current type when editing an old
 *  leave/allowance whose type was archived later. */
export function leaveTypeOptions(types: HrLeaveType[] | null | undefined, currentCode?: string | null): HrLeaveType[] {
  const list = types && types.length ? types : fallbackLeaveTypes();
  const active = list.filter((type) => type.active !== false);
  if (currentCode && !active.some((type) => type.code === currentCode)) {
    const old = list.find((type) => type.code === currentCode);
    if (old) active.push(old);
    else active.push({ id: "legacy-" + currentCode, code: currentCode, name: leaveTypeName(currentCode, list), paidDefault: currentCode !== "unpaid", active: true, order: 9999 });
  }
  return active;
}

export function paidDefaultFor(code: string, types?: HrLeaveType[] | null): boolean {
  const hit = (types && types.length ? types : fallbackLeaveTypes()).find((type) => type.code === code);
  if (hit) return hit.paidDefault !== false;
  return code !== "unpaid";
}

/** First active leave type without a company-wide allowance row. */
export function nextAllowanceLeaveType(types: HrLeaveType[] | null | undefined, usedTypes: string[]): HrLeaveType | null {
  const list = activeLeaveTypes(types && types.length ? types : fallbackLeaveTypes());
  const used = new Set(usedTypes);
  return list.find((type) => !used.has(type.code)) ?? null;
}
