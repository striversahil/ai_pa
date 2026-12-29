// app-settings.ts — runtime application settings (the Setting-table toggle
// pattern, same as the telecalling toggles in scoring.ts).
//
// Keys are allow-listed + validated here (400 on junk, never silent). Reads
// are fail-open to compiled defaults so a missing row can never break chat
// or intake. Writes are root-only (worker/routes/settings.ts); values are
// plain enums — key material NEVER lives here (secrets stay secrets).
import { prisma } from './prisma';
// One definition of the provider-header rule (also used by the gateway pool).
import { normalizeProviderHeaders } from './ai-gateway-parts/pure';

export interface AppSettingSpec {
  key: string;
  label: string;
  hint: string;
  /** enum → segmented/dropdown control; text → free model-id input;
   *  textlist → comma-separated provider slugs (empty = compiled default).
   *  json → small JSON blob (≤500 chars); jsonlarge → large JSON blob (≤20k). */
  kind: 'enum' | 'text' | 'textlist' | 'json' | 'jsonlarge';
  options: string[];
  default: string;
}

// Model ids look like `org/model` (colons allowed for variants). Anything else
// is rejected at write AND read (fail-open to default).
const MODEL_ID_RE = /^[a-z0-9][a-z0-9._\-/:]{0,119}$/i;

export function isValidSettingValue(spec: AppSettingSpec, v: string): boolean {
  const s = String(v ?? '').trim();
  if (spec.kind === 'textlist') {
    // Empty clears back to the compiled default routing. Otherwise 1-5
    // provider slugs (letters/digits/dots/dashes/slashes).
    if (!s) return true;
    const parts = s.split(',').map((p) => p.trim()).filter(Boolean);
    return parts.length >= 1 && parts.length <= 5
      && parts.every((p) => /^[a-z0-9][a-z0-9._\-/]{0,40}$/i.test(p));
  }
  if (!s) return false;
  if (spec.kind === 'enum') return spec.options.includes(s);
  if (spec.kind === 'jsonlarge') {
    if (s.length > 20000) return false;
    try { JSON.parse(s); return true; } catch { return false; }
  }
  if (spec.kind === 'json') {
    if (s.length > 500) return false;
    try { JSON.parse(s); return true; } catch { return false; }
  }
  return s.length <= 120 && MODEL_ID_RE.test(s);
}

export const APP_SETTINGS: Record<string, AppSettingSpec> = {
  'device:call_config': {
    key: 'device:call_config',
    label: 'Android call-recording limits',
    hint: 'JSON: {"loggingOnlyFallback":false,"maxBytes":31457280,"maxMinutes":60,"partMinutes":10}',
    kind: 'json',
    options: [],
    default: '',
  },
  'crm:invoice_gate': {
    key: 'crm:invoice_gate',
    label: 'CRM dispatch — invoice gate',
    hint: 'enforce = every dispatch needs a fresh invoice PDF. off = the floor may dispatch without one (accounting check temporarily lifted); the batch is still recorded as dispatched without an invoice.',
    kind: 'enum',
    options: ['enforce', 'off'],
    default: 'enforce',
  },
  'enquiries:integration_intake': {
    key: 'enquiries:integration_intake',
    label: 'Enquiries — integration lead intake',
    hint: 'on = leads pushed by an integration (portal / webhook / form) become sales enquiries. off = HALTED (default): every such submission is staged and marked skipped, nothing is created. Manual and field-staff enquiries are never affected.',
    kind: 'enum',
    options: ['on', 'off'],
    default: 'off',
  },
  'ai:strategy': {
    key: 'ai:strategy',
    label: 'AI gateway strategy',
    hint: 'Global key selection: round-robin cycles keys evenly; least-used-first prefers lowest usage.',
    kind: 'enum',
    options: ['least-used-first', 'round-robin'],
    default: 'least-used-first',
  },
  'ai:providers': {
    key: 'ai:providers',
    label: 'AI providers (BYOK)',
    hint: 'JSON: {"providers":[{"id,baseUrl,models:["org/a","org/b"],model,keys:[{key,label,enabled}]}]}. One provider may list several models (max 12) — the gateway rotates them on the global strategy. OpenAI-compatible endpoints only. Keys stay server-side.',
    kind: 'jsonlarge',
    options: [],
    default: '',
  },
  'ai:health': {
    key: 'ai:health',
    label: 'AI key health thresholds',
    hint: 'JSON: {"threshold":40,"atRisk":60,"minSamples":5,"tpsTarget":40,"ttftGoodMs":800,"ttftBadMs":5000,"autoDisable":true}. A key below threshold (with enough samples) is auto-disabled; set autoDisable=false to observe only.',
    kind: 'json',
    options: [],
    default: '',
  },
  'db:backup:retention': {
    key: 'db:backup:retention',
    label: 'Database backup retention (GFS)',
    hint: 'JSON: {"dailyDays":14,"weeklyWeeks":8,"monthlyMonths":12,"yearlyYears":5}. Daily snapshots are kept dailyDays; one weekly for weeklyWeeks, one monthly for monthlyMonths, one yearly for yearlyYears (months/years are calendar-exact, not 30/365). 0 turns a tier off (no new copies; existing ones drain within a day). Enforced by R2 lifecycle — lowering a value permanently expires older snapshots on the next nightly run.',
    kind: 'json',
    options: [],
    default: '{"dailyDays":14,"weeklyWeeks":8,"monthlyMonths":12,"yearlyYears":5}',
  },
};

