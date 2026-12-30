// Extracted verbatim from routes.ts by scripts/refactor/split-module.mjs.
// routes.ts re-exports everything public here, so existing imports keep working.
import { decodeEnquiryCursor, encodeEnquiryCursor, normalizeEnquirySource, enquiryLabelText } from "../types";
import type { EnquiryStore } from "../types";
import type { MeResponse } from "../../auth/types";
import { canManageRates, canSeeProcurementRequests, stripMarginFields, validateRatesInput, summarizeEnquiry, isRestrictedViewer, canConcludeProcurement } from "../scopes";
import { redactEnquiryRows, stripQueueMediaUrls, redactCommentList } from "../redaction";
import { isFieldStaffSource, resolveFieldStaff } from "../attribution";
import { normalizeQty, parseItemMedia, parseItemRates, pickEnquiryFields, normalizeVisibility } from "../parse";
import { linkEnquiryEstimate } from "../../../automations/telecalling/service";
import { defaultOrgCode, resolveOrgCode } from "../../sales-organizations/admin";
import { LiveEvent } from "../../../live";
import { cacheGet } from "../../../shared/cache";
import { attachLocalQuoteState } from "../quote-state";
import type { RedactOpts, EnquiryResult, ProcQueueOpts } from "./types";
import { json } from "./pure";
import { StaleWriteError, pinnedStore, retryStale } from "../fresh-write";
import { mergeActivities, mergeItems, type ItemMerge } from "../item-merge";

export async function enquiryList(store: EnquiryStore, me: MeResponse, opts?: RedactOpts): Promise<EnquiryResult> {
  const page = Math.max(1, Math.floor(Number(opts?.page) || 0));
  const lim = Math.min(50, Math.max(1, Math.floor(Number(opts?.limit) || 0)));
  let enquiries: any[];
  let comments: any[];
  let total: number | null = null;
  let meta: Record<string, unknown> = {};
  const qRaw = typeof (opts as any)?.q === "string" ? (opts as any).q.trim().slice(0, 40) : "";
  if (qRaw) {
    if (qRaw.length < 2) {
      // Cost guard: single-char substrings match everything — refuse without
      // touching the table.
      enquiries = [];
      comments = [];
      meta = { q: qRaw, hasMore: false, limit: 0 };
    } else {
      // D1 caps LIKE/GLOB patterns at 50 bytes — byte-truncate (client names
      // can be multibyte) so the query can never fail on length.
      let fitted = qRaw;
      const enc = new TextEncoder();
      while (enc.encode(fitted).length > 48) fitted = fitted.slice(0, -1);
      const agentId = typeof (opts as any)?.agentId === "string" ? (opts as any).agentId.trim() : "";
      const source = typeof (opts as any)?.source === "string" ? (opts as any).source.trim() : "";
      const found = await store.searchEnquiries(fitted, 50, { agentId, source });
      enquiries = found.rows;
      meta = { q: fitted, hasMore: found.hasMore, limit: 50 };
      comments = await store.listCommentsFor(enquiries.map((e: any) => String(e.id)));
    }
  } else if ((opts as any)?.cursor !== undefined) {
    // Cursor mode: newest-first keyset page. Zoho pre-attach + promotions
    // below run on the page only, so the Estimate lookup stays proportional
    // to the page (targeted chunked IN), never a table scan.
    // Cap 500 (founder ask 2026-11-20: Sales board opens with ≥500 rows);
    // default stays 100 so queue callers are unchanged. IN lookups chunk (D1 100-param cap).
    const clim = Math.min(500, Math.max(1, Math.floor(Number(opts?.limit) || 100)));
    const rawCursor = typeof opts?.cursor === "string" ? opts.cursor : "";
    const decoded = rawCursor ? decodeEnquiryCursor(rawCursor) : null;
    const paged = await store.listEnquiriesCursor(decoded, clim);
    enquiries = paged.rows;
    meta = { hasMore: paged.nextCursor !== null, limit: clim };
    if (paged.nextCursor) meta.nextCursor = paged.nextCursor;
    comments = await store.listCommentsFor(enquiries.map((e: any) => String(e.id)));
  } else if (page > 0 && (opts as any)?.limit !== undefined) {
    const offset = (page - 1) * lim;
    const paged = await store.listEnquiriesPaged(offset, lim);
    enquiries = paged.rows;
    total = paged.total;
    comments = await store.listCommentsFor(enquiries.map((e: any) => String(e.id)));
    meta = { total, page, limit: lim };
  } else {
    // No-paging fallback (older clients): rows first, then comments scoped to
    // those ids — never a full comment-table pull (same rule as every branch).
    enquiries = await store.listEnquiries();
    comments = await store.listCommentsFor(enquiries.map((e: any) => String(e.id)));
  }
  // The platform's own quotation state rides each row (source of truth for the
  // Sent/Accepted/Declined chip) — attached pre-redaction so both views read it.
  await attachLocalQuoteState(enquiries as any[]);
  if (!opts?.redact) {
    // Sales sees final rates but never margin internals (selectedVendor /
    // markup stay Management-only). Management (root) gets the full row.
    const privileged = canManageRates(me);
    const hideRequests = !canSeeProcurementRequests(me);
    const out = privileged ? enquiries : enquiries.map((e) => stripMarginFields(e, { hideRequests }));
    return json(200, { enquiries: out, comments, ...meta });
  }
  const red = await redactEnquiryRows(enquiries as any[], comments as any[], opts?.aiConfigured ?? true);
  return json(200, {
    enquiries: red.enquiries,
    comments: red.comments,
    // Route layer kicks a background re-enrichment for these (fire-and-forget).
    redactionPendingIds: red.redactionPendingIds,
    // Explicit AI-down signal: when false, withheld text is an outage, not a
    // fresh enquiry — the queue shows a banner instead of silent blanks.
    aiConfigured: opts?.aiConfigured ?? true,
    ...meta,
  });
}

