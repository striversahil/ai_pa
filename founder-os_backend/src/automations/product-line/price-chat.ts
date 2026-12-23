// price-chat.ts — the "run query → final price" engine behind the Vendor rate
// and Sales Rate tabs. A dedicated price chat (not the global Copilot): the
// operator types/pastes a spec, the model maps it to a catalogue product + spec
// values and returns concrete price rows the UI applies through the normal
// import path.
//
// Pure prompt/parse here; the route owns the gateway call.
export type PriceChatKind = 'vendor' | 'selling';

export interface PriceChatRow {
  product: string;
  attrs: Record<string, string>;
  price: number;
  unit?: string;
  notes?: string;
}

export interface PriceChatReply {
  message: string;
  rows: PriceChatRow[];
}

/** Compact catalogue context: label + key + spec keys (+ enum hints).
 *  Includes the whole active catalogue — never a silent product cap. */
export function catalogueContext(products: Array<{ label: string; key: string; props: Record<string, { type: string; enum?: string[] }> }>): string {
  return products.map((p) => {
    const specs = Object.entries(p.props).map(([k, v]) => `${k}:${v.type}${v.enum ? `[${v.enum.join('/')}]` : ''}`).join(', ');
    return `- ${p.label} (key ${p.key}) — ${specs}`;
  }).join('\n');
}

export function priceChatPrompt(kind: PriceChatKind, context: string): string {
  const priceWord = kind === 'selling' ? 'final SELLING price (what we charge the customer)' : 'vendor rate (what a supplier quoted us)';
  return [
    `You are the ${kind === 'selling' ? 'sales' : 'vendor'} price engine for a flour-mill spare-parts catalogue.`,
    `Map each request to ONE catalogue product and its exact SPEC values, then give the ${priceWord}.`,
    'Products and their spec keys:',
    context || '(catalogue unavailable)',
    'Reply ONLY as JSON: {"message": "<one short explanation>", "rows": [{"product": "<label or key>", "attrs": {"<specKey>": "<value>"}, "price": <number>, "unit": "<unit>", "notes": "<optional>"}]}.',
    'If you cannot map a request confidently, return an empty rows array and explain in message. Never invent a spec key.',
  ].join('\n');
}

const num = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Parse the model's JSON reply into rows the importer accepts. */
export function parsePriceChatReply(content: unknown): PriceChatReply {
  const text = String(content ?? '').trim();
  let raw: any = null;
  try { raw = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { raw = JSON.parse(m[0]); } catch { raw = null; } }
  }
  if (!raw || typeof raw !== 'object') return { message: text.slice(0, 1000) || 'No answer.', rows: [] };
  const rows: PriceChatRow[] = (Array.isArray(raw.rows) ? raw.rows : [])
    .map((r: any) => ({
      product: String(r?.product ?? '').trim(),
      attrs: r?.attrs && typeof r.attrs === 'object' && !Array.isArray(r.attrs)
        ? Object.fromEntries(Object.entries(r.attrs).map(([k, v]) => [String(k), String(v ?? '')]))
        : {},
      price: num(r?.price) ?? 0,
      unit: r?.unit ? String(r.unit).slice(0, 120) : undefined,
      notes: r?.notes ? String(r.notes).slice(0, 1000) : undefined,
    }))
    .filter((r: PriceChatRow) => r.product && r.price > 0);
  return { message: String(raw.message ?? '').slice(0, 2000) || `${rows.length} price row(s).`, rows };
}