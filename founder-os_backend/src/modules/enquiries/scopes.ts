// scopes.ts — authorization + margin policy + money validation + live summaries.
//
// Extracted from routes.ts (no behavior change). All PII/margin gating lives
// here so route handlers stay orchestration-only:
//
//   isRestrictedViewer — procurement-safe viewer check (open to every viewer
//     since 2026-09-22; everyone else redacted).
//   canManageRates   — privileged = Management Review access (markup +
//     finalize): root/admin, or anyone holding the `enquiry-management`
//     scope granted in Users & Permissions. No person is named in code.
//   redactEnquiryPII / stripMarginFields — response-shape guards (stored rows
//     untouched).
//   normalizeMoneyInput / validateRatesInput — money validation (400s, never
//     silent drops).
//   summarizeEnquiry / EnquiryLiveSummary — scope-safe EventHub payloads
//     (counts + label parts only, never PII/free text/rates).
//   resolveCreatorAgentId — lead inference (login email → roster row).
import type { MeResponse } from "../auth/types";
import { strictNum, strictSignedNum } from "./parse";
import { pickCreatorRow, isLeadEligibleMember } from "./agent-match";

export function isRestrictedViewer(_me: MeResponse): boolean {
  // Founder decision 2026-09-22: don't gate enquiries — everyone sees everyone
  // (search is global). Redacted procurement view disabled; all viewers get
  // full PII. Re-enable by restoring scope check above.
  return false;
}

const PII_FIELDS = ['clientCompany', 'contactName', 'contactEmail', 'contactPhone', 'location', 'estNumber'] as const;
const HIDDEN_FIELDS = ['status'] as const;

export function redactEnquiryPII<T extends Record<string, any>>(enquiry: T): T {
  const out: Record<string, any> = { ...enquiry };
  for (const f of [...PII_FIELDS, ...HIDDEN_FIELDS]) out[f] = '';
  return out as T;
}

/** Privileged = holds Management Review access: root/admin, or anyone granted
 *  the `enquiry-management` scope in Users & Permissions (roles or direct
 *  grants — the admin panel is the only place access is decided). */
export function canManageRates(me: MeResponse): boolean {
  if (!me) return false;
  if (me.isAdmin || (me as any).isRoot) return true;
  return ((me as any).scopes || []).includes('enquiry-management');
}

/** May stamp the procurement handoff ("Enquiry Concluded", stamp-only, never
 *  clear): management plus anyone holding the `procurement` scope. Plain
 *  sales writers still follow stored. Clearing stays privileged-only. */
export function canConcludeProcurement(me: MeResponse): boolean {
  if (!me) return false;
  if (canManageRates(me)) return true;
  return ((me as any).scopes || []).includes('procurement');
}

/** May see the management↔procurement request signal (`ratesRequested` +
 *  `request` thread entries): management plus anyone holding the
 *  `procurement` scope. Plain sales readers must never see it — internal
 *  negotiation (which vendor, what was wrong with a quote) stays between
 *  the two desks. */
export function canSeeProcurementRequests(me: MeResponse): boolean {
  if (!me) return false;
  if (canManageRates(me)) return true;
  return ((me as any).scopes || []).includes('procurement');
}

/** Margin fields are Management-only: non-privileged readers see final rates
 *  but never the chosen vendor NAME or the markup. Per-quote vendor discounts
 *  (`discountPercent`) are hidden from SALES only (`opts.hideRequests`) —
 *  procurement enters them and management prices off them, so both desks
 *  keep them; stripping them from procurement's own payload made saved
 *  discounts vanish from his view (and a later edit from the stripped row
 *  wiped the stored value). Per-quote `selected` flag locates the decided row.
 *  Sales never sees vendor information (founder rule): with `hideRequests`,
 *  vendor name + vendor description are stripped from EVERY quoted row —
 *  decided, shared and unshared alike (the decided row keeps `selected`;
 *  shared rows keep their anonymized `salesNote`/`sharedFinalRate`). The
 *  decided + shared rows also carry `anonymous: true`, the marker the client
 *  normalizer keys on (a stripped row has no vendor name to filter by).
 *  Item thread is the common sales↔procurement channel (per-item, always open,
 *  even after sent — negotiation stays separate). Sales sees thread but
 *  quoted entries with vendor names are stripped (internal).
 *  With `opts.hideRequests` (sales readers — see canSeeProcurementRequests),
 *  the management↔procurement request signal is additionally removed:
 *  `ratesRequested`/`ratesRequestedAt` fields and `request` thread entries
 *  never reach sales. Flag/fix/remark entries stay (sales fixes specs and
 *  reads forwarded management remarks by design). */