// Procurement queues off the SAME cached scan as the management queues
// (`queues-cache.ts` — one scan per TTL serves every tab): `pending` returns
// the COMPLETE redacted pending set (no page boundary may hide open work),
// `history` returns the COMPLETE redacted history set with `all=true`
// (cursor paging stays for compat only). Every
// row is redacted through the write-time enrichment cache exactly like the
// list endpoint, so privileged preview and restricted viewers see the same
// bytes. Per render: KV reads only, zero D1 within TTL.
export async function procurementQueueList(
  store: EnquiryStore,
  _me: MeResponse,
  opts: ProcQueueOpts,
): Promise<EnquiryResult> {
  const { getManagementQueues } = await import('../queues-cache');
  const all = await getManagementQueues(store, opts.defer);
  const rows = (opts.queue === 'pending' ? all.procPending : all.procHistory) as any[];
  let page: any[];
  const meta: Record<string, unknown> = {};
  if (opts.queue === 'pending' || opts?.all) {
    page = rows;
  } else {
    const lim = Math.min(100, Math.max(1, Math.floor(Number(opts?.limit) || 50)));
    const rawCursor = typeof opts?.cursor === 'string' ? opts.cursor : '';
    const decoded = rawCursor ? decodeEnquiryCursor(rawCursor) : null;
    let start = 0;
    if (decoded) {
      const idx = rows.findIndex(
        (e) => String(e.createdAt) < decoded.createdAt
          || (String(e.createdAt) === decoded.createdAt && String(e.id) < decoded.id),
      );
      start = idx === -1 ? rows.length : idx;
    }
    page = rows.slice(start, start + lim);
    const last = page[page.length - 1];
    const more = start + lim < rows.length;
    meta.hasMore = more;
    meta.limit = lim;
    if (more && last) meta.nextCursor = encodeEnquiryCursor(String(last.createdAt), String(last.id));
  }
  const comments = await store.listCommentsFor(page.map((e: any) => String(e.id)));
  const aiConfigured = (await opts?.aiConfigured) ?? true;
  const red = await redactEnquiryRows(page, comments as any[], aiConfigured);
  // Queue payloads ship without media bytes (see stripQueueMediaUrls) —
  // the modal fetches the open row whole on demand.
  const slim = stripQueueMediaUrls(red.enquiries);
  return json(200, {
    enquiries: slim,
    comments: red.comments,
    redactionPendingIds: red.redactionPendingIds,
    aiConfigured,
    ...meta,
  });
}

/** Redacted single-row read for restricted (procurement) viewers: the same
 *  bytes as the queue payload (same redaction, same enrichment cache) but
 *  WITH full media — dashboard modals fetch the open row on demand because
 *  queue payloads strip media for size. Reuses the list path's redaction so
 *  privileged preview and restricted viewers see identical bytes. */
export async function enquiryGetRedacted(
  store: EnquiryStore,
  id: string,
  aiConfigured: boolean,
): Promise<EnquiryResult> {
  const [row, comments] = await Promise.all([
    (store as any).getEnquiry(String(id)).catch(() => null),
    (store as any).listCommentsFor([String(id)]).catch(() => []),
  ]);
  if (!row) return json(404, { error: 'not found' });
  const red = await redactEnquiryRows([row], comments as any[], aiConfigured);
  await attachLocalQuoteState(red.enquiries as any[]);
  return json(200, {
    enquiry: red.enquiries[0] ?? null,
    comments: red.comments,
    redactionPendingIds: red.redactionPendingIds,
    aiConfigured,
  });
}

