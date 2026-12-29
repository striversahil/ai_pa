// order-sheet-template.ts — Setting persistence for the editable Product Order
// Sheet template. The default HTML/CSS + sanitizer live in the pure twin.
import { prisma } from '../../shared/prisma';
import { cleanOrderSheetTemplate, DEFAULT_ORDER_SHEET_TEMPLATE, type OrderSheetTemplatePayload } from './order-sheet-template-pure';

export { DEFAULT_ORDER_SHEET_TEMPLATE, ORDER_SHEET_PLACEHOLDERS, cleanOrderSheetTemplate } from './order-sheet-template-pure';
export type { OrderSheetTemplatePayload } from './order-sheet-template-pure';
export const ORDER_SHEET_TEMPLATE_KEY = 'product-line:order-sheet-template';

export async function getOrderSheetTemplate(): Promise<OrderSheetTemplatePayload> {
  const row: any = await (prisma as any).setting.findUnique({ where: { key: ORDER_SHEET_TEMPLATE_KEY } }).catch(() => null);
  if (row?.value) {
    try {
      const parsed = JSON.parse(String(row.value));
      const template = cleanOrderSheetTemplate(parsed?.template ?? parsed);
      if (template) {
        return {
          template,
          defaultTemplate: DEFAULT_ORDER_SHEET_TEMPLATE,
          isDefault: template === DEFAULT_ORDER_SHEET_TEMPLATE,
          updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
          updatedBy: String(parsed?.updatedBy ?? ''),
        };
      }
    } catch { /* fall back to default */ }
  }
  return { template: DEFAULT_ORDER_SHEET_TEMPLATE, defaultTemplate: DEFAULT_ORDER_SHEET_TEMPLATE, isDefault: true, updatedAt: null, updatedBy: '' };
}

export async function saveOrderSheetTemplate(raw: unknown, actor: string): Promise<OrderSheetTemplatePayload> {
  const template = cleanOrderSheetTemplate(raw);
  if (!template) throw Object.assign(new Error('template HTML is required'), { status: 400 });
  const value = JSON.stringify({ template, updatedBy: actor, updatedAt: new Date().toISOString() });
  await (prisma as any).setting.upsert({ where: { key: ORDER_SHEET_TEMPLATE_KEY }, update: { value }, create: { key: ORDER_SHEET_TEMPLATE_KEY, value } });
  return {
    template,
    defaultTemplate: DEFAULT_ORDER_SHEET_TEMPLATE,
    isDefault: template === DEFAULT_ORDER_SHEET_TEMPLATE,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };
}

export async function resetOrderSheetTemplate(actor: string): Promise<OrderSheetTemplatePayload> {
  return saveOrderSheetTemplate(DEFAULT_ORDER_SHEET_TEMPLATE, actor);
}
