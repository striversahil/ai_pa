// ─────────────────────────────────────────────────────────────────────────────
// worker/context.ts — shared context for every route module + cron.
//
// Centralises the pieces worker.ts used to define inline: the Bindings type,
// env bootstrap, lazy deps(), boot logic, auth/scope guards, cache middleware
// and the small per-domain helper functions (chat/enquiry send, admin guard,
// live broadcast, waengine media enrichment, csv/lead parsing, …). Route
// modules import only what they need from here.
// ─────────────────────────────────────────────────────────────────────────────
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { broadcastLive, LiveEvent, hasLiveBroadcasted } from '../live';
import * as AuthRoutes from '../modules/auth/routes';
import { createAuthStore } from '../modules/auth/store';
import { authEnabled, getMe, isApproved, requireScope } from '../modules/auth/service';
import { AuthError } from '../modules/auth/types';
import { readSessionCookie } from '../modules/auth/session';
import { pollUntil } from '../shared/single-flight';
import { createChatStore, resolveLinkedSender } from '../modules/chat/store';
import * as ChatRoutes from '../modules/chat/routes';
import { createEnquiryStore } from '../modules/enquiries/store';
import * as EnquiryRoutes from '../modules/enquiries/routes';
import { cacheDel } from '../shared/cache';
import { DASHBOARD_SLUGS } from '../modules/automation/dashboardSlugs';
import { isSystemGeneratedComment } from '../shared/systemComment';
import { getEstimatesPayload } from '../shared/estimates-cache';
import { getViewerMe } from './viewer';
import { resolveEmployeeAccess } from '../modules/auth/employee-access';
import { setGatewayMetricSink } from '../shared/ai-gateway-parts/metrics';
import { recordKeyCall } from './ai-gateway-health';
import { readViewAsCookie, isReadOnlyViewAsRequest, clearViewAsCookieHeader } from '../modules/auth/view-as-pure';
import { AsyncLocalStorage } from 'node:async_hooks';
import { eventDatabase, useReadTrace, type ReadTrace } from '../shared/event-database';
import { recordRead } from './read-event';
import { isSalesDataPath } from '../modules/auth/sales-data-gate';

const readScope = new AsyncLocalStorage<ReadTrace>();
useReadTrace(() => readScope.getStore());

export type Bindings = {
  DB: D1Database;
  CHAT_FILES?: KVNamespace;
  CACHE_KV?: KVNamespace;
  CALL_RECORDINGS?: R2Bucket;
  /** Field expense receipts (private). Served only through the field routes. */
  FIELD_RECEIPTS?: R2Bucket;
/** Enquiry item media bytes for EnquiryFile rows with storage='r2'. */
  ENQUIRY_FILES?: R2Bucket;
  EVENT_HUB?: DurableObjectNamespace;
  ASYNC_RUNNER?: DurableObjectNamespace;
  CHAT_ROOM?: DurableObjectNamespace;
  /** Service binding to the same-account ap_flow Worker for outbound API calls. */
  AP_FLOW?: { fetch(request: Request): Promise<Response> };
  /** Shared `crm` queue producer (attendance scanner events). */
  ATTENDANCE_QUEUE?: any;
  SHARED_SECRET?: string;
  /** ap_flow outbound webhook signing secret (X-Apflow-Signature). */
  AP_FLOW_WEBHOOK_SECRET?: string;
  /** When set (staging only), direct Worker requests must carry this secret
   *  from the Pages proxy (`x-fos-proxy-secret`); browsers hit Pages. */
  STAGING_PROXY_SECRET?: string;
  ALLOWED_ORIGINS?: string;
  TOKEN_WEBHOOK_KEY?: string;
  LINKEDIN_CLIENT_ID?: string;
  LINKEDIN_CLIENT_SECRET?: string;
  PUBLIC_ORIGIN?: string;
  WA_ENGINE_API_KEY?: string;
  LLM_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODEL?: string;
  ZOHO_BOOKS_SENT_URL?: string;
  ZOHO_BOOKS_AUTH_TOKEN?: string;
  GOOGLE_SERVICE_ACCOUNT_JSON?: string;
  GROQ_API_KEYS?: string;
  GITHUB_ACCESS_TOKEN?: string;
  [key: string]: unknown;
};