// ── Database backup retention (GFS ladder) ──────────────────────────────────
// One definition shared by the Settings UI validator, the runner-config
// endpoint, and the db-backup runner (scripts/db-backup-runner.js mirrors the
// bounds so a bad Setting can never widen them). A tier value of 0 = off: the
// runner writes no new copies into that prefix and its lifecycle rule expires
// the remaining ones within a day.
export interface BackupRetention {
  dailyDays: number;
  weeklyWeeks: number;
  monthlyMonths: number;
  yearlyYears: number;
}

export const DEFAULT_BACKUP_RETENTION: BackupRetention = { dailyDays: 14, weeklyWeeks: 8, monthlyMonths: 12, yearlyYears: 5 };

const BACKUP_RETENTION_LIMITS: Record<keyof BackupRetention, readonly [number, number]> = {
  dailyDays: [1, 365],
  weeklyWeeks: [0, 520],
  monthlyMonths: [0, 120],
  yearlyYears: [0, 100],
};

/** Validate a retention JSON string; missing keys fall back to the default and
 *  every present key must be an integer inside its tier bound. */
export function validateBackupRetention(raw: string): BackupRetention {
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { throw new Error('db:backup:retention must be valid JSON'); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('db:backup:retention must be a JSON object');
  }
  const out = { ...DEFAULT_BACKUP_RETENTION };
  for (const key of Object.keys(BACKUP_RETENTION_LIMITS) as (keyof BackupRetention)[]) {
    if (parsed[key] === undefined) continue;
    const n = Number(parsed[key]);
    const [min, max] = BACKUP_RETENTION_LIMITS[key];
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new Error(`db:backup:retention.${key} must be an integer ${min}–${max}`);
    }
    out[key] = n;
  }
  return out;
}

export function parseBackupRetention(raw: string): BackupRetention | null {
  try {
    return String(raw ?? '').trim() ? validateBackupRetention(raw) : { ...DEFAULT_BACKUP_RETENTION };
  } catch { return null; }
}

export async function getAppSetting(key: string): Promise<string> {
  const spec = APP_SETTINGS[key];
  const fallback = spec?.default ?? '';
  try {
    const row = await prisma.setting.findUnique({ where: { key } });
    const v = String((row as any)?.value ?? '').trim();
    if (!v) return fallback;
    if (spec && !isValidSettingValue(spec, v)) return fallback;
    return v;
  } catch {
    return fallback;
  }
}

export async function getAppSettings(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  const keys = Object.keys(APP_SETTINGS);
  try {
    const rows = await prisma.setting.findMany({ where: { key: { in: keys } }, select: { key: true, value: true } });
    const values = new Map(rows.map(row => [row.key, String(row.value ?? '').trim()] as const));
    for (const key of keys) {
      const v = values.get(key);
      out[key] = v && isValidSettingValue(APP_SETTINGS[key], v) ? v : APP_SETTINGS[key].default;
    }
  } catch {
    // Retain independent defaults on stores without bulk reads.
    for (const key of keys) out[key] = await getAppSetting(key);
  }
  return out;
}

