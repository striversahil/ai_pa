// sales-products/types.ts — Sales → Products encyclopedia payload (mirror of
// founder-os_backend/src/automations/product-line/sales-encyclopedia.ts).
// Resolved required specs only — the management formula never crosses the wire.
export interface SalesProductSpec {
  key: string;
  label: string;
  type: string;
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
  requiredKeys: string[];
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
  alwaysRequired: string[];
  conditionallyRequired: string[];
  unresolvedConditional: string[];
  requiredByType: SalesRequiredTypeGroup[];
}

export interface SalesEncyclopediaPayload {
  categories: string[];
  products: SalesEncyclopediaProduct[];
  total: number;
  generatedAt: string;
}
