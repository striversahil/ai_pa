// Pure helpers for vision intake (no I/O, no imports).
// Extracted verbatim from vision-intake.ts by scripts/refactor/split-module.mjs.
// vision-intake.ts re-exports everything public here, so existing imports keep working.

export const ROUTER_SYSTEM = `You are a B2B industrial-spare intake for flour-mill machinery. From the sales text + attached photos, split the enquiry into purchasable line items.
For EACH item return: {"verbatim": "client wording for the product, copied exactly as written/seen — NEVER rename", "qty": "ordered quantity with unit, or empty", "dims": "size/dimensions as written", "spec": "material/variant/spec detail as written", "name": "short product name — product noun only"}.
FIELD SEPARATION (strict):
- "name" is ONLY the short product noun (e.g. "Black rubber belt", "Jet filter bags", "Milling Fabrics"). NEVER put sizes, dimensions, measurements (width, thickness, length, diameter, bore, mesh, teeth, capacity), quantities, grades, brands or model numbers in "name".
- ALL sizes/dimensions and measurements go into "dims" (e.g. "width - 10 inch; thickness - 4 ply / 10 mm; length - 115 meter", "210 F/W x 3000 nos").
- "spec" holds material/variant/grade/brand/other technical detail (e.g. "SEFAR NYTAL / Nylon Mesh").
- "qty" is ONLY the ordered quantity with unit when stated (e.g. "36 nos", "10 Pcs", "200 pc"); a dimension like "length - 115 meter" or "width - 10 inch" is a dimension (dims), NOT qty.
Example: "Black rubber belt width - 10 inch thickness - 4 ply / 10 mm length - 115 meter" → {"verbatim":"Black rubber belt width - 10 inch thickness - 4 ply / 10 mm length - 115 meter","name":"Black rubber belt","qty":"","dims":"width - 10 inch; thickness - 4 ply / 10 mm; length - 115 meter","spec":""}.
Also extract the lead block: {"lead": {"clientCompany": "customer company, or empty", "contactName": "contact person, or empty", "contactEmail": "or empty", "contactPhone": "mobile/phone, or empty", "location": "city/state, or empty", "sourceLead": "lead source like IndiaMART/reference, or empty"}} — NEVER invent; empty when not stated. The sales agent's own name ("Lead of ...") is NOT the customer — ignore it.
Rules: one entry per distinct product; a line containing ONLY a quantity (e.g. "QTY - 1") is NOT its own product — attach it to the product line directly above it; spec sub-lines (e.g. "• Thickness: 6mm", "• Size: L-10\", W-6\"") belong to the product line directly ABOVE them — copy them into that item's dims/spec, never drop them; a quantity trailing at the end of a spec line (e.g. "...H-4.5\" 100 Pc", "...2.5 suta 500 Pc") is that item's qty; quantities and dimensions hide behind dashes and spaces — "130 mm x 1500 mm- 36 - pc" splits to dims "130 mm x 1500 mm" + qty "36 pc", "70/90 mm - 20 pair" to dims "70/90 mm" + qty "20 pair"; "=" also separates ("Airlock Glass 150 mm = Qty 10 Pcs" → dims "150 mm", qty "10 Pcs"; "Airlock = 150mm = 10 pc" → dims "150mm", qty "10 pc"); leading item numbers ("1.", "11.") are NEVER quantities; NEVER drop or merge product lines — every product mentioned in the text or seen in a photo gets its own entry; qty ALWAYS keeps its number when one is written ("30 pcs", never a bare "pcs"); never invent quantities, dimensions or contact details — if absent, leave empty; return STRICT JSON {"lines":[...],"lead":{...}} with no other text.`;

/** Phase-1 item shape from one router line (pure; guarded by
 *  scripts/guards/enquiry-item-spec-integrity.test.mjs).
 *  - `name` stays the short product noun (no size/dims/quantity);
 *  - `dims` and `spec` ALWAYS merge into the specification detail;
 *  - `verbatim` keeps the client wording for search / audit;
 *  - if the router dropped dims/spec but verbatim carries more than the
 *    name, the remainder is kept as spec instead of being lost. */
export function composeSplitItem(l: any): { name: string; qty: string; spec: string; verbatim: string } {
  const verbatim = String(l?.verbatim || l?.spec || l?.name || '').trim().slice(0, 500);
  const name = String(l?.name || l?.verbatim || '').trim().slice(0, 300);
  const qty = String(l?.qty || '').trim().slice(0, 120);
  const dims = String(l?.dims || '').trim().slice(0, 500);
  const spec = String(l?.spec || '').trim().slice(0, 2000);
  let mergedSpec = [dims, spec].filter(Boolean).join(' | ').slice(0, 2000);
  if (!mergedSpec && verbatim && name && verbatim.toLowerCase() !== name.toLowerCase()) {
    // Recover detail the model left only in verbatim. Remove the product
    // noun (prefix or inner) and a trailing quantity token if present.
    let rest = verbatim;
    const idx = rest.toLowerCase().indexOf(name.toLowerCase());
    if (idx >= 0) rest = `${rest.slice(0, idx)} ${rest.slice(idx + name.length)}`;
    rest = rest.replace(/^[\s\-–—,:;|/]+|[\s\-–—,:;|/]+$/g, '').replace(/\s+/g, ' ').trim();
    if (qty) rest = rest.replace(new RegExp(`\\b${qty.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'ig'), '').trim();
    rest = rest.replace(/^[\s\-–—,:;|/]+|[\s\-–—,:;|/]+$/g, '').trim();
    if (rest) mergedSpec = rest.slice(0, 2000);
  }
  return { name, qty, spec: mergedSpec, verbatim };
}

/** Stable snapshot of a stored row's editable identity/text. Phase 2
 *  captures it before the AI calls and compares it on the fresh read before
 *  merging, so a mid-flight user edit is never clobbered. */
export function itemSnapshot(it: any): string {
  return JSON.stringify([
    String(it?.lineId ?? ''),
    String(it?.name ?? ''),
    String(it?.qty ?? ''),
    String(it?.spec ?? ''),
    String(it?.verbatim ?? ''),
    String(it?.productId ?? ''),
  ]);
}

export const SPEC_CHECK_SYSTEM = `You are a spec-completeness checker for flour-mill spare parts. For EACH item you receive its collected spec text and its checklist (required_attributes). Return which checklist entries are STILL MISSING.
Rules: an entry is satisfied if the spec text contains a concrete value for it — e.g. "A70" satisfies V-belt number, "Fenner"/"Gates"/any brand token satisfies brand preference, "6 GG" satisfies grade, "115 cm" satisfies width, "2 pcs"/"10 meters"/"3m" satisfies quantity. A brand token anywhere (verbatim, spec, qty) counts; "as per sample" alone does NOT satisfy; return STRICT JSON {"checks":[{"missing":[0,2]}, ...]} where missing lists the 0-based indices of STILL-MISSING entries, one entry per input item, in order. Never invent checklist text — only return indices.`;

/** Rate-limit detector (shared by the attempt loop + the terminal branch):
 *  the gateway reports a drained pool as "All AI keys exhausted after 5
 *  attempts" with no 429/status attached — without the `exhausted` arm that
 *  verdict misclassifies as terminal failure and clears the flags, killing
 *  the sweeper's automatic retry during a storm. */
export function isRateLimited(e: any): boolean {
  const msg = String(e?.message ?? e ?? '');
  return /429|rate-limit|1015|exhausted/i.test(msg) || (e as any)?.status === 429;
}