export async function setAppSetting(key: string, value: string): Promise<void> {
  const spec = APP_SETTINGS[key];
  if (!spec) throw new Error(`unknown setting: ${key}`);
  const v = String(value ?? '').trim();
  if (!isValidSettingValue(spec, v)) {
    throw new Error(spec.kind === 'enum'
      ? `invalid value for ${key}: must be one of ${spec.options.join(', ')}`
      : `invalid value for ${key}: must be a model id like org/model (≤120 chars)`);
  }
  if (key === 'ai:providers' && v) validateAiProvidersJson(v);
  if (key === 'db:backup:retention' && v) validateBackupRetention(v);
  await prisma.setting.upsert({
    where: { key },
    update: { value: v },
    create: { key, value: v },
  });
}

// ── AI providers (BYOK) — Setting JSON shape ──────────────────────────────
// mirror: scripts/ai-gateway.js (validateAiProvidersJson port)
export interface AiProviderKeyHealthCfg {
  score: number;
  samples: number;
  reliability?: number;
  speed?: number;
  throughput?: number;
  atRisk?: boolean;
  lastErrorKind?: string;
  evaluatedAt?: string;
}
export interface AiProviderKeyCfg {
  key: string;
  label?: string;
  /** Operator or health auto-disable. Absent/true = selectable. */
  enabled?: boolean;
  disabledBy?: 'user' | 'health';
  disabledAt?: string;
  disabledReason?: string;
  /** Last computed score (written by the native cron sweep). */
  health?: AiProviderKeyHealthCfg;
  /** Manual re-enable marker: samples older than this never auto-disable
   *  the key again (no stale score can immediately kill it). */
  healthResetAt?: string;
}
export interface AiProviderCfg {
  id: string;
  baseUrl: string;
  /** Primary model (first of `models`) — kept for back-compat readers. */
  model: string;
  /** Ordered model list for ONE provider (primary first, max 12). The
   * gateway rotates this list per `ai:strategy`; absent = [model]. */
  models?: string[];
  keys: AiProviderKeyCfg[];
  /** Provider-level switch; absent/true = in the pool. */
  enabled?: boolean;
  /** Default HTTP headers for every request to this provider (the OpenAI-compatible
   * SDK's `default_headers`) — for gateways needing X-Title / HTTP-Referer /
   * api-key style extras. Auth + transport headers are refused. */
  headers?: Record<string, string>;
}
export interface AiProvidersCfg {
  strategy?: string;
  providers: AiProviderCfg[];
}

const AI_PROVIDER_ID_RE = /^[a-z0-9][a-z0-9._\-]{0,40}$/i;
/** One provider may list this many models; rotation walks all of them. */
export const AI_MODELS_MAX = 12;
export const AI_MODEL_MAX_LEN = 120;

/** Normalize a model list (string or array): trim, drop blanks/dupes, cap 12. */
export function normalizeProviderModels(input: unknown): string[] {
  const raw = Array.isArray(input) ? input : (input == null ? [] : [input]);
  const out: string[] = [];
  for (const m of raw) {
    const v = String(m ?? '').trim().slice(0, AI_MODEL_MAX_LEN);
    if (!v || out.includes(v)) continue;
    out.push(v);
    if (out.length >= AI_MODELS_MAX) break;
  }
  return out;
}