// ── Env bootstrap (must run before any module import is exercised) ──────────
export function bootstrapEnv(env: Bindings) {
  const envObj: Record<string, any> = {
    NODE_ENV: 'production',
    // Live fan-out binding: core modules (notify) read it from the snapshot so a
    // notification insert can push a scoped hint without a Hono context.
    EVENT_HUB: env.EVENT_HUB,
    LLM_API_KEY: (env.LLM_API_KEY as string) || '',
    LLM_BASE_URL: (env.LLM_BASE_URL as string) || 'http://127.0.0.1:20128/v1',
    LLM_MODEL: (env.LLM_MODEL as string) || 'groq/openai/gpt-oss-120b',
    WA_ENGINE_BASE_URL: 'https://waengine.pro/api/v1',
    WA_ENGINE_API_KEY: (env.WA_ENGINE_API_KEY as string) || '',
    ZOHO_BOOKS_SENT_URL: (env.ZOHO_BOOKS_SENT_URL as string) || '',
    ZOHO_BOOKS_AUTH_TOKEN: (env.ZOHO_BOOKS_AUTH_TOKEN as string) || '',
    ZOHO_CURL_CONTENT: (env.ZOHO_CURL_CONTENT as string) || '',
    GOOGLE_SERVICE_ACCOUNT_JSON: (env.GOOGLE_SERVICE_ACCOUNT_JSON as string) || '',
    ALLOWED_ORIGINS: (env.ALLOWED_ORIGINS as string) || '',
    DATABASE_URL: '',
  };
  (globalThis as any).__WORKER_ENV__ = envObj;
  (globalThis as any).__WORKER_LOG_LEVEL__ = 'info';
  const { initD1 } = require('../shared/prisma-d1');
  initD1(env);
  const { initCache } = require('../shared/cache');
  initCache(env);
}

// Lazily require modules after bootstrap so config/prisma read the right globals.
export const deps = () => {
  const { prisma } = require('../shared/prisma-d1');
  const { StorageRepository } = require('../modules/storage/repository');
  const { WhatsAppService } = require('../modules/whatsapp/service');
  const { DigestService } = require('../modules/digest/service');
  const { TasksService } = require('../modules/tasks/service');
  const { AIService } = require('../modules/ai/service');
  const { BrainService } = require('../modules/brain/service');
  const { AuditService } = require('../modules/audit/service');
  const { GoogleSheetsService } = require('../modules/google_sheets/service-worker');
  const { OutboundService } = require('../modules/whatsapp/outbound');
  const { MessageQueueService } = require('../modules/queue/service-worker');
  const { AutomationEngine } = require('../modules/automation/engine');
  const { processMessagesToDigests } = require('../automations/whatsapp-digest/process');
  const { SchedulerService } = require('../modules/scheduler/service-worker');
  const { AutomationRegistry } = require('../modules/automation/registry-worker');
  const { isSystemGeneratedComment } = require('../shared/systemComment');
  const { WhatsAppController } = require('../modules/whatsapp/controller-worker');
  const { executeCampaign, getCampaignStats, normalizePhone } = require('../automations/whatsapp-marketing/service');
  const { broadcastWhatsAppEvent } = require('../shared/sse-worker');
  const { EngineRegistry } = require('../shared/engine');
  const { WhatsappEngine } = require('../modules/whatsapp/engine');
  const { EmailEngine } = require('../modules/email/engine');
  return {
    prisma, StorageRepository, WhatsAppService, DigestService, TasksService, AIService,
    BrainService, AuditService, GoogleSheetsService, OutboundService,
    MessageQueueService, AutomationEngine, processMessagesToDigests, SchedulerService,
    AutomationRegistry, isSystemGeneratedComment, WhatsAppController, executeCampaign,
    getCampaignStats, normalizePhone, broadcastWhatsAppEvent, EngineRegistry, WhatsappEngine,
    EmailEngine,
  };
};

// ── Boot: register engines + load automations on first request ─────────────
// MUST be registered before any route so AutomationEngine is populated before
// handlers (e.g. /api/automations/:slug/data) run.
// Only automation-management + session (workspace data) routes wait for full boot; every other endpoint
// proceeds immediately. A failed/hung init is RETRYABLE by the next request.
export const BOOT_PATH_RE = /^\/api\/(trigger|automations|session|status|health)(\/|$)/;
const BOOT_TIMEOUT_MS = 20000;
// A boot whose request ended (or was cancelled) never finishes and never
// reports it: past this age it is abandoned and the next request boots again.
const BOOT_ABANDONED_MS = 6000;
// A read path must never pay for a cold automation registry. 15s here was the
// real cause of "the Sales leaderboard takes ages to load": every
// /api/session|automations|status request blocked on the registry load even
// when its own payload was already cached (2026-11-21). Handlers that genuinely
// need an entry self-heal per slug (getEntryOrReload), so waiting is optional.
const BOOT_WAIT_MS = 2000;
/** Cron/trigger callers are not interactive — they may wait for a full boot. */
const BOOT_WAIT_TRIGGER_MS = 15000;
const BOOT_MAX_ATTEMPTS = 5;
let bootAttempts = 0;
let bootSucceeded = false;
/** The boot in progress / finished. A plain record, never a shared promise. */
let boot: { startedAt: number; done: boolean } | null = null;