/** The forwardable ORDER BRIEF of one item: the text sales must actually
 *  order — a differing spec (`specDiff`) and management's `salesNote`.
 *  Procurement/management write these on a quote they are still collecting,
 *  so the instruction often sits on a row sales never receives (unselected
 *  and unshared rows lose their vendor name and are dropped by the client
 *  normalizer), which made the brief root-only. Projected PER ITEM for that
 *  reason; TEXT ONLY — vendor, rate, discount and markup never travel.
 *  Mirror: founder-os_frontend/src/enquiry/brief.ts (guard
 *  scripts/guards/enquiry-order-brief.test.mjs). */
export function pickOrderBriefRate(item: any): { salesNote?: string; specDiff?: string } | undefined {
  if (!item || !Array.isArray(item.rates) || item.rates.length === 0) return undefined;
  const rows = item.rates as any[];
  const idx = Number(item.selectedRateIdx);
  const carried = (r: any) => !!(r && (r.salesNote || (r.specSame === false && r.specDiff)));
  const decided = rows.find((r: any) => r?.selected === true)
    ?? (Number.isInteger(idx) && idx >= 0 ? rows[idx] : undefined)
    ?? rows.find((r: any) => !!item.selectedVendor && String(r?.vendor ?? '') === String(item.selectedVendor));
  // One row, both texts: a note from the decided quote next to a spec diff from
  // some other vendor's quote would tell sales to order a mixture nobody quoted.
  const row = (carried(decided) ? decided : undefined)
    ?? rows.find((r: any) => r?.sharedWithSales === true && carried(r))
    ?? rows.find(carried);
  if (!row) return undefined;
  const salesNote = row.salesNote ? String(row.salesNote).trim().slice(0, 2000) : '';
  const specDiff = row.specSame === false && row.specDiff ? String(row.specDiff).trim().slice(0, 2000) : '';
  if (!salesNote && !specDiff) return undefined;
  return { ...(salesNote ? { salesNote } : {}), ...(specDiff ? { specDiff } : {}) };
}
export function stripMarginFields<T extends Record<string, any>>(enquiry: T, opts?: { hideRequests?: boolean }): T {
  if (!enquiry || !Array.isArray((enquiry as any).items)) return enquiry;
  return {
    ...(enquiry as any),
    items: (enquiry as any).items.map((it: any) => {
      if (!it || typeof it !== 'object') return it;
      const { selectedVendor, markup, ...rest } = it;
      // Sales must never see the management↔procurement request signal.
      if (opts?.hideRequests) {
        delete (rest as any).ratesRequested;
        delete (rest as any).ratesRequestedAt;
        // Vendor discount snapshot + internal review marker are management-only.
        delete (rest as any).finalVendorDiscountPercent;
        delete (rest as any).discountReviewSkippedAt;
      }
      if (Array.isArray((rest as any).rates)) {
        (rest as any).rates = (rest as any).rates.map((r: any) => {
          if (!r || typeof r !== 'object') return r;
          // Vendor discounts are procurement's own input (management prices
          // off them) — hide from sales readers only, never from procurement.
          const { discountPercent, ...rr } = r;
          void discountPercent;
          // Sales never sees vendor information (founder rule): vendor names
          // AND descriptions are stripped from EVERY quoted row — including
          // the decided row (which keeps only the `selected` marker) and
          // unshared alternates. Procurement/management payloads are untouched.
          if (opts?.hideRequests) {
            const { vendor, description, ...anon } = rr as any;
            void vendor;
            void description;
            // `anonymous` is the sales payload's OWN marker: with the vendor
            // name gone the UI has nothing else to identify a forwardable row
            // by (it used to filter on a vendor name and silently dropped the
            // whole brief). Only the two rows sales may render get it — the
            // decided quote (ORDER BRIEF + "Rate Received") and the
            // management-shared alternates. Unshared alternates stay unmarked
            // and stay invisible to sales, exactly as before.
            const decided = !!selectedVendor && r.vendor === selectedVendor;
            if (decided) return { ...anon, selected: true, anonymous: true };
            if (r.sharedWithSales === true) return { ...anon, anonymous: true };
            return anon;
          }
          // Procurement/management payloads keep everything (discounts are
          // procurement's own input — stripping them once wiped saved values).
          // A management-shared alternate is still the quote procurement
          // entered: anonymizing it here made the row unidentifiable, so the
          // UI dropped it from the very desk that typed it.
          const shown = r;
          if (selectedVendor && r.vendor === selectedVendor) return { ...shown, selected: true };
          return shown;
        });
      }
      // The ORDER BRIEF rides the payload as an ITEM field: the text lives on
      // a quote row, often one that was never decided/shared, so a sales
      // payload strips that row down to nothing and the client normalizer
      // drops it — the brief then rendered for root only. Projected for every
      // desk (the founder reads it in Management Review too) and TEXT ONLY:
      // no vendor, rate, discount or markup ever travels inside it.
      {
        const brief = pickOrderBriefRate(it);
        if (brief) (rest as any).orderBrief = brief;
        else delete (rest as any).orderBrief;
      }      // Loop records are the shared channel — keep for every viewer, but hide
      // management↔procurement internals from sales: rate asks and internal
      // bookkeeping notes never leave the management/procurement surfaces.
      if (Array.isArray((rest as any).loops)) {
        (rest as any).loops = (rest as any).loops.filter((l: any) => {
          if (!l || typeof l !== 'object') return false;
          if (!opts?.hideRequests) return true;
          if ((l as any)?.kind === 'rates' || (l as any)?.internal === true) return false;
          // A procurement fix-spec draft is Management's copy until it is
          // confirmed/transmitted: Sales must never receive it early.
          if ((l as any)?.kind === 'spec' && (l as any)?.openedBy === 'procurement' && (l as any)?.holder === 'management') return false;
          return true;
        });
      }
      return rest;
    }),
  } as T;
}

