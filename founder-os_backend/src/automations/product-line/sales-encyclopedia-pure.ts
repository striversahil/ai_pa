// sales-encyclopedia-pure.ts — pure per-product projection for Sales → Products.
// Resolves required specs per type with the shared spec-conditions math and
// drops every rule/formula field before returning. No D1/cache imports.
import { requiredKeys, type SpecCondition } from './spec-conditions';
import type { LiveProduct } from './catalog-live';

export interface SalesProductSpec {
  key: string;
  label: string;
  type: string;
  /** Product Line's own required checkbox (not the resolved per-type state). */
  required: boolean;
  choices: string[];
  min: number | null;
  max: number | null;
  defaultValue: string | number | boolean | null;
  isTypeSpec: boolean;
  guideNote: string;
}

export interface SalesTypeRequirement {
  value: string;
  /** Resolved required spec keys in catalogue order for this type value. */
  requiredKeys: string[];
  /** Resolved required spec labels in catalogue order for this type value. */
  required: string[];
}

export interface SalesRequiredTypeGroup {
  specKey: string;
  specLabel: string;
  choices: SalesTypeRequirement[];
}

export interface SalesEncyclopediaProduct {
  id: string;
  key: string;
  label: string;
  category: string;
  aliases: string[];
  active: boolean;
  concluded: boolean;
  typeSpecKey: string;
  typeSpecLabel: string;
  typeChoices: string[];
  orderSheetEnabled: boolean;
  attachmentCount: number;
  specs: SalesProductSpec[];
  /** Required with no type answer supplied. */
  alwaysRequired: string[];
  /** Required for at least one type/condition value (never a formula). */
  conditionallyRequired: string[];
  /** Conditional targets whose trigger has no finite choices to enumerate. */
  unresolvedConditional: string[];
  requiredByType: SalesRequiredTypeGroup[];
}

export interface SalesEncyclopediaPayload {
  categories: string[];
  products: SalesEncyclopediaProduct[];
  total: number;
  generatedAt: string;
}

function contractOf(p: LiveProduct) {
  return {
    props: p.props ?? {},
    required: p.required ?? [],
    conditions: (p.conditions ?? []) as SpecCondition[],
  };
}

/** Choice specs that either control a condition or group attachments. */
function typeSpecKeys(p: LiveProduct): string[] {
  const props = p.props ?? {};
  const keys: string[] = [];
  const add = (key: string) => {
    if (!key || keys.includes(key)) return;
    const prop = props[key];
    if (!prop || !Array.isArray(prop.enum) || prop.enum.length === 0) return;
    keys.push(key);
  };
  for (const key of Object.keys(props)) {
    if ((p.conditions ?? []).some((c) => c.whenKey === key)) add(key);
  }
  if (p.typeSpecKey) add(String(p.typeSpecKey));
  // Keep catalogue order, not first-reference order.
  return Object.keys(props).filter((key) => keys.includes(key));
}

function requiredLabels(p: LiveProduct, doc: Record<string, unknown>, exclude?: Set<string>): string[] {
  const props = p.props ?? {};
  return requiredKeys(contractOf(p), doc)
    .filter((key) => !exclude?.has(key))
    .map((key) => String(props[key]?.label ?? key));
}

export function buildSalesEncyclopediaProduct(p: LiveProduct, attachmentCount: number): SalesEncyclopediaProduct {
  const props = p.props ?? {};
  const typeSpecKey = String(p.typeSpecKey ?? '');
  const typeProp = typeSpecKey ? props[typeSpecKey] : null;
  const typeChoices = Array.isArray(typeProp?.enum) ? typeProp.enum.map(String) : [];

  const specs: SalesProductSpec[] = Object.keys(props).map((key) => {
    const prop = props[key];
    return {
      key,
      label: String(prop?.label ?? key),
      type: String(prop?.type ?? 'string'),
      required: (p.required ?? []).includes(key),
      choices: Array.isArray(prop?.enum) ? prop.enum.map(String) : [],
      min: typeof prop?.min === 'number' ? prop.min : null,
      max: typeof prop?.max === 'number' ? prop.max : null,
      defaultValue: prop?.default !== undefined ? prop.default : null,
      isTypeSpec: key === typeSpecKey,
      guideNote: String((prop as any)?.guideNote ?? ''),
    };
  });

  const typeSpecExclude = new Set<string>(typeSpecKey ? [typeSpecKey] : []);
  const alwaysRequired = requiredLabels(p, {}, typeSpecExclude);
  const conditionKeys = new Set<string>();
  const enumeratedKeys = new Set<string>();
  const requiredByType: SalesRequiredTypeGroup[] = [];

  for (const specKey of typeSpecKeys(p)) {
    const prop = props[specKey];
    const choices = Array.isArray(prop?.enum) ? prop.enum.map(String) : [];
    if (!choices.length) continue;
    const resolved = choices.map((value) => {
      // The row itself is this type value — never repeat the type spec (or the
      // product's primary type selector) as a required spec chip.
      const keys = requiredKeys(contractOf(p), { [specKey]: value })
        .filter((key) => key !== specKey && key !== typeSpecKey);
      const labels = keys.map((key) => String(props[key]?.label ?? key));
      for (const key of keys) {
        conditionKeys.add(key);
        enumeratedKeys.add(key);
      }
      return { value, requiredKeys: keys, required: labels };
    });
    requiredByType.push({
      specKey,
      specLabel: String(prop?.label ?? specKey),
      choices: resolved,
    });
  }

  // Any explicit required-condition target not covered by an enum trigger still
  // gets a plain "conditionally required" badge (never the condition text).
  for (const c of p.conditions ?? []) {
    if (c.effect === 'required' && c.key in props) conditionKeys.add(c.key);
  }
  const baseKeys = new Set(p.required ?? []);
  const conditionallyRequired = Object.keys(props)
    .filter((key) => key !== typeSpecKey && conditionKeys.has(key) && !baseKeys.has(key))
    .map((key) => String(props[key]?.label ?? key));
  const unresolvedConditional = Object.keys(props)
    .filter((key) => key !== typeSpecKey && conditionKeys.has(key) && !enumeratedKeys.has(key) && !baseKeys.has(key))
    .map((key) => String(props[key]?.label ?? key));

  return {
    id: String(p.id),
    key: String(p.key ?? ''),
    label: String(p.label ?? ''),
    category: String(p.category ?? ''),
    aliases: Array.isArray(p.aliases) ? p.aliases.map(String) : [],
    active: p.active !== false,
    concluded: !!p.concluded,
    typeSpecKey,
    typeSpecLabel: typeSpecKey ? String(typeProp?.label ?? typeSpecKey) : '',
    typeChoices,
    orderSheetEnabled: !!p.orderSheetEnabled,
    attachmentCount,
    specs,
    alwaysRequired,
    conditionallyRequired,
    unresolvedConditional,
    requiredByType,
  };
}