function currentBoot(): typeof boot {
  if (boot && !boot.done && Date.now() - boot.startedAt > BOOT_ABANDONED_MS) boot = null;
  return boot;
}

export function ensureBoot(): Promise<void> {
  const attempt = ++bootAttempts;
  const mine = { startedAt: Date.now(), done: false };
  boot = mine;
  return (async () => {
    const { SchedulerService } = deps();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, rej) => {
        timer = setTimeout(() => rej(new Error(`boot timeout after ${BOOT_TIMEOUT_MS}ms`)), BOOT_TIMEOUT_MS);
      });
      await Promise.race([SchedulerService.init(), timeout]);
      bootSucceeded = true;
      bootAttempts = 0;
      mine.done = true;
    } catch (e: any) {
      console.log(`Boot automation load failed (attempt ${attempt}):`, e?.message);
      if (boot === mine) boot = null; // retryable — next automations request re-kicks boot
    } finally {
      if (timer) clearTimeout(timer);
    }
  })();
}

export function bootStatus(): { attempts: number; automationsLoaded: number; healthy: boolean } {
  try {
    const loaded = (deps().AutomationEngine.all() as unknown[]).length;
    return { attempts: bootAttempts, automationsLoaded: loaded, healthy: loaded > 0 };
  } catch {
    return { attempts: bootAttempts, automationsLoaded: 0, healthy: false };
  }
}

export function resetBootAttemptsIfEmpty(): void {
  if (bootAttempts >= BOOT_MAX_ATTEMPTS) {
    try {
      if ((deps().AutomationEngine.all() as unknown[]).length === 0) bootAttempts = 0;
    } catch { /* deps not ready yet */ }
  }
}

export function shouldTriggerBoot(): boolean {
  return bootAttempts < BOOT_MAX_ATTEMPTS;
}

// Self-heal: if this isolate's registry is missing a slug, force one synchronous
// registry reload and retry. load() is idempotent (D1 upserts + map overwrite).
export async function getEntryOrReload(slug: string) {
  const { AutomationEngine, AutomationRegistry } = deps();
  const existing = AutomationEngine.get(slug);
  if (existing) return existing;
  try {
    await AutomationRegistry.load();
    console.log(`Registry self-heal: reloaded automations for missing slug '${slug}'`);
  } catch (e: any) {
    console.log(`Registry self-heal reload failed for '${slug}':`, e?.message);
  }
  return AutomationEngine.get(slug);
}

// ── Google auth: routes + login gate (Worker = live runtime) ─────────────────
export function authStore(c: any) {
  return createAuthStore(c.env);
}
export function publicOrigin(c: any): string {
  return (c.env.AUTH_PUBLIC_ORIGIN as string) || new URL(c.req.url).origin;
}
export function isSecure(c: any): boolean {
  return new URL(c.req.url).protocol === 'https:';
}
export const AUTH_EXEMPT = [
  '/api/auth/',
  '/api/runner/',
  '/api/trigger/',
  '/api/health',
  '/health',
  '/api/status',
  '/webhook',
  '/dashboard',
  // LinkedIn explainer visuals: public-by-design marketing diagrams (UUID ids
  // unguessable). <img> subrequests can't carry auth reliably — see
  // routes/linkedin.ts header. Draft text + actions stay gated.
  '/api/linkedin/image/',
  // Enquiry item photos (locker URLs `enq/<uuid>.<ext>` — 128-bit random ids,
  // unguessable). <img> tags fetch cross-origin through the Pages proxy where
  // the session cookie isn't reliably attached, and the AI intake passes these
  // URLs to vision providers that fetch with no credentials at all — a gated
  // GET blinds both. Uploads stay fully gated; only byte-serving is open.
  '/api/enquiries/files/',
  // Dispatch proofs (invoice / packing photos at `/api/crm/files/<uuid>` —
  // crypto-random ids, unguessable). View/Download links must work without a
  // session (shared with customers/transporters, opened where the login
  // cookie isn't attached). Listing/upload/delete stay gated; only
  // byte-serving is open.
  '/api/crm/files/',
  // Email OAuth callback: Google redirects here (no session yet on first
  // connect). State token in KV is the CSRF guard. All other /api/email/*
  // actions stay behind the session gate (+ root for sends/writes).
  '/api/email/oauth/callback',
  // GH Actions runners authenticate with SHARED_SECRET, not a session cookie.
  // These endpoints already enforce requireSecret() in their handlers.
  '/api/token/',
  // Single AI gateway: POST /api/ai/complete (+ health/providers) enforces
  // authorized() (runner secret OR viewer session) in-handler — the global
  // session gate would otherwise 401 every runner call (no cookie on GH).
  '/api/ai/',
  '/api/estimates/bulk-upsert',
  // Integrations: every external portal posts here with NO session. The path
  // token (only its SHA-256 is in D1) plus an optional per-source HMAC over the
  // raw body are verified inside routes/ingest.ts, which also records every
  // delivery. The console (/api/integrations/*) stays behind the root session.
  '/api/ingest/',
  // Unified inbound door (mig 0183): every provider posts/pushes here with no
  // session; each instance's webhook secret (HMAC over the raw body) is the
  // credential, verified inside routes/webhooks.ts.
  '/api/webhooks/',
  // Android devices authenticate with a per-device bearer token (requireDevice)
  // instead of the Google session cookie.
  '/api/android/',
  // Attendance scanner phones (HR → Attendance pairing code). Same model as the
  // dialer: the device token is the credential; handlers in routes/
  // attendance-device.ts verify it (authenticateAttendanceDevice) themselves.
  '/api/attendance/',
  // Field Logger phones (Sales Dashboard pairing code + region/city posting).
  // Same model: the `fl_` device token is the credential; handlers in routes/
  // field-logger.ts verify it (authenticateFieldDevice) themselves.
  '/api/field-logger/',
  // Release pipeline internal endpoints enforce requireSecret() in-handler.
  '/api/internal/',
];
export function isAuthExempt(path: string): boolean {
  return AUTH_EXEMPT.some((p) => path.startsWith(p));
}