/** Money input normalization: strips ₹/commas/spaces ("₹1,200.50" → 1200.50). */
export function normalizeMoneyInput(v: unknown): number | undefined {
  return strictNum(v);
}

/** Rate validation: vendor name + junk amount → 400 message, never silent drop.
 *  Markup is signed (net/below-cost rates carry a negative ₹ markup); final
 *  rate, expected price and vendor quotes stay non-negative.
 *
 *  ₹0 is not a valid price (founder ask 2026-12-18): a new/edited management
 *  final rate or vendor quote must be > 0. Stored legacy rows that already
 *  carry ₹0 are allowed to survive unchanged (so an unrelated edit is never
 *  blocked); the screens clean them — management marks them rate-available. */
export function validateRatesInput(items: unknown, storedItems?: unknown): string | null {
  if (!Array.isArray(items)) return null;
  const stored = Array.isArray(storedItems) ? storedItems : [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i] as any;
    const sameItem = (s: any, si: number) => si === i || (!!item?.name && String(s?.name ?? '') === String(item.name));
    const storedPairs = stored.map((s, si) => ({ s, si }));
    const rawMarkup = item?.markup;
    if (rawMarkup !== undefined && rawMarkup !== null && rawMarkup !== '' && strictSignedNum(rawMarkup) === undefined) {
      return `Item ${i + 1}: "${String(rawMarkup)}" is not a valid markup — use digits only (negative allowed for net rates)`;
    }
    for (const f of ['finalRate', 'expectedRate'] as const) {
      const raw = item?.[f];
      if (raw === undefined || raw === null || raw === '') continue;
      const amt = normalizeMoneyInput(raw);
      if (amt === undefined) {
        return `Item ${i + 1}: "${String(raw)}" is not a valid ${f === 'finalRate' ? 'final rate' : 'expected price'} — use digits only`;
      }
      if (f === 'finalRate' && amt === 0) {
        const legacyZero = storedPairs.some(({ s, si }) => sameItem(s, si) && normalizeMoneyInput(s?.finalRate) === 0);
        if (!legacyZero) return `Item ${i + 1}: final rate must be greater than ₹0`;
      }
    }
    const bypass = item?.rateAvailable === true || item?.notAvailable === true;
    let finalDiscountPct = 0;
    const fd = item?.finalDiscountPercent;
    if (fd !== undefined && fd !== null && fd !== '') {
      const n = Number(String(fd).trim());
      if (!Number.isFinite(n) || n < 0 || n > 100) return `Item ${i + 1}: discount must be 0–100%`;
      finalDiscountPct = n;
    }
    // Customer discount is disclosure-only, so Final ₹ is mandatory with it.
    // A procurement save omits finalRate (its payload strips the margin), so an
    // omitted field falls back to the stored final; an explicit blank/clear can
    // never leave a discount without a final price.
    if (finalDiscountPct > 0 && !bypass) {
      const rawFinal = item?.finalRate;
      const finalAmt = rawFinal === undefined || rawFinal === null || rawFinal === '' ? undefined : normalizeMoneyInput(rawFinal);
      const storedHasFinal = rawFinal === undefined && storedPairs.some(({ s, si }) =>
        sameItem(s, si) && (normalizeMoneyInput(s?.finalRate) ?? 0) > 0);
      if (!(finalAmt !== undefined && finalAmt > 0) && !storedHasFinal) {
        return `Item ${i + 1}: final price is required when a customer discount is entered`;
      }
    }
    const rates = item?.rates;
    if (!Array.isArray(rates)) continue;
    for (let j = 0; j < rates.length; j++) {
      const r = rates[j] as any;
      const vendor = String(r?.vendor ?? '').trim();
      if (!vendor) continue;
      const amt = normalizeMoneyInput(r?.rate);
      if (amt === undefined) {
        return `Item ${i + 1}, quote ${j + 1}: "${String(r?.rate ?? '')}" is not a valid amount — use digits only (e.g. 1200 or 1200.50)`;
      }
      if (amt === 0) {
        const storedSame = storedPairs.some(({ s, si }) => sameItem(s, si) && (Array.isArray(s?.rates) ? s.rates : []).some(
          (sr: any) => String(sr?.vendor ?? '').trim() === vendor && normalizeMoneyInput(sr?.rate) === 0,
        ));
        if (!storedSame && !bypass) {
          return `Item ${i + 1}, quote ${j + 1}: vendor rate must be greater than ₹0`;
        }
      }
      const d = r?.discountPercent;
      if (d !== undefined && d !== null && d !== '') {
        const n = Number(String(d).trim());
        if (!Number.isFinite(n) || n < 0 || n > 100) return `Item ${i + 1}, quote ${j + 1}: discount must be 0–100%`;
      }
      // Per-alternate sales final (management may price each shared quote
      // individually). Same money validation as every other rate field.
      const sf = r?.sharedFinalRate;
      const sfAmt = sf === undefined || sf === null || sf === '' ? undefined : normalizeMoneyInput(sf);
      if (sfAmt === undefined && sf !== undefined && sf !== null && sf !== '') {
        return `Item ${i + 1}, quote ${j + 1}: "${String(sf)}" is not a valid shared final rate — use digits only`;
      }
      if (sfAmt === 0) {
        const storedSame = storedPairs.some(({ s, si }) => sameItem(s, si) && (Array.isArray(s?.rates) ? s.rates : []).some(
          (sr: any) => String(sr?.vendor ?? '').trim() === vendor && normalizeMoneyInput(sr?.sharedFinalRate) === 0,
        ));
        if (!storedSame && !bypass) {
          return `Item ${i + 1}, quote ${j + 1}: shared final rate must be greater than ₹0`;
        }
      }
      if (finalDiscountPct > 0 && r?.sharedWithSales === true && !bypass && !(sfAmt !== undefined && sfAmt > 0)) {
        return `Item ${i + 1}, quote ${j + 1}: shared final rate is required when a customer discount is entered`;
      }
    }
  }
  return null;
}