export async function enquiryCreate(store: EnquiryStore, me: MeResponse, body: any): Promise<EnquiryResult> {
  // EST No. is OPTIONAL (enter now or later) — only the row itself is created;
  // LLM auto-fill covers the structured fields, so everything is optional.
  const estNumber = String(body?.estNumber ?? "").trim();
  // Business unit (2026-12-16 reversal of the 2026-09-24 "server-resolved,
  // never client-writable" rule): the agent picks the organization on the form;
  // the sales head's default pre-selects it. Validated against the catalog so a
  // stale/unknown code can never be filed.
  let pickedOrg = "";
  try { pickedOrg = await resolveOrgCode(body?.organizationId); }
  catch (e: any) { return json(400, { error: e?.message ?? "unknown business unit" }); }
  if (!pickedOrg) pickedOrg = await defaultOrgCode();
  // Vendor quotes with junk amounts are rejected with a message — never
  // silently dropped (the old filter made quotes "save" then vanish).
  const rateError = validateRatesInput(body?.items);
  if (rateError) return json(400, { error: rateError });
  // Lead of = the agent who created the enquiry (no AI guessing). The
  // worker/express route pre-resolves the creator's roster row (login email,
  // then display name); a provided agent still wins (e.g. root assigning).
  // No roster match = unassigned ("") — never the auth-session id, which
  // belongs to a different id space and could resolve to the wrong person.
  const creatorAgentId = String(body.assignedAgentId || "");
  const source = normalizeEnquirySource(body.source);
  // Field Staff referral (attribution.ts): the enquiry belongs to the picked
  // FIELD STAFF — Lead By, 20% generator credit and Estimate.region all derive
  // from them. The sales agent who typed it is kept as loggedByAgentId (audit).
  let assignedAgentId = creatorAgentId;
  let fieldStaffId = "";
  let loggedByAgentId = "";
  if (isFieldStaffSource(source)) {
    const resolved = await resolveFieldStaff(store, body.fieldStaffId);
    if (!resolved.ok) return json(400, { error: resolved.error });
    fieldStaffId = resolved.row.id;
    assignedAgentId = resolved.row.id;
    loggedByAgentId = creatorAgentId;
  }
  // Daily enquiry number: atomic Setting counter, resets every IST day
  // (concurrent creates can never share a number — the old max+1 scan raced).
  // Root test enquiries skip the sequence (founder rule): Enquiry No is for
  // sales staff only, and root never takes the By. Null renders as "–" in
  // the shared label, so test rows stay visibly distinct. Sales numbering
  // is untouched — the counter only advances on sales creates.
  const now = new Date();
  const dailyNo = me.isRoot
    ? null
    : await store.allocateDailyNo(now);
  // No Title field in the form: a blank title becomes the enquiry number text.
  const title = String(body?.title ?? "").trim()
    || enquiryLabelText(dailyNo, now.toISOString(), source);
  const enquiry = await store.createEnquiry({
    estNumber,
    dailyNo,
    source,
    enquiryNumber: String(body?.enquiryNumber ?? ""),
    sourceLead: String(body?.sourceLead ?? ""),
    location: String(body?.location ?? ""),
    clientCompany: String(body?.clientCompany ?? ""),
    contactName: String(body?.contactName ?? ""),
    contactEmail: String(body?.contactEmail ?? ""),
    contactPhone: String(body?.contactPhone ?? ""),
    title,
    description: String(body?.description ?? ""),
    priority: String(body?.priority ?? "medium"),
    status: String(body?.status ?? "new"),
    assignedAgentId,
    fieldStaffId,
    loggedByAgentId,
    rateStatus: 'rate_pending',
    procurementSubmittedAt: "",
    sentRevisionAt: "",
    organizationId: pickedOrg,
    imageUrls: Array.isArray(body.imageUrls) ? body.imageUrls : [],
    activities: Array.isArray(body.activities) ? body.activities : [],
    additionalRequirements: (Array.isArray(body.additionalRequirements) ? body.additionalRequirements : [])
      .map((r: any) => (typeof r === "string" ? { text: r } : { text: String(r?.text ?? ""), imageUrl: r?.imageUrl || undefined }))
      .filter((r: any) => r.text.trim().length > 0),
    items: (Array.isArray(body.items) ? body.items : [])
      .map((r: any) => ({
        name: String(r?.name ?? '').slice(0, 300),
        qty: normalizeQty(r?.qty).slice(0, 120),
        spec: String(r?.spec ?? '').slice(0, 2000),
        media: parseItemMedia(r?.media),
        rates: parseItemRates(r?.rates),
        rateAvailable: r?.rateAvailable === true,
      }))
      .filter((r: any) => String(r.name ?? '').trim() || String(r.qty ?? '').trim() || String(r.spec ?? '').trim() || r.media.length > 0 || (r.rates ?? []).length > 0)
      .slice(0, 100),
    });
  const created = enquiry as any;
  if ((created.items ?? []).some((it: any) => (it.rates ?? []).length > 0)) {
    await store.updateEnquiry(created.id, { rateStatus: 'rates_received' } as any);
    created.rateStatus = 'rates_received';
  }
  // Org tagging fallback: a unique Zoho match fills a BLANK business unit.
  // The agent's pick always wins (2026-12-16); the estimate link only helps
  // when no unit was chosen. Ambiguous/not-yet-synced numbers stay '' and
  // resolve at Check & Assign time (agent picks the org).
  let createdOrg = String((created as any).organizationId ?? '');
  if (!createdOrg && estNumber) {
    try {
      const { resolveEnquiryOrg } = await import('../estimate-link');
      createdOrg = await resolveEnquiryOrg(estNumber);
      if (createdOrg) {
        await store.updateEnquiry(created.id, { organizationId: createdOrg } as any)
          .catch((e: any) => console.error(`[enquiries] ${created.id}: organization not saved: ${e?.message}`));
        created.organizationId = createdOrg;
      }
    } catch { /* fail-open */ }
  }
  // Enquiry-linked estimate attribution: a Zoho estimate number on the row
  // assigns that estimate to this enquiry's agent when it is free (never
  // steals, never fails the save — a not-yet-synced estimate is picked up by
  // the daily sweep in runLeadConversion).
  if (estNumber && assignedAgentId) {
    await linkEnquiryEstimate({
      estimateNumber: estNumber,
      agentId: assignedAgentId,
      label: `enquiry ${String(created.enquiryNumber ?? created.id)}`,
      organizationId: createdOrg,
    }).catch(() => undefined);
  }
  // Scope-safe broadcast: a summary only (counts + label parts) — never the
  // full row, which carries client PII to every connected screen.
  const summary = summarizeEnquiry(created);
  // Enquiry → Estimate creator sync: Lead of (Estimate.createdBy) is mapped
  // ENTIRELY from the enquiry agent (Enquiry.estNumber = Estimate.estimateNumber).
  // Overwrites always; fail-open so an enquiry save never fails on it.
  if (estNumber && assignedAgentId) {
    try {
      const { syncEstimateCreatorFromEnquiry } = await import('../estimate-link');
      // Pin the org: on a BUI/DPG number clash the creator must land on the
      // enquiry's own org row, never the other org's duplicate.
      await syncEstimateCreatorFromEnquiry(estNumber, assignedAgentId, createdOrg);
    } catch { /* fail-open */ }
  }
  const body_ = canManageRates(me) ? enquiry : stripMarginFields(enquiry as any, { hideRequests: !canSeeProcurementRequests(me) });
  return {
    status: 201,
    body: body_,
    live: { type: LiveEvent.Enquiries, extra: { action: "created", id: created.id, summary } },
  };
}