// ── Live broadcast helpers ──────────────────────────────────────────────────
export { broadcastLive, LiveEvent };

/** Fire-and-forget live event; never blocks or fails the calling write path. */
export function notifyLive(c: any, event: Record<string, unknown>) {
  broadcastLive(c, String(event.type ?? 'automation'), event);
}

// ── Scope/secret guards ─────────────────────────────────────────────────────
export function requireSecret(c: any): boolean {
  const auth = c.req.header('Authorization') || '';
  const provided = auth.replace(/^Bearer\s+/i, '');
  const expected = c.env.SHARED_SECRET;
  // Fail closed: without a configured secret, runner/trigger endpoints deny.
  // (Dev/local runs set SHARED_SECRET explicitly when they need these paths.)
  if (!expected) return false;
  return provided === expected;
}

/** Root-only gate (root user or `admin` scope — nobody holds the scope in
 *  prod, so this is root in practice). Management endpoints that used to
 *  accept the retired cross-department role are root-only (founder decision
 *  2026-11-12); no department scope inherits those powers. */
export async function requireAdminScope(c: any): Promise<void> {
  await requireScope(authStore(c), c.req.header('cookie') ?? null, 'admin');
}

export function adminScopeError(c: any, e: unknown) {
  if (e instanceof AuthError) return c.json({ error: e.message }, (e as any).status ?? 403);
  throw e;
}

/**
 * Single-line admin gate. Replaces the per-handler
 * `try { await requireAdminScope(c); } catch (e) { return adminScopeError(c, e); }`
 * copies (~30 sites). Returns null when the gate passes, else the error
 * response — so handlers stay `const denied = await adminGuard(c); if (denied) return denied;`.
 */
export async function adminGuard(c: any): Promise<Response | null> {
  try {
    await requireAdminScope(c);
    return null;
  } catch (e) {
    return adminScopeError(c, e);
  }
}

export function isAuthorized(c: any): boolean {
  const auth = c.req.header('Authorization') || '';
  return auth === `Bearer ${c.env.SHARED_SECRET}`;
}

// ── Team chat (Discord-style channels) ──────────────────────────────────────
export async function chatMe(c: any) {
  return getViewerMe(c);
}
export function chatSend(c: any, r: any) {
  if (r.live) broadcastLive(c, r.live.type, r.live.extra);
}

// ── Enquiry tracker (live sales pipeline) ───────────────────────────────────
export async function enquiryMe(c: any) {
  return getViewerMe(c);
}
export function enquirySend(c: any, r: any) {
  if (r.live) broadcastLive(c, r.live.type, r.live.extra);
  // The tracker dashboard payload is KV-cached (60s) — bust it on every
  // write so dashboards never sit on a stale snapshot for the TTL.
  // Also bust the per-enquiry redacted view (30d) so the 300ms debounced
  // list fetch after a PATCH never races a stale redacted KV.
  try {
    const id = String((r as any)?.body?.id ?? (r as any)?.live?.extra?.id ?? (r as any)?.live?.extra?.enquiryId ?? '');
    const ps = [cacheDel('enquiry-tracker:data')];
    if (id) ps.push(cacheDel(`enquiry:redacted:${id}`));
    const p = Promise.all(ps);
    if (c.executionCtx && typeof c.executionCtx.waitUntil === 'function') c.executionCtx.waitUntil(p);
  } catch { /* best-effort */ }
}

// ── Chat file attachments (Workers KV) ──────────────────────────────────────
export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024; // KV allows 25MB; keep headroom

