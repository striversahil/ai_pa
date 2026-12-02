// HR Controller lists (document types, expense categories, asset types) plus
// inventory categories, which the inventory tab owns since mig 0198.
export type LookupKind = "document-types" | "expense-categories" | "asset-types" | "inventory-categories";

export interface HrLookup {
  id: string;
  name: string;
  order: number;
  active: boolean;
  description?: string;
  required?: boolean;
  // Document types / inventory categories: live rows filed under it.
  usageCount?: number;
  defaultSpecs?: string;
  // Inventory categories only: pinned as a column on the inventory board.
  isBoard?: boolean;
}

export interface HrControllerData {
  documentTypes: HrLookup[];
  expenseCategories: HrLookup[];
  assetTypes: HrLookup[];
}