/** Run a save on ONE version of the enquiry; if another save lands first, redo
 *  it on the new version so both survive. */
async function onCurrentRow(store: EnquiryStore, id: string, save: (pinned: EnquiryStore) => Promise<EnquiryResult>): Promise<EnquiryResult> {
  try {
    return await retryStale(async () => {
      const row = await store.getEnquiry(id);
      return row ? save(pinnedStore(store, row)) : json(404, { error: "not found" });
    });
  } catch (e) {
    if (e instanceof StaleWriteError) return json(409, { error: e.message, code: "stale" });
    throw e;
  }
}

export function enquiryAddRequirement(store: EnquiryStore, me: MeResponse, id: string, body: any): Promise<EnquiryResult> {
  return onCurrentRow(store, id, (pinned) => addRequirementOnce(pinned, me, id, body));
}

async function addRequirementOnce(store: EnquiryStore, me: MeResponse, id: string, body: any): Promise<EnquiryResult> {
  const text = String(body?.text || "").trim();
  const imageUrl = body?.imageUrl ? String(body.imageUrl) : undefined;
  // Multi-photo detail flow sends `imageUrls[]`; single-photo callers send `imageUrl`.
  const imageUrls = Array.isArray(body?.imageUrls)
    ? body.imageUrls.map((u: any) => String(u ?? '')).filter(Boolean).slice(0, 8)
    : [];
  if (!text && !imageUrl && imageUrls.length === 0) return json(400, { error: "text required" });
  const existing = await store.getEnquiry(id);
  if (!existing) return json(404, { error: "not found" });
  // Single-flight: an unprocessed aiPending row means the intake split is
  // still working (or a previous click already queued it). A second append
  // would split twice and duplicate every line — refuse with 409 so the UI
  // can point at the in-progress row instead of creating twins.
  if (Array.isArray((existing as any).items) && (existing as any).items.some((it: any) => it?.aiPending === true)) {
    return json(409, { error: "AI split already in progress for this enquiry — wait for the pending item to resolve before adding again." });
  }
  // An additional requirement is simply a NEW LINE ITEM: appended to the
  // previous items with no vendor rates, so it shows up as rate-pending in
  // Procurement and then flows to Management Review like any other item.
  // (Legacy `additionalRequirements` rows stay readable; new adds go to items.)
  const mediaSrc = imageUrl ? [{ type: "image", url: imageUrl }] : imageUrls.map((url: string) => ({ type: "image", url }));
  const newItem = {
    name: "",
    qty: "",
    spec: text.slice(0, 2000),
    media: parseItemMedia(mediaSrc),
    rates: [],
    // Flagged aiPending so the Worker-native vision intake splits this text
    // into catalogue lines exactly like the detail-view "Add via AI" flow
    // (see applyIntakeBulkResult).
    aiPending: true,
  };
  const patch: any = { items: [...((existing as any).items || []), newItem] };
  // A finalized enquiry with a new item has pending work again — reopen it so
  // the procurement queue (and, after rating, management review) picks it up.
  // A SENT one needs the full revision (marker + cleared handoff): without it
  // Zoho keeps deriving sent and both desks treat the row as terminal while
  // the new line waits for a rate that can never arrive.
  const wasSent = String((existing as any).rateStatus ?? '') === 'sent';
  if (wasSent) {
    patch.rateStatus = 'finalized';
    patch.sentRevisionAt = new Date().toISOString();
    patch.procurementSubmittedAt = '';
  } else if ((existing as any).rateStatus === "finalized") patch.rateStatus = "rate_pending";
  const enquiry = await store.updateEnquiry(id, patch);
  if (!enquiry) return json(404, { error: "not found" });
  return {
    status: 201,
    body: { requirement: { text, imageUrl }, enquiry },
    live: { type: LiveEvent.Enquiries, extra: { action: "requirement", id, summary: summarizeEnquiry(enquiry) } },
  };
}