// ── waengine.pro media enrichment ───────────────────────────────────────────
export const MEDIA_ENRICH_TYPES = new Set(['image', 'video', 'audio', 'document', 'sticker']);
export const MEDIA_MATCH_TOLERANCE_MS = 10 * 60 * 1000;
const convCache = new Map<string, { msgs: any[]; at: number }>();

export async function enrichWaEngineMedia(normalized: any, env: any): Promise<void> {
  const d = normalized?.data;
  const msg = d?.message;
  if (!msg || !MEDIA_ENRICH_TYPES.has(String(d.type)) || msg.media?.url) return;
  if (!d.conversation_id || !env.WA_ENGINE_API_KEY) return;

  let entry = convCache.get(d.conversation_id);
  if (!entry || Date.now() - entry.at > 60_000) {
    const base = String(env.WA_ENGINE_BASE_URL || 'https://waengine.pro/api/v1').replace(/\/$/, '');
    const res = await fetch(`${base}/messages?conversation_id=${encodeURIComponent(d.conversation_id)}&limit=50`, {
      headers: { 'X-API-Key': env.WA_ENGINE_API_KEY },
    });
    if (!res.ok) throw new Error(`waengine /messages ${res.status}`);
    const json: any = await res.json();
    entry = { msgs: Array.isArray(json.data) ? json.data : [], at: Date.now() };
    convCache.set(d.conversation_id, entry);
  }

  const target = new Date(normalized.timestamp || Date.now()).getTime();
  let best: any = null;
  let bestDelta = Infinity;
  for (const m of entry.msgs) {
    if (m.direction !== 'inbound' || m.type !== d.type) continue;
    const delta = Math.abs(new Date(m.createdAt).getTime() - target);
    if (delta < bestDelta) { bestDelta = delta; best = m; }
  }
  if (!best || bestDelta > MEDIA_MATCH_TOLERANCE_MS) return;

  const media = best.media || {};
  msg.media = {
    url: media.url || null,
    mimeType: media.mimeType || null,
    caption: media.caption || null,
    filename: media.filename || null,
  };
}

// ── Baseline snapshot (frozen daily at 1 AM IST) ────────────────────────────
export function kolkataDateStr(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(now).slice(0, 10);
}

// ── WhatsApp chatId validation ──────────────────────────────────────────────
export function validateChatId(chatId: string): string | null {
  const trimmed = chatId.trim();
  if (trimmed.endsWith('@g.us')) return null;
  if (!trimmed.endsWith('@c.us')) return 'chatId must end with @c.us for individual chats';
  if (/\+/.test(trimmed)) return 'chatId must not contain + sign (use e.g. 919876543210@c.us)';
  const match = trimmed.match(/^(\d+)@c\.us$/);
  if (!match) return 'chatId must be digits followed by @c.us (e.g. 919876543210@c.us)';
  const digits = match[1];
  const localNumber = digits.slice(-10);
  const countryCode = digits.slice(0, -10);
  if (!countryCode || !/^\d+$/.test(countryCode)) return 'chatId must include a numeric country code (e.g. 919876543210@c.us)';
  if (!/^\d{10}$/.test(localNumber)) return 'chatId must contain exactly 10 digits after the country code (e.g. 919876543210@c.us)';
  return null;
}

/** Run work AFTER the response is sent (Workers `waitUntil`, best-effort
 *  elsewhere) so latency is never coupled to a derived-data sweep. */
export function background(c: any, work: Promise<unknown>): void {
  try {
    if (c?.executionCtx && typeof c.executionCtx.waitUntil === 'function') c.executionCtx.waitUntil(work);
    else void work.catch(() => {});
  } catch {
    void work.catch(() => {});
  }
}

