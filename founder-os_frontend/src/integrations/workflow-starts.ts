// Webhook addresses and forms: the two triggers that start a workflow from outside the editor.
import { api } from '@/api/client';
import type { StartField } from './workflow-triggers';
import { path } from './workflows';

export type Hook = { path: string; testPath: string; secret: string; listening: boolean; lastCall: string;
  sample: { body: unknown; signature: 'valid' | 'invalid' | 'missing' } | null };
export type FormSpec = { title: string; text: string; button: string; fields: StartField[]; sandbox?: boolean };

/** Key of the one address that receives custom events.
 * mirror: founder-os_backend/src/modules/workflows/hooks.ts EVENTS_HOOK */
export const EVENTS_HOOK = 'custom-events';
export const getHook = (id: string) => api.get<Hook | null>(`${path}?kind=hook&id=${encodeURIComponent(id)}`);
export const changeHook = (id: string, op: 'create' | 'rotate' | 'listen' | 'stop') => api.post<Hook>(path, { action: 'hook', id, op });
/** The page's own origin forwards /api, on staging and production alike. */
export const fullUrl = (to: string) => `${typeof window === 'undefined' ? '' : window.location.origin}${to}`;
export const formPath = (id: string) => `/form/${encodeURIComponent(id)}`;
const RETURN = 'form-after-sign-in';
/** Signing in ends on the home page; remember which form someone came to fill in. */
export function rememberForm() {
  try { if (window.location.pathname.startsWith('/form/')) sessionStorage.setItem(RETURN, window.location.pathname); } catch { /* storage unavailable */ }
}
export function rememberedForm(): string {
  try { const to = sessionStorage.getItem(RETURN) || ''; sessionStorage.removeItem(RETURN); return to.startsWith('/form/') ? to : ''; } catch { return ''; }
}
export const getForm = (id: string) => api.get<FormSpec>(`${path}/form/${encodeURIComponent(id)}`);
export const sendEvent = (event: string, data: Record<string, string>) => api.post<{ started: number; runId?: string }>(path, { action: 'sendEvent', event, data });
export const sendForm = (id: string, input: Record<string, string>, key: string) => api.post<{ done: string }>(`${path}/form/${encodeURIComponent(id)}`, { input, key });

function typeOf(value: unknown): string {
  if (typeof value === 'number' || typeof value === 'boolean') return typeof value;
  const text = String(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? 'date' : text.length > 200 || text.includes('\n') ? 'long' : 'text';
}
/** One field per single value in a received call, up to 20. Lists offer their first item. */
export function fieldsFromSample(body: unknown): StartField[] {
  const out: StartField[] = [];
  const visit = (value: unknown, at: string, depth: number) => {
    if (out.length >= 20 || value === null || value === undefined || depth > 6) return;
    if (Array.isArray(value)) { visit(value[0], `${at}[0]`, depth + 1); return; }
    if (typeof value === 'object') {
      for (const [key, next] of Object.entries(value)) if (!/[.[\]]/.test(key)) visit(next, at ? `${at}.${key}` : key, depth + 1);
      return;
    }
    const base = at.replace(/\[0\]/g, '').replace(/\W+/g, '_').replace(/^[^a-zA-Z]+/, '').slice(0, 36) || 'value';
    let name = base;
    for (let n = 2; out.some(f => f.name === name); n++) name = `${base}_${n}`;
    out.push({ name, path: at, label: '', type: typeOf(value), example: String(value).slice(0, 2000) });
  };
  visit(body, '', 0);
  return out;
}
/** Keep fields already set up, refresh their examples, and add what is new. */
export function mergeSample(fields: StartField[], body: unknown): StartField[] {
  const found = fieldsFromSample(body), where = (f: StartField) => f.path || f.name;
  const kept = fields.filter(f => f.name).map(f => ({ ...f, example: found.find(x => where(x) === where(f))?.example ?? f.example }));
  return [...kept, ...found.filter(x => !kept.some(f => where(f) === where(x) || f.name === x.name))].slice(0, 20);
}
