import { kolkataDayString } from '../../../shared/ist-time';
import { normalizePhone } from '../../master-data/parse';

export const fields = {
  quotation: ['client', 'contact', 'quoteNo', 'date', 'total', 'salesperson'],
  followup: ['client', 'contact', 'quoteNo', 'date', 'total', 'salesperson'],
  dispatch: ['client', 'contact', 'orderNo', 'date', 'invoiceFile', 'salesperson'],
};
export type Kind = keyof typeof fields;
export type Template = { id: string; name: string; language: string; body_text: string; header_type: string;
  header_text?: string; footer_text?: string; buttons?: unknown[]; status: string; category: string };
export type Config = { template: Template; mapping: Record<string, string>; days: number; time: string; limit: number; region: string; minimum: number };

export function requireInput(valid: unknown, message: string): asserts valid {
  if (!valid) throw Object.assign(new Error(message), { status: 400 });
}
export function kindOf(value: unknown): Kind {
  requireInput(typeof value === 'string' && Object.hasOwn(fields, value), 'Choose an automation');
  return value as Kind;
}
export function destination(raw: string) {
  if (!/^\+?[\d ()-]+$/.test(raw || '')) return '';
  const phone = normalizePhone(raw).replace(/^\+/, '');
  return /^\d{10}$/.test(phone) ? `91${phone}` : /^[1-9]\d{10,14}$/.test(phone) ? phone : '';
}
export function variables(body: string) {
  return [...new Set(Array.from(body.matchAll(/{{\s*([a-zA-Z0-9_]+)\s*}}/g), m => m[1]))];
}
export function templateView(t: Template) {
  return { id: t.id, name: t.name, language: t.language, header_type: t.header_type, header_text: t.header_text,
    body_text: t.body_text, footer_text: t.footer_text, buttons: t.buttons, status: t.status, category: t.category, variables: variables(t.body_text) };
}
export function ruleConfig(kind: Kind, t: Template, input: any): Config {
  requireInput(t.status === 'APPROVED', 'Choose an approved WhatsApp template');
  const follow = kind === 'followup';
  requireInput(follow ? ['NONE', 'TEXT', 'DOCUMENT'].includes(t.header_type) : t.header_type === 'DOCUMENT', 'Choose a compatible document header');
  requireInput(!variables(t.header_text || '').length && !variables(JSON.stringify(t.buttons || [])).length, 'Dynamic headers and buttons are not supported');
  const mapping = Object.fromEntries(variables(t.body_text).map(key => {
    const field = input.mapping?.[key];
    requireInput(typeof field === 'string' && (fields[kind].includes(field) || /^fixed:.{1,200}$/.test(field) && field.slice(6).trim()), `Map {{${key}}}`);
    return [key, field];
  }));
  const days = follow ? Number(input.days) : 0, limit = follow ? Number(input.limit) : 1;
  const time = follow ? String(input.time) : '';
  requireInput(!follow || (Number.isInteger(days) && days >= 1 && days <= 90 && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)), 'Invalid recurrence');
  requireInput(Number.isInteger(limit) && limit >= 1 && limit <= 30, 'Maximum must be 1–30');
  const minimum = Number(input.minimum ?? 0), region = String(input.region || '').trim();
  requireInput(Number.isFinite(minimum) && minimum >= 0 && region.length <= 40, 'Invalid filter');
  return { template: templateView(t), mapping, days, time, limit, region, minimum };
}
export function render(config: Config, data: Record<string, string>) {
  const params = Object.fromEntries(Object.entries(config.mapping).map(([key, field]) => {
    const value = (field.startsWith('fixed:') ? field.slice(6) : data[field] || '').trim();
    requireInput(value, `Missing ${field} for {{${key}}}`);
    return [key, value];
  }));
  return { params, text: config.template.body_text.replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => params[key]) };
}
export function afterDays(from: Date, days: number, time: string): string {
  const day = kolkataDayString(new Date(from.getTime() + days * 86400000));
  return new Date(`${day}T${time}:00+05:30`).toISOString();
}
// Deliberate allow-list: a sales user cannot supply content, phone, attachment or account.
export function scheduleInput(input: any, now: Date) {
  requireInput(input && Object.keys(input).every(k => ['kind','mode','at','days','version'].includes(k)), 'Scheduling fields only');
  const kind = kindOf(input.kind);
  requireInput(kind !== 'dispatch', 'Dispatch is centrally managed');
  const mode = input.mode;
  requireInput(['pause','default','once','repeat'].includes(mode), 'Invalid schedule');
  const days = mode === 'repeat' ? Number(input.days) : 0;
  if (mode === 'repeat') requireInput(kind === 'followup' && Number.isInteger(days) && days > 0 && days <= 90, 'Repeat every 1–90 days');
  let due = '';
  if (mode === 'once' || mode === 'repeat') {
    const local = String(input.at);
    const date = new Date(`${local}:00+05:30`);
    requireInput(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local) && date > now && kolkataDayString(date) === local.slice(0,10), 'Choose a future date and time in IST');
    due = date.toISOString();
  }
  return { kind, mode, days, due };
}