// ── App factory (middleware + boot + auth gate) ─────────────────────────────
export function createApp(): Hono<{ Bindings: Bindings }> {
  const app = new Hono<{ Bindings: Bindings }>();
  // Staging isolation: a staging Worker only accepts requests forwarded by its
  // Pages Function (which attaches the proxy secret). Direct workers.dev hits
  // get 403, so a cloned production-data database is never exposed directly.
  app.use('*', async (c, next) => {
    const expected = String(c.env.STAGING_PROXY_SECRET || '');
    if (expected && c.req.header('x-fos-proxy-secret') !== expected) {
      return c.json({ error: 'Staging Worker is reachable through its Pages proxy only' }, 403);
    }
    await next();
  });
  // Server-Timing: expose total Worker time (auth + handler + D1/KV waits) so
  // slow-load reports can be split from network/transport time with curl.
  app.use('*', async (c, next) => {
    const t0 = Date.now();
    await next();
    try {
      const prev = c.res.headers.get('Server-Timing');
      c.res.headers.set('Server-Timing', `${prev ? `${prev}, ` : ''}total;dur=${Date.now() - t0}`);
    } catch { /* immutable response */ }
  });
  // AI gateway telemetry: every provider call emits one metric. The ledger
  // write rides waitUntil, so completion latency is never coupled to D1.
  app.use('*', async (c, next) => {
    setGatewayMetricSink((metric) => {
      const p = recordKeyCall(c.env as any, metric);
      try { c.executionCtx.waitUntil(p); } catch { void p.catch(() => {}); }
    });
    await next();
  });
  // Tight CORS: reflect only known frontend origins; never `*` on an
  // authenticated API. Same-origin (Pages proxy) needs no CORS headers.
  // Direct browser → Worker calls (an external integration page) DO trigger a
  // preflight: hono/cors answers OPTIONS with 204 + ACAO headers automatically.
  // Extra origins via ALLOWED_ORIGINS env/secret (comma-separated).
  app.use('*', cors({
    origin: (origin, c: any) => {
      if (!origin) return null as any;
      // c.env is live per-request; fall back to the bootstrapped snapshot
      // (cors runs before bootstrapEnv on the first request of an isolate).
      const extraRaw = String(
        c?.env?.ALLOWED_ORIGINS
        ?? (globalThis as any).__WORKER_ENV__?.ALLOWED_ORIGINS
        ?? '',
      );
      const extra = extraRaw.split(',').map((s) => s.trim()).filter(Boolean);
      const allow = [
        'https://founder-os-frontend.pages.dev',
        ...extra,
      ];
      try {
        const u = new URL(origin);
        if (u.hostname.endsWith('.pages.dev')) return origin;
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') return origin;
      } catch { /* fall through to allowlist */ }
      return (allow as string[]).includes(origin) ? origin : null as any;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // X-Api-Key is required: server-to-server webhooks (WA Engine Pro) send
    // it, and any browser preflight that lists it fails without it here.
    allowHeaders: ['Content-Type', 'Authorization', 'X-Api-Key', 'Cookie', 'X-App-Build'],
    credentials: true,
    maxAge: 86400,
  }));

  // Lightweight auth rate limit: 30 req/min per IP on login/callback/me/logout.
  // In-memory per-isolate; good enough to blunt credential-stuffing/ID scans.
  const authHits = new Map<string, { count: number; resetAt: number }>();
  app.use('/api/auth/*', async (c, next) => {
    const ip = c.req.header('cf-connecting-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const now = Date.now();
    const entry = authHits.get(ip);
    if (!entry || now > entry.resetAt) authHits.set(ip, { count: 1, resetAt: now + 60_000 });
    else {
      entry.count += 1;
      if (entry.count > 30) return c.json({ error: 'Too many requests — retry in a minute' }, 429);
    }
    await next();
  });

  // Edge/browser response caching. Business/customer payloads are never
  // browser-cached (no-store) — proxies must not retain copies. Only the
  // unauthenticated status/health snapshots get a short public cache.
  const PUBLIC_CACHE_PATHS = ['/api/status', '/api/health', '/health'];
  const PRIVATE_CACHE_PREFIXES = [
    '/api/automations',       // registry is the same for every user
    '/api/whatsapp/contacts', // per-user but browser-cached w/ cookies
    '/api/digests',
    '/api/tasks',
    '/api/pending-items',
    '/api/chat/channels',
    '/api/estimates',
    '/api/brain/stats',
  ];
  app.use('*', async (c, next) => {
    await next();
    if (c.req.method !== 'GET') return;
    const path = new URL(c.req.url).pathname;
    const res = c.res;
    if (res && !res.headers.has('Cache-Control')) {
      if (PUBLIC_CACHE_PATHS.some((p) => path.startsWith(p))) {
        res.headers.set('Cache-Control', 'public, s-maxage=60, stale-while-revalidate=120');
      } else if (PRIVATE_CACHE_PREFIXES.some((p) => path.startsWith(p))) {
        // Business/customer data: never stored by proxies/browsers.
        res.headers.set('Cache-Control', 'no-store');
      } else {
        res.headers.set('Cache-Control', 'no-store');
      }
    }
  });

  // Boot middleware: warm/ensure the automation engine for automation routes.
  app.use('*', async (c, next) => {
    c.env = { ...c.env, DB: eventDatabase(c.env.DB) };
    bootstrapEnv(c.env);
    const path = new URL(c.req.url).pathname;
    if (BOOT_PATH_RE.test(path)) {
      if (!currentBoot() && bootAttempts >= BOOT_MAX_ATTEMPTS) resetBootAttemptsIfEmpty();
      if (!currentBoot() && shouldTriggerBoot()) background(c, ensureBoot());
      const booting = currentBoot();
      if (booting && !booting.done) {
        // Trigger routes run a handler and MUST have the registry; dashboards
        // only resolve their own entry (self-healing on demand), so they wait
        // briefly and never block a cached payload behind a cold boot.
        const waitMs = path.startsWith('/api/trigger') ? BOOT_WAIT_TRIGGER_MS : BOOT_WAIT_MS;
        await pollUntil(() => booting.done || boot !== booting, waitMs);
      }
    } else if (!currentBoot() && shouldTriggerBoot()) {
      background(c, ensureBoot()); // opportunistic warm-up, kept alive past the response
    }
    const trace = { id: crypto.randomUUID(), issued: 0, recorded: 0, excluded: 0, helpers: 0 };
    await readScope.run(trace, next);
  });

  // Google auth gate (skip exempt paths + runners using SHARED_SECRET).
  app.use('*', async (c, next) => {
    if (!authEnabled(c.env)) return next();
    const path = new URL(c.req.url).pathname;
    if (isAuthExempt(path)) return next();
    const me = await getViewerMe(c);
    if (!me) {
      if (c.req.header('upgrade')?.toLowerCase() === 'websocket') return c.body(null, 401);
      return c.json({ error: 'Authentication required' }, 401);
    }
    // HR active is supreme: a deactivated employee is cut off from every API
    // and live socket even when Users & Permissions still grants dashboards.
    if (!me.isRoot) {
      const access = await resolveEmployeeAccess(me, (c.env as any)?.DB).catch(() => ({ status: 'unlinked' as const }));
      if (access.status === 'inactive') {
        if (c.req.header('upgrade')?.toLowerCase() === 'websocket') return c.body(null, 403);
        return c.json({ error: 'Your employee account is inactive in HR. Contact HR to reactivate it.', code: 'EMPLOYEE_INACTIVE' }, 403);
      }
    }
    if (isSalesDataPath(path) && !isApproved(me)) return c.json({ error: 'Approval required' }, 403);
    await next();
    const trace = readScope.getStore();
    if (trace && me.isRoot && c.req.header('x-fos-trace') === '1') {
      c.header('X-FOS-Reads', [trace.id, trace.issued, trace.recorded, trace.excluded, trace.helpers].join(','));
    }
    if (c.req.method === 'GET' && c.res.status >= 200 && c.res.status < 300) {
      background(c, recordRead(c.env.DB, c.req.routePath, me));
    }
  });

  // Root "view as" (impersonation) is strictly READ-ONLY — but only WHILE the
  // overlay actually resolves. The cookie swaps the viewer, so a write would
  // mutate the target's data and be attributed to them; enter/exit stay open so
  // you can always leave.
  //
  // The gate keys on the RESOLVED viewer (`actingAs`), never on the cookie's
  // mere presence. A stale `fos_view_as` — left behind after root signed out,
  // expired, or when a different person signed in on that browser — used to
  // make every non-GET 403 for whoever was actually signed in. That is how a
  // non-root sales head ended up unable to save the Sales Controller (dialer
  // settings, regions, holidays, …) for the cookie's remaining lifetime. The
  // auth gate above already resolved and memoised getViewerMe: no extra read.
  app.use('*', async (c, next) => {
    if (!readViewAsCookie(c.req.header('cookie') ?? null)) return next();
    const me = await getViewerMe(c).catch(() => null);

    if (!me?.actingAs) {
      await next();
      // Self-heal the browser: a cookie that impersonates nobody is dropped so
      // it can never block a later save.
      try {
        if (c.res && c.res.status !== 101) {
          const secure = new URL(c.req.url).protocol === 'https:';
          c.res.headers.append('Set-Cookie', clearViewAsCookieHeader(secure));
        }
      } catch { /* immutable/streamed response — the write already passed */ }
      return;
    }

    const path = new URL(c.req.url).pathname;
    if (isReadOnlyViewAsRequest(c.req.method, path)) {
      return c.json(
        { error: 'View-only impersonation — exit “view as” to make changes', code: 'VIEW_AS_READONLY' },
        403,
      );
    }
    await next();
  });

  // ── Auto-live: any successful mutating /api/* write goes live automatically.
  // If the handler already broadcast a typed event (via notifyLive/broadcastLive)
  // the marker suppresses the generic one. This is the "zero-wiring" contract for
  // NEW dashboards/automations: a new endpoint that writes dashboard data gets a
  // `data-changed` broadcast for free — the frontend refetches on it by default.
  // Opt OUT of noisy/non-dashboard writes (auth sessions, tokens, chat typing)
  // via LIVE_NO_AUTO; opt IN to a specific event type via notifyLive().
  const LIVE_NO_AUTO = [
    '/api/workflows', '/api/integrations/ap-flow/messaging/workflows', // typed writes; simulations are read-only
    '/api/auth/',      // session management — not dashboard data
    '/api/token/',     // token store — not dashboard data
    '/api/chat/typing',// high-frequency ephemeral signal
    '/api/chat/files', // attachment store — frontend handles refetch
    '/api/ai/', // gateway completions — high-frequency, not dashboard data
    '/api/enquiries/files', // enquiry attachment store — the owning save broadcasts; a bare upload must not storm the list (would merge a media-stripped row over the just-hydrated photo)
    '/api/whatsapp/events', // SSE stream
    '/api/events',     // WebSocket upgrade
    // Inbound provider pushes: the door stages the raw body and, for realtime
    // instances, broadcasts typed `enquiries`/`integrations` events after the
    // row is processed. A generic data-changed here would refetch every screen
    // for a webhook that changed nothing (portal pings, status callbacks).
    '/api/webhooks/',
    // CSV export counters are not dashboard data; a download must not make
    // every open dashboard refetch the (cached) payload.
    '/api/debtors-tracker/exports',
    '/api/payment-tracker/exports',
    // Runner endpoints are secret-gated GH Actions calls, not user actions.
    // Every runner path that actually changes dashboard data already broadcasts
    // its own typed event (Digests / Tasks / Messages / Email / Brain /
    // Enquiries / Telecalling / estimates), so the generic fallback here only
    // ever fired for writes that change NOTHING a dashboard renders:
    //   POST /api/runner/zoho/fingerprint     → one KV key
    //   POST /api/runner/estimates/bulk-assign → {retired:true} no-op
    //   POST /api/runner/telecalling/effort-sync → {retired:true} no-op
    //   POST /api/runner/enquiry-intake/claim → Setting claim-lock rows
    // Those run on the 5/10/15/30-min cron slots, so without this the whole app
    // refetched every dashboard every few minutes for a no-op. A NEW runner path
    // that changes dashboard data must broadcast typed — that is the contract.
    '/api/runner/',
    // /api/trigger/* dispatches already emit `automation`; the retired EOD
    // stubs emit nothing and change nothing. Keep the prefix out of the
    // dashboard fan-out.
    '/api/trigger/',
  ];
  // Write ordering (2026-12-17): live events and the write's own response go
  // out only after its cache invalidations are visible to every isolate
  // (shared/cache-gens.ts) — registered BEFORE auto-live so its broadcast is
  // held too. Otherwise screens reload into the pre-save copy.
  app.use('*', async (c, next) => {
    const { flushLiveAfterWrite } = require('../live') as typeof import('../live');
    await flushLiveAfterWrite(c, next);
  });
  app.use('*', async (c, next) => {
    await next();
    if (c.res?.status && c.res.status >= 400) return; // only successful writes
    const method = c.req.method;
    if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') return;
    if (hasLiveBroadcasted(c)) return; // handler already emitted a typed event
    const path = new URL(c.req.url).pathname;
    if (!path.startsWith('/api/')) return;
    if (LIVE_NO_AUTO.some((p) => path.startsWith(p))) return;
    // Per-user chat read state (POST /api/chat/channels/:id/read) — not dashboard
    // data for anyone else. Prefix match can't express the :id segment, so skip
    // by suffix here instead of growing LIVE_NO_AUTO.
    if (path.startsWith('/api/chat/channels/') && path.endsWith('/read')) return;
    const { LiveEvent, broadcastLive } = require('../live') as typeof import('../live');
    broadcastLive(c, LiveEvent.DataChanged, { path, method });
  });

  // ── JSON error contract ────────────────────────────────────────────────────
  // One uncaught throw must never answer with Hono's default plain-text 500:
  // the frontend reads `error`/`message` out of the body, so a text/plain 500
  // collapsed into a meaningless "request failed" and the real cause was lost.
  // Log it (short request id) and answer JSON, so the screen, a screenshot and
  // the Worker log all carry the same reference.
  app.onError((err: any, c: any) => {
    const requestId = (() => {
      try { return crypto.randomUUID().slice(0, 8); } catch { return String(Date.now()).slice(-8); }
    })();
    const method = (() => { try { return c.req.method; } catch { return '?'; } })();
    const path = (() => { try { return new URL(c.req.url).pathname; } catch { return '?'; } })();
    console.error(`[api] ${method} ${path} requestId=${requestId}`, err?.stack || err?.message || err);
    const message = String((err && (err.message || err)) || 'Internal server error');
    try {
      return c.json({ error: message, requestId }, 500);
    } catch {
      return new Response(JSON.stringify({ error: message, requestId }), {
        status: 500,
        headers: { 'content-type': 'application/json' },
      });
    }
  });

  return app;
}

// Re-exported for route modules that need these modules directly.
export { AuthRoutes, ChatRoutes, EnquiryRoutes, createChatStore, createEnquiryStore, resolveLinkedSender, DASHBOARD_SLUGS, authEnabled, getMe, isApproved, requireScope, isSystemGeneratedComment, getEstimatesPayload, readSessionCookie };