export function enquiryUpdate(store: EnquiryStore, me: MeResponse, id: string, body: any): Promise<EnquiryResult> {
  return onCurrentRow(store, id, (pinned) => updateOnce(pinned, me, id, body));
}

async function updateOnce(store: EnquiryStore, me: MeResponse, id: string, body: any): Promise<EnquiryResult> {
  const picked = pickEnquiryFields(body || {});
  const updates: any = picked ?? {};
  // Business unit (2026-12-16): the agent may re-file the enquiry. Validated
  // against the catalog here (async), never through pickEnquiryFields (sync).
  if (body?.organizationId !== undefined) {
    try { updates.organizationId = await resolveOrgCode(body.organizationId); }
    catch (e: any) { return json(400, { error: e?.message ?? 'unknown business unit' }); }
  }
  // Revise verb (privileged only, enforced in applySentRevision): reopen a
  // `sent` enquiry for additional scope. Read off `body` — never stored.
  if ((body as any)?.reviseSent === true) updates.reviseSent = true;
  // Conclude-revision verb: the revision is re-quoted and the row goes back out
  // as sent (clears sentRevisionAt). Read off `body` — never stored.
  if ((body as any)?.concludeRevision === true) updates.concludeRevision = true;
  if (!Object.keys(updates).length) return json(400, { error: "no valid fields" });
  const before = await store.getEnquiry(id);
  let storedForItems = before;
  // Reject junk quote amounts with a message instead of dropping them.
  if (Array.isArray((body as any)?.items)) {
    const rateError = validateRatesInput((body as any).items, (storedForItems as any)?.items);
    if (rateError) return json(400, { error: rateError });
  }
  // Items derive from manual entry — except `aiPending` raw items from the
  // detail-view "Add via AI" flow (and additional-requirements), which the
  // Worker-native vision intake replaces with split lines (see
  // applyIntakeBulkResult): a description edit preserves them; explicit
  // item saves carry `items`.
  const privileged = canManageRates(me);
  const restricted = isRestrictedViewer(me);
  // Acting surface: privileged writers (root/admin) working inside the
  // procurement queue declare `surface: 'procurement'` so their trail stamps
  // read Procurement instead of Management. One-way only — a non-privileged
  // writer can never claim a higher role than their scopes allow.
  const declaredSurface = String((body as any)?.surface ?? '').trim().toLowerCase();
  const hasProcurementScope = Array.isArray((me as any)?.scopes) && (me as any).scopes.includes('procurement');
  // Procurement-scoped writers may omit `surface` on non-UI callers; treat
  // them as procurement so identity stays server-pinned and loop replies
  // stamp the right desk.
  const writeSurface = declaredSurface || (!privileged && hasProcurementScope ? 'procurement' : '');
  const actingProcurement = restricted || writeSurface === 'procurement';
  // Field Staff attribution: revalidate only when the SOURCE changes or a
  // different field staff is picked. Partial updates (status/rates/comments)
  // never touch attribution, so historical rows stay editable even after the
  // staff member is deleted/absent.
  {
    const incomingSource = (updates as any).source;
    const storedSource = String((storedForItems as any)?.source ?? '');
    const storedFieldStaffId = String((storedForItems as any)?.fieldStaffId ?? '');
    const incomingFieldStaffId = String((updates as any).fieldStaffId ?? '');
    const sourceChanged = incomingSource !== undefined && String(incomingSource) !== storedSource;
    const staffChanged = !!incomingFieldStaffId && incomingFieldStaffId !== storedFieldStaffId;
    if (sourceChanged || staffChanged) {
      if (isFieldStaffSource(incomingSource ?? storedSource)) {
        const resolved = await resolveFieldStaff(store, incomingFieldStaffId || storedFieldStaffId);
        if (!resolved.ok) return json(400, { error: resolved.error });
        (updates as any).fieldStaffId = resolved.row.id;
        (updates as any).assignedAgentId = resolved.row.id;
        if (!isFieldStaffSource(storedSource)) {
          const logger = String((storedForItems as any)?.loggedByAgentId ?? (storedForItems as any)?.assignedAgentId ?? '');
          if (logger && logger !== resolved.row.id) (updates as any).loggedByAgentId = logger;
        }
      } else if (sourceChanged) {
        (updates as any).fieldStaffId = '';
      }
    }
  }
  let storedItems: any[] = Array.isArray((storedForItems as any)?.items) ? (storedForItems as any).items : [];
  if (Array.isArray((updates as any).activities)) {
    (updates as any).activities = mergeActivities((storedForItems as any)?.activities, (updates as any).activities);
  }
  let merge: ItemMerge | null = null;
  if (Array.isArray((updates as any).items)) {
    // Pair lines by id and keep what others saved meanwhile (item-merge.ts).
    // `storedItems` is re-ordered to match, so everything below can go by slot.
    const base = Array.isArray(body?.itemBase) ? (pickEnquiryFields({ items: body.itemBase }) as any).items : null;
    merge = mergeItems((updates as any).items, storedItems, base, { privileged, lockIdentity: restricted || writeSurface === 'procurement' });
    if (merge.conflicts.length) return json(409, { error: merge.message, code: 'stale_item', conflicts: merge.conflicts });
    storedItems = merge.stored;
    storedForItems = { ...(storedForItems as any), items: merge.stored.filter(Boolean) };
    (updates as any).items = merge.items;
    // Item lifecycles (rates/spec/thread per role) — see update.ts.
    const { normalizeItemWrites } = await import('../update');
    (updates as any).items = normalizeItemWrites((updates as any).items, {
      storedItems, privileged, restricted, actingProcurement, surface: writeSurface,
    } as any);
  }
  // Source change retitles auto-titles — see update.ts retitleOnSourceChange.
  const { retitleOnSourceChange } = await import('../update');
  retitleOnSourceChange(updates, storedForItems);
  // Submit-to-Management lifecycle + reopen + auto-finalize — see update.ts.
  const concludingRevision = (updates as any).concludeRevision === true
    && !!String((storedForItems as any)?.sentRevisionAt ?? '').trim();
  {
    const { applyRateLifecycles, applySentRevision } = await import('../update');
    const reviseErr = applySentRevision(updates, {
      storedRateStatus: String((storedForItems as any)?.rateStatus ?? ''),
      storedRevision: String((storedForItems as any)?.sentRevisionAt ?? ''),
      privileged,
    });
    if (reviseErr) return json(403, { error: reviseErr });
    applyRateLifecycles(updates, { storedForItems, storedItems, privileged, restricted, canConclude: canConcludeProcurement(me) });
  }
  // Completeness gate (all writers) — see update.ts assertFinalizeGate.
  if ((updates as any).rateStatus === 'finalized' || (updates as any).rateStatus === 'sent') {
    const merged: any[] = Array.isArray((updates as any).items)
      ? (updates as any).items
      : (Array.isArray((storedForItems as any)?.items) ? (storedForItems as any).items : []);
    // A revision closes on ITS scope: the lines it opened must be decided.
    // the whole-enquiry gate below would also count lines that were already
    // decided when the enquiry was first sent, which is what left an
    // under-revision row with no way out.
    if ((updates as any).rateStatus === 'sent' && String((storedForItems as any)?.sentRevisionAt ?? '').trim()) {
      const { revisionIncomplete } = await import('../update');
      if (revisionIncomplete(merged, 'finalized') >= 0) {
        return json(400, { error: 'Revision still open — decide every new item before you conclude the revision' });
      }
    }
    const { assertFinalizeGate } = await import('../update');
    const gateErr = assertFinalizeGate(merged, (updates as any).rateStatus);
    if (gateErr) return json(400, { error: gateErr });
  }
  if (!privileged) {
    // Sales "Mark as sent" / revision conclusion: a local quotation is the
    // document. The old Zoho EST No. is historical metadata, never a gate once
    // the enquiry has a live local quote. Legacy rows without one keep the
    // old EST check so their finalisation path does not regress.
    if ((updates as any).rateStatus === 'sent') {
      const current = await store.getEnquiry(id).catch(() => null);
      if (!current) return json(404, { error: 'not found' });
      if (!concludingRevision && String((current as any).rateStatus ?? '') !== 'finalized') {
        return json(400, { error: 'Only finalized enquiries can be marked as sent' });
      }
      const { liveQuoteForEnquiry } = await import('../../core-quote/store');
      const localQuote = await liveQuoteForEnquiry(id).catch(() => null);
      if (!localQuote && concludingRevision) {
        return json(400, { error: 'Create the quotation before returning to Quote Stage' });
      }
      if (!localQuote && !String((current as any).estNumber ?? '').trim()) {
        return json(400, { error: 'Add EST No. before marking as sent', needEstNumber: true });
      }
    } else {
      delete (updates as any).rateStatus;
    }
  }
  // Adding a line to an already-sent enquiry is an implicit revision (see
  // update.ts applyImplicitSentRevision): leaving the row sent and stamped
  // hid the new, unquoted line from both desks forever. Runs after the
  // non-privileged scrub and before auto-advance, so it is not gated as a
  // finalize commitment.
  {
    const { applyImplicitSentRevision } = await import('../update');
    applyImplicitSentRevision(updates, { stored: storedForItems, surface: writeSurface, added: merge?.added });
  }
  // Auto-advance the workflow: first vendor rate moves Rate Pending → Received.
  // Finalized is set explicitly by Management (guarded above) — except the
  // all-available case below, which no role can produce by hand.
  if ((updates as any).rateStatus === undefined) {
    const current = await store.getEnquiry(id).catch(() => null);
    const mergedItems = Array.isArray((updates as any).items)
      ? (updates as any).items
      : ((current as any)?.items ?? []);
    const cur = String((current as any)?.rateStatus ?? '');
    if ((cur === '' || cur === 'rate_pending') && mergedItems.some((it: any) => ((it as any).rates ?? []).length > 0)) {
      (updates as any).rateStatus = 'rates_received';
    }
    // All-quoted shortcut (any writer): every item rate-available with no
    // open spec flag means nothing left to decide — no procurement queue,
    // no management decision. Flip straight to finalized so Mark as Sent
    // enables in realtime on the same save. Empty rows and flagged rows
    // never flip (flags must resolve first).
    if ((cur === '' || cur === 'rate_pending' || cur === 'rates_received')
      && mergedItems.length > 0
      && mergedItems.every((it: any) => it?.rateAvailable === true)
      && !mergedItems.some((it: any) => it?.specIssue)) {
      (updates as any).rateStatus = 'finalized';
    }
    // Late-quote note (any writer): a new vendor quote on a finalized row
    // KEEPS the committed decision so sales keeps the previous rate (see
    // update.ts) — rateStatus stays `finalized`. Management is notified via
    // live event + thread entry and revises only if needed. Sent rows never
    // reopen implicitly (explicit `reviseSent` by management is the only way).
    if (cur === 'finalized') {
      const { applyLateQuoteReopen } = await import('../update');
      applyLateQuoteReopen(updates, {
        storedItems,
        storedRateStatus: cur,
        actedBy: actingProcurement ? 'procurement' : privileged ? 'management' : 'sales',
      });
    }
  }
  const enquiry = await store.updateEnquiry(id, updates);
  if (!enquiry) return json(404, { error: "not found" });
  // The PATCH echo drives optimistic row merges; keep the quote link so a
  // quoted row never drops out of Quote Stage until the next queue refresh.
  await attachLocalQuoteState([enquiry as any]);
  // Keep the linked Zoho estimate's creator in sync: enquiry agent always wins.
  // When the EST No. itself changed (or was cleared), reconcile the OLD
  // number too — otherwise its By goes stale with no mapping behind it.
  try {
    const { syncEstimateCreatorFromEnquiry, reconcileEstimateCreator } = await import('../estimate-link');
    const finalEst = String((enquiry as any)?.estNumber ?? '').trim();
    const prevEst = String((storedForItems as any)?.estNumber ?? '').trim();
    const nextAgent = (updates as any)?.assignedAgentId !== undefined
      ? String((updates as any).assignedAgentId ?? '')
      : String((enquiry as any)?.assignedAgentId ?? '');
    if (finalEst && nextAgent.trim()) {
      // Org-pinned like create (cross-org clash safety).
      await syncEstimateCreatorFromEnquiry(finalEst, nextAgent, String((enquiry as any)?.organizationId ?? ''));
    }
    if (prevEst && prevEst !== finalEst) await reconcileEstimateCreator(prevEst, String((enquiry as any)?.organizationId ?? ''));
  } catch { /* fail-open */ }
  const canSeeMargins = canManageRates(me);
  return {
    status: 200,
    body: canSeeMargins ? enquiry : stripMarginFields(enquiry as any, { hideRequests: !canSeeProcurementRequests(me) }),
    live: { type: LiveEvent.Enquiries, extra: { action: "updated", id, summary: summarizeEnquiry(enquiry) } },
  };
}

