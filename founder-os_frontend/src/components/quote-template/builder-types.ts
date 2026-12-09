import type { QuoteTemplate, QuoteTemplateDesign } from "@/core-quote/types";

export type BuilderTab = "general" | "header" | "transaction" | "table" | "totals" | "other";
export type UpdateDesign = (mutate: (draft: QuoteTemplateDesign) => void) => void;

export interface SectionProps {
  design: QuoteTemplateDesign;
  update: UpdateDesign;
  /** Top-level quotation defaults (GST mode, validity, default %). */
  template: QuoteTemplate;
  patchTemplate: (patch: Partial<QuoteTemplate>) => void;
}

export const TAB_LABELS: Array<{ key: BuilderTab; label: string; hint: string }> = [
  { key: "general", label: "General", hint: "Paper, fonts, watermark" },
  { key: "header", label: "Header & Footer", hint: "Letterhead, logo, company" },
  { key: "transaction", label: "Transaction Details", hint: "Parties, title, metadata" },
  { key: "table", label: "Table", hint: "Columns and item rows" },
  { key: "totals", label: "Total", hint: "Tax, currency, words" },
  { key: "other", label: "Other Details", hint: "Notes, bank, terms, signature" },
];