export function validateAiProvidersJson(raw: string): AiProvidersCfg {
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { throw new Error('ai:providers must be valid JSON'); }
  const list = Array.isArray(parsed) ? parsed : parsed?.providers;
  if (!Array.isArray(list)) throw new Error('ai:providers must be {"providers":[...]}');
  if (list.length > 20) throw new Error('ai:providers: max 20 providers');
  const out: AiProviderCfg[] = [];
  const seen = new Set<string>();
  for (const p of list) {
    const id = String(p?.id ?? '').trim();
    const baseUrl = String(p?.baseUrl ?? p?.baseURL ?? '').trim().replace(/\/+$/, '');
    // `models` is the canonical list (legacy `model` = primary). The list is
    // always written back so a key health round-trip can never drop it.
    const rawModels: unknown[] = Array.isArray(p?.models) ? p.models : [p?.model];
    const models = normalizeProviderModels(rawModels);
    const declared = rawModels.map((m) => String(m ?? '').trim()).filter(Boolean);
    if (declared.length > AI_MODELS_MAX) throw new Error(`ai:providers: "${id}" max ${AI_MODELS_MAX} models`);
    if (declared.some((m) => m.length > AI_MODEL_MAX_LEN)) throw new Error(`ai:providers: bad model for "${id}"`);
    const model = models[0] ?? '';
    if (!id || !AI_PROVIDER_ID_RE.test(id)) throw new Error(`ai:providers: bad provider id "${id}"`);
    if (seen.has(id.toLowerCase())) throw new Error(`ai:providers: duplicate provider "${id}"`);
    seen.add(id.toLowerCase());
    if (!/^https?:\/\/.{3,}/i.test(baseUrl)) throw new Error(`ai:providers: bad baseUrl for "${id}"`);
    if (baseUrl.length > 200) throw new Error(`ai:providers: baseUrl too long for "${id}"`);
    if (!model) throw new Error(`ai:providers: bad model for "${id}"`);
    const keys = Array.isArray(p?.keys) ? p.keys : [];
    // 0 keys allowed (provider created first, keys appended after) — the
    // chain only serves providers that actually have healthy keys.
    if (keys.length > 10) throw new Error(`ai:providers: "${id}" max 10 keys`);
    const kout: AiProviderKeyCfg[] = [];
    const kseen = new Set<string>();
    for (const k of keys) {
      const kv = String((k as any)?.key ?? k ?? '').trim();
      if (kv.length < 8 || kv.length > 500) throw new Error(`ai:providers: bad key for "${id}"`);
      if (kseen.has(kv)) continue;
      kseen.add(kv);
      const entry: AiProviderKeyCfg = {
        key: kv,
        label: String((k as any)?.label ?? '').trim().slice(0, 40) || undefined,
      };
      // Control + telemetry fields survive a Settings round-trip (the UI only
      // ever sends key material + labels; this validator runs on BOTH the
      // generic settings write and the health sweep's server-side write).
      if ((k as any)?.enabled === false) {
        entry.enabled = false;
        const by = String((k as any)?.disabledBy ?? '').trim();
        if (by === 'user' || by === 'health') entry.disabledBy = by;
        const at = String((k as any)?.disabledAt ?? '').trim();
        if (at) entry.disabledAt = at.slice(0, 40);
        const reason = String((k as any)?.disabledReason ?? '').trim();
        if (reason) entry.disabledReason = reason.slice(0, 200);
      }
      const h = (k as any)?.health;
      if (h && typeof h === 'object') {
        const score = Number(h.score);
        if (Number.isFinite(score)) {
          const hout: AiProviderKeyHealthCfg = {
            score: Math.max(0, Math.min(100, Math.round(score))),
            samples: Math.max(0, Math.min(10000, Math.round(Number(h.samples) || 0))),
          };
          for (const f of ['reliability', 'speed', 'throughput'] as const) {
            const n = Number((h as any)[f]);
            if (Number.isFinite(n)) hout[f] = Math.max(0, Math.min(100, Math.round(n)));
          }
          if (typeof h.atRisk === 'boolean') hout.atRisk = h.atRisk;
          const kind = String(h.lastErrorKind ?? '').trim();
          if (kind) hout.lastErrorKind = kind.slice(0, 24);
          const at = String(h.evaluatedAt ?? '').trim();
          if (at) hout.evaluatedAt = at.slice(0, 40);
          entry.health = hout;
        }
      }
      const reset = String((k as any)?.healthResetAt ?? '').trim();
      if (reset) entry.healthResetAt = reset.slice(0, 40);
      kout.push(entry);
    }
    // Default headers survive every round-trip (UI save, health sweep write).
    // Both the Setting spelling and the SDK spelling are accepted on input.
    const headers = normalizeProviderHeaders(p?.headers ?? p?.defaultHeaders ?? p?.default_headers);
    const pout: AiProviderCfg = { id, baseUrl, model, models, keys: kout };
    if ((p as any)?.enabled === false) pout.enabled = false;
    if (headers) pout.headers = headers;
    out.push(pout);
  }
  const strategy = String((parsed as any)?.strategy ?? '').trim();
  if (strategy && !['round-robin', 'least-used-first'].includes(strategy)) {
    throw new Error('ai:providers.strategy must be round-robin or least-used-first');
  }
  return { strategy: strategy || undefined, providers: out };
}

export function parseAiProvidersJson(raw: string): AiProvidersCfg | null {
  try {
    if (!String(raw ?? '').trim()) return null;
    return validateAiProvidersJson(raw);
  } catch { return null; }
}