/**
 * Scoped single-row read for live merge: the broadcast carries ids only, so
 * each view fetches the one changed row (server-scoped) instead of the full
 * list. Restricted (procurement) viewers get 403 here — their redacted
 * payload only comes from the list endpoint; the frontend keeps the
 * debounced list refetch for that view.
 */
export async function enquiryGet(store: EnquiryStore, me: MeResponse, id: string): Promise<EnquiryResult> {
  if (isRestrictedViewer(me)) return json(403, { error: "restricted", restricted: true });
  // Comments are scoped by enquiry id only — fetch them alongside the row
  // instead of a second serial D1 round trip.
  const [enquiry, comments] = await Promise.all([
    store.getEnquiry(id).catch(() => null),
    store.listComments(id).catch(() => []),
  ]);
  if (!enquiry) return json(404, { error: "not found" });
  await attachLocalQuoteState([enquiry as any]);
  const body = canManageRates(me) ? enquiry : stripMarginFields(enquiry as any, { hideRequests: !canSeeProcurementRequests(me) });
  return json(200, { enquiry: body, comments });
}

export async function enquiryComments(store: EnquiryStore, me: MeResponse, enquiryId: string, opts?: RedactOpts): Promise<EnquiryResult> {
  const all = await store.listComments(enquiryId);
  // Procurement sees only the shared ops thread; sales/management see both.
  const list = opts?.redact
    ? (all as any[]).filter((cm) => normalizeVisibility((cm as any)?.visibility) === 'procurement')
    : all;
  if (!opts?.redact) return json(200, list);
  // AI-only: serve cached rewrites whose hashes match; withhold the rest.
  const red = await redactCommentList(enquiryId, list as any[], opts?.aiConfigured ?? true);
  return json(200, { comments: red.comments, redactionPendingIds: red.redactionPendingIds, aiConfigured: opts?.aiConfigured ?? true });
}

