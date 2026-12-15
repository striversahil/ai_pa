import type { TemplateInput } from "./template-payload";
import type { ButtonType, HeaderType, TemplateCategory, TemplateButton } from "./types";

export function parseTemplateBody(body: Record<string, unknown>): TemplateInput {
  const rawButtons = Array.isArray(body.buttons) ? body.buttons : [];
  const buttons: TemplateButton[] = rawButtons
    .map((item) => {
      const value = (item || {}) as Record<string, unknown>;
      const type = String(value.type || "QUICK_REPLY").toUpperCase() as ButtonType;
      return {
        type,
        text: String(value.text || "").trim(),
        url: String(value.url || "").trim() || undefined,
        phone_number: String(value.phone_number || value.phone || "").trim() || undefined,
        example: String(value.example || "").trim() || undefined,
      };
    })
    .filter((button) => button.text.length > 0);
  const rawSamples = (body.samples || {}) as Record<string, unknown>;
  const samples: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawSamples)) {
    samples[key] = String(value ?? "");
  }
  const headerType = String(body.header_type || "NONE").toUpperCase() as HeaderType;
  return {
    name: String(body.name || "").trim().toLowerCase(),
    language: String(body.language || "en_US").trim(),
    category: String(body.category || "MARKETING").toUpperCase() as TemplateCategory,
    header_type: headerType,
    header_text: String(body.header_text || "").trim(),
    header_media_url: String(body.header_media_url || "").trim(),
    body_text: String(body.body_text || ""),
    footer_text: String(body.footer_text || "").trim(),
    buttons,
    samples,
  };
}

export function csvEscape(value: unknown): string {
  const text = String(value ?? "");
  if (/[",\n\r]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return "\uFEFF" + [headers, ...rows].map((row) => row.map(csvEscape).join(",")).join("\r\n");
}