export interface EnquiryLiveSummary {
  id: string;
  dailyNo: number | null;
  source: string;
  createdAt: string;
  updatedAt: string;
  title: string;
  rateStatus: string;
  ratesCount: number;
  flaggedCount: number;
  specDiffCount: number;
  requestedCount: number;
  loopCount: number;
}

export function summarizeEnquiry(e: any): EnquiryLiveSummary {
  const items = Array.isArray(e?.items) ? e.items : [];
  let ratesCount = 0;
  let flaggedCount = 0;
  let specDiffCount = 0;
  let requestedCount = 0;
  for (const it of items) {
    ratesCount += Array.isArray((it as any)?.rates) ? (it as any).rates.length : 0;
    const loops = Array.isArray((it as any)?.loops) ? (it as any).loops : [];
    if (loops.some((l: any) => l && l.status === 'open' && l.kind === 'spec')) flaggedCount += 1;
    if (loops.some((l: any) => l && l.status === 'open' && l.kind === 'rates')) requestedCount += 1;
    for (const r of (Array.isArray((it as any)?.rates) ? (it as any).rates : [])) {
      if ((r as any)?.specSame === false) specDiffCount += 1;
    }
  }
  let loopCount = 0;
  for (const it of items) loopCount += Array.isArray((it as any)?.loops) ? (it as any).loops.length : 0;
  return {
    id: String(e?.id ?? ''),
    dailyNo: e?.dailyNo === undefined || e?.dailyNo === null ? null : Number(e.dailyNo),
    source: String(e?.source ?? 'TL'),
    createdAt: String(e?.createdAt ?? ''),
    updatedAt: String((e as any)?.updatedAt ?? e?.createdAt ?? ''),
    title: String(e?.title ?? ''),
    rateStatus: String((e as any)?.rateStatus ?? ''),
    ratesCount,
    flaggedCount,
    specDiffCount,
    requestedCount,
    loopCount,
  };
}

