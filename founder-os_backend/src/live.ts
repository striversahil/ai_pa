// Canonical live-update event catalog + broadcast helper.
//
// Every dashboard data-write path should call `broadcastLive(c, LiveEvent.X)`
// so open tabs refetch instantly via the EventHub WebSocket (/api/events).
// The hub is backing-store agnostic; `broadcastLive` is a no-op when EVENT_HUB
// is not bound (e.g. local/dev without the Durable Object).

import { settleInvalidations } from "./shared/cache-gens";

export const LiveEvent = {
  Estimates: "estimates",
  Baseline: "baseline",
  Automation: "automation",
  Messages: "messages",
  Digests: "digests",
  Tasks: "tasks",
  Brief: "brief",
  PendingItems: "pending-items",
  FounderNotes: "founder-notes",
  Contacts: "contacts",
  Brain: "brain",
  Email: "email",
  Automations: "automations",
  Marketing: "marketing",
  Sheet: "sheet",
  Enquiries: "enquiries",
  Autopilot: "autopilot",
  /** CRM sales-order pipeline snapshot refreshed by the GH runner. */
  Crm: "crm",
  Chat: "chat",
  /**
   * Telecalling assignment/risk/roster writes (engine runs, root/sales-head control,
   * effort-sync). Typed member so refactors are compiler-checked — previously
   * a raw "telecalling" string at every call site.
   */
  Telecalling: "telecalling",
  /**
   * Accounts taskbar writes (daily logging, remarks, attachments, root
   * roster/template changes). Typed member so refactors are compiler-checked.
   */
  Accounts: "accounts",
  DigitalMarketing: "digital-marketing",
  /** Human Resources task/expense writes (roster, delegated tasks, ledger). */
  HumanResources: "human-resources",
  /** Debtors Tracker writes (paste imports, corrections, situation saves). */
  Debtors: "debtors",
  /** Product Line master writes (products, guide questions, vendors). */
  ProductLine: "product-line",
  /**
   * Reporting Sheet writes (one section save). Viewers refetch on this type;
   * the payload is tiny (a few dozen rows), so no narrow subscription needed.
   */
  Reporting: "reporting",
  /**
   * App settings writes (root-only key/value changes). Only the Settings
   * dashboard subscribes — it must not refetch because an unrelated screen
   * saved something, and no other dashboard renders settings.
   */
  Settings: "settings",
  /** Integration hub: a source was added/removed/rotated (panel refetch). */
  Integrations: "integrations",
  /** A new normalized activity event landed (feed moves live). */
  Ingest: "ingest",
  /**
   * Customer master writes (record edits, duplicate-group review, JSON
   * re-import, editor appointments). Dashboards listening on this type refetch;
   * the master table deliberately does NOT subscribe to the generic
   * `data-changed` event — its payload is ~2.6k rows and must not reload every
   * time an unrelated screen saves something.
   */
  MasterData: "master-data",
  /**
    * Agent call-disposition tag tap (Lead Conversion view). Deliberately NOT
   * "telecalling": dashboards refetch wholesale on that type, and a tag save
   * would fan out into ~20 requests (leaderboard + generation + roster + every
   * agent view). The tag delta rides INSIDE this event and each tab patches
   * the single row locally (Sheets-style) — 1 PUT + 1 light reconcile fetch
   * per tap. The post-cache tag overlay guarantees the next full read agrees.
   */
  TelecallingTag: "telecalling-tag",
  /**
   * Field Staff visit writes (check-in/ping/out, mill rows, expenses,
   * follow-ups). The Field Staff board subscribes to this + the generic
   * `data-changed` (enquiry auto-creates ride the Enquiries event).
   */
  FieldStaff: "field-staff",
  /**
   * Generic "data changed somewhere" event, emitted automatically by the
   * auto-live middleware for ANY mutating /api/* request whose handler did not
   * already broadcast a typed event. Frontends that subscribe to everything
   * (the default for new dashboards — omit `events` in useLiveQuery) refetch on
   * this, so a brand-new endpoint/view goes live with ZERO wiring.
   */
  DataChanged: "data-changed",
  /** Android device call-log ingest, pairing and device config changes. */
  DeviceCalls: "device-calls",
  /** Stock inventory writes (SKU catalogue + movements). */
  Stock: "stock",
  /** In-app notifications (Phase 6a): new core_notification rows for the reader. */
  Notifications: "notifications",
  /** Lead ledger writes (Phase 7): qualify/drop + new unqualified rows. */
  Leads: "leads",
  /** Frontend deployment notification (reserved infrastructure event — never
   *  triggers business dashboard refetches). Client fetches /api/app-version. */
  AppUpdate: "app-update",
} as const;

export type LiveEventType = (typeof LiveEvent)[keyof typeof LiveEvent];

/**
 * Marker set on the Hono context when a handler broadcasts (typed) live events,
 * so the auto-live middleware knows NOT to double-emit a generic `data-changed`.
 */
export const LIVE_BROADCAST_MARKER = Symbol.for("founder.liveBroadcasted");

export function markLiveBroadcasted(c: any): void {
  try { c[LIVE_BROADCAST_MARKER] = true; } catch { /* noop */ }
}

export function hasLiveBroadcasted(c: any): boolean {
  try { return !!c[LIVE_BROADCAST_MARKER]; } catch { return false; }
}

const HELD_LIVE = "__heldLiveSends";

/** Request middleware (createApp): hold this request's live sends, then after
 *  the handler, wait for its cache invalidations and release them. Writes
 *  also return only after their invalidations landed, so a client's own
 *  reload after the response can never read a pre-save copy. */
export async function flushLiveAfterWrite(c: any, next: () => Promise<void>): Promise<void> {
  const held: Array<() => Promise<unknown>> = [];
  try { c.set(HELD_LIVE, held); } catch { /* no context store: send directly */ }
  try {
    await next();
  } finally {
    try { c.set(HELD_LIVE, undefined); } catch { /* ignore */ }
    await settleInvalidations();
    for (const send of held) {
      if (c.executionCtx && typeof c.executionCtx.waitUntil === "function") c.executionCtx.waitUntil(send());
      else void send();
    }
  }
}

export function broadcastLive(
  c: any,
  type: string,
  extra: Record<string, unknown> = {},
): void {
  try {
    markLiveBroadcasted(c);
    const ns = c.env && c.env.EVENT_HUB;
    if (!ns) return;
    const stub = ns.get(ns.idFromName("global"));
    if (c.executionCtx && typeof c.executionCtx.waitUntil === "function") {
      // A live event makes every open screen reload. It must not leave before
      // the cache invalidations of this write are visible (cache-gens.ts), or
      // the reload is answered with the pre-save payload. Inside a request the
      // send is held until the response is ready (flushLiveAfterWrite); after
      // that (background work) it waits for pending invalidations itself.
      const send = () => settleInvalidations().then(() => stub
        .fetch(
          new Request("https://hub/broadcast", {
            method: "POST",
            body: JSON.stringify({ type, ...extra }),
          }),
        ))
        .catch(() => {});
      const held: Array<() => Promise<unknown>> | undefined = typeof c.get === "function" ? c.get(HELD_LIVE) : undefined;
      if (held) held.push(send);
      else c.executionCtx.waitUntil(send());
    }
  } catch {
    /* never block the write path */
  }
}