/** Intake panel (unstructured intake → items + price-memory suggestions).
 *  Stored by the GH intake runner at `enquiry:intake:<id>` (7d TTL).
 *  Restricted (procurement) viewers get names/routes/missing only — final
 *  rates stay out of their payload, same margin policy as stripMarginFields. */
export async function enquiryIntake(me: MeResponse, enquiryId: string): Promise<EnquiryResult> {
  let raw: unknown = null;
  try {
    raw = await cacheGet<Record<string, any>>(`enquiry:intake:${enquiryId}`, 7 * 24 * 60 * 60 * 1000);
  } catch { raw = null; }
  if (!raw || typeof raw !== 'object') return json(200, { ready: false });
  const restricted = isRestrictedViewer(me);
  const suggestions = (Array.isArray((raw as any).suggestions) ? (raw as any).suggestions : []).map((s: any) => {
    const base: Record<string, unknown> = {
      itemIndex: s?.itemIndex, memoryId: s?.memoryId, score: s?.score, name: s?.name, route: s?.route,
    };
    if (!restricted && s?.finalRate !== undefined) base.finalRate = s.finalRate;
    return base;
  });
  return json(200, {
    ready: true,
    at: (raw as any).at ?? null,
    suggestions,
    missing: Array.isArray((raw as any).missing) ? (raw as any).missing : [],
    candidates: restricted ? [] : (Array.isArray((raw as any).candidates) ? (raw as any).candidates : []),
  });
}