/**
 * Lead inference (telecalling creator-first pattern): login → employee row.
 *
 * Two passes, ONE rule (agent-match.ts#pickCreatorRow):
 *   1. the sales roster (the Telecaller VIEW over HumanResourcesMember) —
 *      login email, then name;
 *   2. the HR register for ACTIVE sales seats (salesType set) and active Sales
 *      Heads, because the view exposes email only while a chart seat can sign
 *      in with a separate loginEmail. The team-lead account is exactly that
 *      case (HR email = the founder's inbox, login = sales.teamlead1.01@…) and
 *      it left every enquiry it created unassigned — the stored id was empty.
 *      A Sales Head owns no sales seat; including them lets their own leads be
 *      credited instead of falling to the first roster agent in the UI.
 *
 * Shared inboxes (2026-11-02: sales7bui@gmail.com is on Pooja, Kamal AND
 * Lata) must never credit the wrong person: an email shared by several rows
 * only resolves when the login NAME also matches one of them, otherwise the
 * lead stays unattributed for root to assign. No match = null (the caller
 * stores ''), never the auth-session id — a different id space.
 */
export async function resolveCreatorAgentId(prisma: any, me: MeResponse): Promise<string | null> {
  const email = String((me as any)?.user?.email ?? '').toLowerCase().trim();
  const name = String((me as any)?.user?.name ?? '').toLowerCase().trim();
  if (!email && !name) return null;
  try {
    const roster = await prisma.telecaller.findMany({ where: { deleted: false, active: true } });
    const rows = ((roster as any[]) ?? []).filter((t) => t && !t?.deleted && t.active !== false && t.active !== 0);
    const fromRoster = pickCreatorRow(rows, email, name);
    if (fromRoster) return fromRoster;
    // Register fallback: loginEmail lives on the employee row only (the view
    // exposes email) and a comma list of addresses lives there too. Sales
    // seats + active Sales Heads only, so an HR or procurement login can never
    // become the lead.
    const members = await prisma.humanResourcesMember
      .findMany({ where: { deleted: false, active: true } })
      .catch(() => []);
    const seats = ((members as any[]) ?? []).filter((m) => m && isLeadEligibleMember(m));
    return pickCreatorRow(seats, email, name);
  } catch {
    return null;
  }
}