export async function enquiryAddComment(store: EnquiryStore, me: MeResponse, enquiryId: string, body: any): Promise<EnquiryResult> {
  const content = String(body?.content || "").trim();
  if (!content) return json(400, { error: "content required" });
  // Scope: restricted (procurement) writers can only post to the shared ops
  // thread; sales/management choose, defaulting to their private thread.
  // Replies inherit the parent's scope — cross-scope replies are rejected.
  let visibility = isRestrictedViewer(me) ? 'procurement' : normalizeVisibility(body?.visibility);
  const parentId = body?.parentId ? String(body.parentId) : null;
  if (parentId) {
    const siblings = await store.listComments(enquiryId).catch(() => []);
    const parent = (siblings as any[]).find((cm) => String(cm?.id) === parentId);
    if (!parent) return json(400, { error: "parent comment not found" });
    visibility = normalizeVisibility((parent as any)?.visibility);
  }
  const comment = await store.addComment({
    enquiryId,
    agentId: Number(body?.agentId) || 0,
    content,
    parentId,
    imageUrl: body?.imageUrl ? String(body.imageUrl) : undefined,
    visibility,
  } as any);
  // Scope-safe: comment content is free text (never broadcast); receivers
  // refetch the scoped thread instead.
  const updated = await store.getEnquiry(enquiryId).catch(() => null);
  return {
    status: 201,
    body: comment,
    live: {
      type: LiveEvent.Enquiries,
      extra: { action: "comment", id: (comment as any).id, enquiryId, visibility, summary: updated ? summarizeEnquiry(updated) : undefined },
    },
  };
}
