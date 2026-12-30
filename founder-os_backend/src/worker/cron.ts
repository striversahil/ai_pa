// ─────────────────────────────────────────────────────────────────────────────
// worker/cron.ts — native cron router.
//
// Router pattern: ONE `* * * * *` Cron Trigger (wrangler.toml [triggers]); the
// scheduled handler runs every minute and routes by UTC minute alignment:
//   every-5min  → minute % 5 == 0
//   every-30min → minute % 30 == 0
//   daily       → 02:30 / 13:30 / 19:30 / 21:30 UTC (one slot per job
//                  family; the `slot` input tells the workflow which jobs run)
//   db-backup   → 22:00 UTC (03:30 IST) — D1 export to R2, after retention
//
// Replaces the cPanel/web-server cron that used to fire workflow_dispatch.
// Free-plan safe (1 Cron Trigger). Heavy AI still runs on the GH Actions runner.
//
// No external books provider is polled any more (Zoho retired 2026-12-16):
// every workflow below is D1/WhatsApp mail work and runs all hours.
// Manual dispatch from the Actions tab defaults both inputs to true.
// ─────────────────────────────────────────────────────────────────────────────
import { eventDatabase } from '../shared/event-database';
import { bootstrapEnv, type Bindings } from './context';

const GITHUB_REPO = 'striversahil/ai_pa';
const GITHUB_REF = 'main';
// Legacy intake workflow id (kept for the dispatch helper signature;
// intake itself runs inline on enquiry writes — no kicks, no sweeper).
export const INTAKE_WORKFLOW = 'ops-enquiry-intake.yml';
const GITHUB_WORKFLOWS: Record<string, string> = {
  'every-5min': 'cron-every-5min.yml',
  'every-30min': 'cron-every-30min.yml',
  daily: 'cron-daily-ist.yml',
  'db-backup': 'db-backup.yml',
};

/** Fire one GitHub Actions workflow_dispatch (best-effort; never throws). */
export async function dispatchGitHubWorkflow(workflowFile: string, token: string, inputs?: Record<string, string>): Promise<void> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${workflowFile}/dispatches`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json',
          'User-Agent': 'founder-os-worker',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: GITHUB_REF, ...(inputs ? { inputs } : {}) }),
      },
    );
    const body = await res.text().catch(() => '');
    const rateLimit = res.headers.get('x-ratelimit-remaining');
    console.log(`[dispatch] ${workflowFile} -> HTTP ${res.status} ratelimit=${rateLimit} ${body.slice(0, 200)}`);
  } catch (e: any) {
    console.error(`[dispatch] ${workflowFile} failed:`, e?.message);
  }
}

// Slot map (UTC → IST job family):
//   02:30 (08:00 IST) → telecalling-distribution + morning-brief
//   13:30 (19:00 IST) → eod-summary
//   19:30 (01:00 IST) → baseline-freeze
//   21:30 (03:00 IST) → data-retention + data-health (Slack) + linkedin-daily (5 founder drafts)
//   22:00 (03:30 IST) → db-backup (D1 export → R2; D1-only so quiet hours
//     never gate it, same as the other native/D1 jobs)
// The workflow gates each job on `inputs.slot` (default 'all' = manual runs
// execute everything). Never gate on `github.event.schedule` — it is only set
// for native `schedule:` events, which these workflows don't have, so such a
// guard silently matches nothing on workflow_dispatch.
// The 15:30 (21:00 IST) telecalling-eod-deduction slot is retired — region
// model (founder, 2026-10-22): no individual holds → no EOD machinery.

export const DAILY_SLOTS = [2 * 60 + 30, 13 * 60 + 30, 19 * 60 + 30, 21 * 60 + 30];

/** D1 backup slot: 22:00 UTC (03:30 IST), after the 21:30 retention run. */
export const DB_BACKUP_HHMM = 22 * 60;

/** Which workflows to fire at the current UTC minute. */
function dueWorkflows(now: Date): string[] {
  const min = now.getUTCMinutes();
  const hhmm = now.getUTCHours() * 60 + min;
  const due: string[] = [];
  if (min % 5 === 0) due.push('every-5min');
  if (min % 30 === 0) due.push('every-30min');
  if (DAILY_SLOTS.includes(hhmm)) due.push('daily');
  if (hhmm === DB_BACKUP_HHMM) due.push('db-backup');
  return due;
}

/** "02:30" style slot label for a UTC-minutes time (matches workflow `slot` input). */
export function slotLabel(hhmm: number): string {
  return `${String(Math.floor(hhmm / 60)).padStart(2, '0')}:${String(hhmm % 60).padStart(2, '0')}`;
}

// ── LinkedIn live regenerate (dashboard button) ────────────────────────────
// Dispatches ONLY the linkedin-daily job (slot gate) with an optional single
// topic refill. Busy check reads the workflow's recent runs so double-taps
// don't stack expensive batches.
const LINKEDIN_WORKFLOW = 'cron-daily-ist.yml';

export async function linkedinRegenBusy(token: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/workflows/${LINKEDIN_WORKFLOW}/runs?per_page=5`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'founder-os-worker',
          'X-GitHub-Api-Version': '2022-11-28',
        },
        signal: AbortSignal.timeout(15000),
      },
    );
    if (!res.ok) return false; // fail-open: a status-read error never blocks regen
    const data = await res.json().catch(() => null);
    const runs = (data?.workflow_runs ?? []) as Array<{ status?: string }>;
    return runs.some((r) => r.status === 'queued' || r.status === 'in_progress');
  } catch {
    return false;
  }
}

export async function dispatchLinkedinRegen(token: string, topic = ''): Promise<void> {
  const inputs: Record<string, string> = { slot: '21:30' };
  if (topic) inputs.topic = topic;
  await dispatchGitHubWorkflow(LINKEDIN_WORKFLOW, token, inputs);
}

// ── Intake retry sweeper ─────────────────────────────────────────────────────
// A row needs intake when ≥1 item has neither `category` nor `kypComplete`
// (phase-2 never merged) and no `enquiry:intake:done:<id>` marker covers its
// current updatedAt. Successful and terminal-failed runs always write that
// marker; traceless early exits (no-AI-key skip, pre-router throw) leave
// none — those rows are exactly this sweeper's beat. Claims use the same
// Setting keys as the GH runner queue (runner.ts) so the two can never
// double-process an id.
const SWEEP_MAX_INTAKES = 3;
const SWEEP_LOOKBACK_HOURS = 24;
const SWEEP_SETTLE_MINUTES = 6;
const SWEEP_CLAIM_TTL_MS = 10 * 60 * 1000;

async function sweepStuckIntake(env: Bindings): Promise<void> {
  try {
    const db: any = (env as any)?.DB;
    if (!db || typeof db.prepare !== 'function') return;
    const since = new Date(Date.now() - SWEEP_LOOKBACK_HOURS * 3600_000).toISOString();
    const settled = new Date(Date.now() - SWEEP_SETTLE_MINUTES * 60_000).toISOString();
    let ids: Array<{ id: string; updatedAt: string }>;
    try {
      const res: any = await db.prepare(
        `SELECT id, updatedAt FROM Enquiry WHERE updatedAt >= ? AND updatedAt < ? AND unqualifiedAt = '' ORDER BY updatedAt DESC LIMIT 40`,
      ).bind(since, settled).all();
      ids = ((res as any)?.results ?? []).map((r: any) => ({ id: String(r?.id ?? ''), updatedAt: String(r?.updatedAt ?? '') })).filter((r: any) => r.id);
    } catch (e: any) {
      console.error(`[cron] intake-sweep scan failed: ${String(e?.message ?? e).slice(0, 120)}`);
      return;
    }
    if (ids.length === 0) return;
    // Marker read (done + claim per id; chunked under D1's variable cap).
    const markers = new Map<string, string>();
    try {
      for (let i = 0; i < ids.length; i += 40) {
        const chunk = ids.slice(i, i + 40);
        const keys: string[] = [];
        for (const r of chunk) keys.push('enquiry:intake:done:' + r.id, 'enquiry:intake:claim:' + r.id);
        const placeholders = keys.map(() => '?').join(',');
        const res: any = await db.prepare(`SELECT key, value FROM Setting WHERE key IN (${placeholders})`).bind(...keys).all();
        for (const row of ((res as any)?.results ?? [])) markers.set(String((row as any)?.key ?? ''), String((row as any)?.value ?? ''));
      }
    } catch { /* marker read failure → treat all as unmarked would over-process; abort tick instead */ return; }
    const nowMs = Date.now();
    const todo: typeof ids = [];
    for (const r of ids) {
      const done = markers.get('enquiry:intake:done:' + r.id) ?? '';
      if (done && done >= r.updatedAt) continue;
      const claim = markers.get('enquiry:intake:claim:' + r.id) ?? '';
      if (claim && nowMs - Date.parse(claim) < SWEEP_CLAIM_TTL_MS) continue;
      todo.push(r);
    }
    if (todo.length === 0) return;
    const { createEnquiryStore } = await import('../modules/enquiries/store');
    const { runVisionIntake } = await import('../modules/enquiries/vision-intake');
    const store = createEnquiryStore(env as any);
    let ran = 0;
    let checked = 0;
    for (const r of todo) {
      if (ran >= SWEEP_MAX_INTAKES || checked >= 10) break;
      let full: any = null;
      try { full = await store.getEnquiry(r.id); } catch { continue; }
      checked++;
      const items = Array.isArray(full?.items) ? full.items : [];
      // Fresh full-row check: skip rows whose items all classified since the
      // scan. 'Uncategorized' counts as unclassified (every writer stamps
      // the string explicitly) so stuck rows retry against the live
      // catalogue on the next intake instead of freezing forever.
      if (items.length > 0 && !items.some((it: any) => ((it as any)?.category === undefined || (it as any)?.category === 'Uncategorized') && (it as any)?.kypComplete === undefined)) continue;
      // Claim before running (fresh stamp = owned this tick).
      const nowIso = new Date().toISOString();
      try {
        await db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind('enquiry:intake:claim:' + r.id, nowIso, nowIso).run();
      } catch { continue; }
      ran++;
      try {
        await runVisionIntake(env as any, store, r.id);
        console.log(`[cron] intake-sweep ${r.id}: attempted`);
      } catch (e: any) {
        console.error(`[cron] intake-sweep ${r.id} failed: ${String(e?.message ?? e).slice(0, 160)}`);
      }
      // Post-attempt markers: success/terminal paths already wrote done +
      // expired claim; a traceless exit (rate-limit) leaves our fresh claim,
      // which backs this row off until the TTL lapses — then it's retried.
      try {
        const chk: any = await db.prepare(`SELECT value FROM Setting WHERE key = ?`).bind('enquiry:intake:done:' + r.id).first();
        const doneAt = String((chk as any)?.value ?? '');
        const cur: any = await store.getEnquiry(r.id).catch(() => null);
        const curUpdated = String((cur as any)?.updatedAt ?? (full as any)?.updatedAt ?? '');
        if (doneAt && curUpdated && doneAt >= curUpdated) {
          const exp = new Date(Date.now() - SWEEP_CLAIM_TTL_MS - 1000).toISOString();
          await db.prepare(`INSERT INTO Setting(key, value, updatedAt) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updatedAt = excluded.updatedAt`).bind('enquiry:intake:claim:' + r.id, exp, nowIso).run();
        }
        const { invalidateManagementQueues } = await import('../modules/enquiries/queues-cache');
        await invalidateManagementQueues().catch(() => null);
      } catch { /* marker hygiene never fails the tick */ }
    }
    if (ran > 0) console.log(`[cron] intake-sweep tick: ${ran} row(s) attempted`);
  } catch (e: any) {
    console.error('[cron] intake-sweep tick failed:', String(e?.message ?? e).slice(0, 160));
  }
}

async function runScheduled(event: { cron?: string; scheduledTime?: number }, env: Bindings, ctx: { waitUntil(p: Promise<unknown>): void }): Promise<void> {
  env = { ...env, DB: eventDatabase(env.DB) };
  bootstrapEnv(env);
  // Gate cadence on the *scheduled* slot time, not execution time — Cloudflare
  // delivers cron events up to ~1-2 min late, and minute-aligned gates would
  // drift/skip (e.g. the 07:45 slot delivered at 07:46 would miss a 15-min job).
  const now = new Date(event.scheduledTime ?? Date.now());
  const min = now.getUTCMinutes();

  // Operations ledger drain — the durable fallback for the inline dispatcher
  // (§5). Native, D1-only, all hours. Seeds its cursor at the current core_log
  // head on the first run (no history replay), then advances by monotonic rowid.
  // It never scans for work: it only catches events the inline path missed.
  ctx.waitUntil(
    (async () => {
      try {
        const { drainOps } = await import('../modules/ops/dispatch');
        const r = await drainOps(env, { limit: 200 });
        if (r.seeded) console.log('[cron] ops-drain seeded at current core_log head');
        else if (r.scanned > 0) console.log(`[cron] ops-drain scanned=${r.scanned} delivered=${r.delivered} errors=${r.errors}`);
      } catch (e: any) {
        console.error('[cron] ops-drain failed:', e?.message);
      }
    })(),
  );

  // Overdue work sweep — the time-only producer (§4, P4-4). Runs every 30 min;
  // the ledger's deterministic eventId makes it once per task per IST day, so
  // re-running is free. Each due task gets a `task.overdue` core_log row, which
  // the drain arm above (or the next tick) runs through the rule engine; the
  // default assignee digest rides on the same emission.
  if (min % 30 === 0) {
    ctx.waitUntil(
      (async () => {
        try {
          const { prisma } = await import('../shared/prisma-d1');
          const { sweepOverdue } = await import('../modules/ops/overdue');
          const r = await sweepOverdue(prisma as any, [], 200);
          if (r.emitted > 0) console.log(`[cron] overdue due=${r.due} emitted=${r.emitted}`);
        } catch (e: any) {
          console.error('[cron] overdue sweep failed:', String(e?.message ?? e).slice(0, 160));
        }
      })(),
    );
  }

  // AI key health sweep — every 5 min, ALL hours (a key that died at 02:00
  // is still dead at 09:00; telemetry must not sleep). Native D1: scores the
  // last 24 h of calls, auto-disables under-threshold keys, prunes >30 d.
  if (min % 5 === 0) {
    ctx.waitUntil(
      (async () => {
        try {
          const { runAiKeyHealthSweep } = await import('./ai-gateway-health');
          const r = await runAiKeyHealthSweep(env);
          if (r.disabled > 0) console.log(`[cron] ai-health disabled ${r.disabled} key(s)`);
        } catch (e: any) {
          console.error('[cron] ai-health sweep failed:', String(e?.message ?? e).slice(0, 160));
        }
      })(),
    );
  }

  // Gmail polling — the ONE 0183 ingester poller, every 5 minutes, all hours.
  // Gmail has no push API; every other 0183 inbound provider is webhook-only.
  // The manifest owns the interval + cursor field, and staging is idempotent on
  // the message id.
  if (min % 5 === 0) {
    ctx.waitUntil(
      (async () => {
        try {
          const { pollGmail } = await import('../modules/ingestion/gmail-poll');
          const r = await pollGmail((env as any).DB, env as unknown as Record<string, unknown>);
          if (r.staged > 0 || r.errors.length > 0) {
            console.log(`[cron] gmail poll: instances=${r.instances} staged=${r.staged} dup=${r.duplicates} errors=${r.errors.length}`);
          }
        } catch (e: any) {
          console.error('[cron] gmail poll failed:', e?.message);
        }
      })(),
    );
  }

  // Debtors Tracker daily reminder dry-run at 10:00 IST (04:30 UTC). Native,
  // D1-only, all hours. Logs one preview row
  // per eligible customer; live sending stays disabled until WABA template +
  // opt-in are provisioned (see automations/debtors-tracker/reminders.ts).
  if (now.getUTCHours() === 4 && min === 30) {
    ctx.waitUntil(
      (async () => {
        try {
          const { runReminderDryRun } = await import('../automations/debtors-tracker/reminders');
          const r = await runReminderDryRun({ trigger: 'cron' });
          console.log(`[cron] payment-reminders ${r.runDay}: mode=${r.mode} logged=${r.logged} eligible=${r.eligible} noPhone=${r.skippedNoPhone}`);
        } catch (e: any) {
          console.error('[cron] payment-reminders failed:', e?.message);
        }
      })(),
    );
  }

  // Device-call recording retention: mark metadata expired 90 days after
  // upload (R2 lifecycle purges the bytes on the same horizon). 21:35 UTC.
  if (now.getUTCHours() === 21 && min === 35) {
    ctx.waitUntil(
      (async () => {
        try {
          const { expireRecordings } = await import('../modules/device-calls/store');
          const expired = await expireRecordings(env.DB as any);
          if (expired > 0) console.log(`[cron] device-call retention: ${expired} recording(s) expired`);
        } catch (e: any) {
          console.error('[cron] device-call retention failed:', e?.message);
        }
      })(),
    );
  }

  // Email outbox tick every minute (native, token-independent — runs before
  // the dispatcher early-return below): sends due one-shot + daily-repeat
  // mails via the Gmail API. CAS-claimed, max 10/tick, 5 attempts then dead.
  // Sales/ops mail, all hours.
  ctx.waitUntil(
    (async () => {
      try {
        const { processDueEmails } = await import('../automations/email/service');
        const KV = (env as any).CACHE_KV as any;
        const tokens = {
          get: async (k: string) => (KV ? (await KV.get(k).catch(() => null)) as string | null : null),
          put: async (k: string, v: string) => { await KV?.put(k, v); },
          delete: async (k: string) => { await KV?.delete(k); },
        };
        await processDueEmails({
          DB: (env as any).DB, tokens,
          googleClientId: (env as any).GOOGLE_CLIENT_ID,
          googleClientSecret: (env as any).GOOGLE_CLIENT_SECRET,
          publicOrigin: String((env as any).PUBLIC_ORIGIN ?? 'https://founder-os-worker.connect-bui2.workers.dev'),
        });
      } catch (e: any) {
        console.error('[cron] email-outbox tick failed:', e?.message);
      }
    })(),
  );

  // Intake retry sweeper, every 15 min (native, LLM-only). Heals rows whose
  // write-path intake exited
  // tracelessly (Oct 2026 stuck-chip outage: a pool-wide rate-limit storm hit
  // "no AI key — skipping" at creation, leaving no done marker, no KV intake
  // record — and no sweeper existed to retry, so the classifying chip spun
  // forever). Bounded: last-24h rows only, ≤3 intakes/tick, claim-guarded so
  // concurrent ticks and the (legacy) GH runner never double-process.
  // Cost ceiling per tick with work: one id scan + ≤10 full-row reads +
  // ≤3 intake runs (deterministic catalogue tiers absorb most matches before
  // any LLM call). Never throws — a failed tick just retries next time.
  if (min % 15 === 0) {
    ctx.waitUntil(sweepStuckIntake(env));
    ctx.waitUntil(import('../modules/enquiries/purchase-specs')
      .then(async ({ sweepPurchaseSpecs }) => {
        const changed = await sweepPurchaseSpecs(env as any, event.scheduledTime ?? 0);
        if (!changed.length) return;
        const { broadcastLive, LiveEvent } = await import('../live');
        for (const id of changed) broadcastLive({ env, executionCtx: ctx }, LiveEvent.Enquiries, { action: 'updated', id });
      })
      .catch(e => console.error('[cron] purchase specs', e?.message)));
    // Client link (mig 0217): open (sent/draft) estimates without a Customer
    // Master link are matched natively. One indexed SELECT when nothing is
    // pending. D1-only.
    ctx.waitUntil((async () => {
      try {
        const { mapOpenEstimates } = await import('../modules/client-link/estimates');
        const r = await mapOpenEstimates(env.DB);
        if (r.scanned) console.log(`[cron] client-link estimates scanned=${r.scanned} linked=${r.linked} unmatched=${r.unmatched}`);
      } catch (e: any) {
        console.error('[cron] client-link estimates failed', e?.message ?? e);
      }
      // Local quotations → Estimate rows (the leaderboard's source until it is
      // repointed at core_quote): backfill + safety net for the write hooks.
      try {
        const { healQuoteEstimates } = await import('../modules/core-quote/estimate-mirror');
        const q = await healQuoteEstimates(env.DB);
        if (q.mirrored) console.log(`[cron] quote→estimate mirror scanned=${q.scanned} mirrored=${q.mirrored}`);
      } catch (e: any) {
        console.error('[cron] quote→estimate mirror failed', e?.message ?? e);
      }
      // Concluded estimates (accepted/declined since 2026-12-08) fold into the
      // account's Business History once (mig 0219 marker) + a core_log row.
      try {
        const { appendClosedEstimates } = await import('../modules/client-link/history');
        const h = await appendClosedEstimates(env.DB);
        if (h.scanned) console.log(`[cron] business-history appended=${h.appended} noAccount=${h.noAccount}`);
      } catch (e: any) {
        console.error('[cron] business-history append failed', e?.message ?? e);
      }
    })());
  }

  // Legacy inline enquiry photos → EnquiryFile (2026-12-17), a few rows per
  // tick until a pass moves nothing; then one Setting read per tick.
  ctx.waitUntil((async () => {
    try {
      const { externalizeTick } = await import('../modules/enquiries/media-externalize');
      const r = await externalizeTick(env.DB);
      if (r?.scanned) console.log(`[cron] enquiry media move ${JSON.stringify(r)}`);
    } catch (e: any) { console.error('[cron] enquiry media move failed', e?.message ?? e); }
  })());

  // Accounts task threads (migration 0166) — native, deterministic, D1-only.
  // Fires once at 02:30 UTC (08:00 IST) so every working day has its instances
  // BEFORE the team starts, whether or not anyone opened the dashboard. The
  // 14-day lookback repairs days that were never viewed (previously those days
  // produced no rows at all and vanished from the backlog). Quiet hours don't
  // apply: no external call, just two bounded D1 passes.
  const hhmm = now.getUTCHours() * 60 + min;
  if (hhmm === 2 * 60 + 30) {
    ctx.waitUntil(
      (async () => {
        try {
          const { runThreadMaintenance } = await import('../automations/accounts/thread-io');
          const { istDateStr } = await import('../automations/accounts/service-parts/pure');
          const r = await runThreadMaintenance(istDateStr(now));
          console.log(`[cron] accounts threads ${r.to}: created=${r.created} missed=${r.missed} templates=${r.templates}`);
        } catch (e: any) {
          console.error('[cron] accounts threads failed:', e?.message);
        }
      })(),
    );
  }

  // Quotes follow-up analyzer: analyze new/retried sent-quote notes (up to 2
  // per minute, sequential) and backfill historical sent quotes. The note/send
  // write path also kicks an immediate attempt via waitUntil.
  ctx.waitUntil((async () => {
    try {
      const { drainQuoteAnalysis } = await import('../modules/core-quote/analysis');
      const r = await drainQuoteAnalysis(env, { limit: 2 });
      if (r.analyzed || r.failed) {
        console.log(`[cron] quote-analysis candidates=${r.candidates} analyzed=${r.analyzed} failed=${r.failed} skipped=${r.skipped}`);
      }
    } catch (e: any) {
      console.error('[cron] quote-analysis failed:', String(e?.message ?? e).slice(0, 180));
    }
  })());

  // GitHub Actions dispatcher — fire workflow_dispatch for every due workflow.
  const token = env.GITHUB_ACCESS_TOKEN;
  if (!token) {
    console.error('[cron] GITHUB_ACCESS_TOKEN not set — dispatcher disabled');
    return;
  }
  const due = dueWorkflows(now);
  const runs: Promise<void>[] = [];
  for (const key of due) {
    const inputs: Record<string, string> = {};
    if (key === 'daily') {
      // Tell the workflow which slot fired so each job runs once/day.
      // Gated on scheduled (not wall-clock) time, like everything else here.
      inputs.slot = slotLabel(now.getUTCHours() * 60 + now.getUTCMinutes());
    }
    runs.push(dispatchGitHubWorkflow(GITHUB_WORKFLOWS[key], token, inputs));
  }
  if (runs.length > 0) {
    ctx.waitUntil(Promise.all(runs));
  }
}

/** Cancel one Actions run (best-effort; 404/409 when already finished). */
export async function cancelGitHubRun(runId: string, token: string): Promise<void> {
  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/actions/runs/${encodeURIComponent(runId)}/cancel`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'founder-os-worker',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      },
    );
    console.log(`[cancel] run ${runId} -> HTTP ${res.status}`);
  } catch (e: any) {
    console.error(`[cancel] run ${runId} failed:`, e?.message);
  }
}

export const scheduled: ExportedHandlerScheduledHandler<Bindings, unknown> = async (event, env, ctx) => {
  console.log(`[cron] fired scheduledTime=${event.scheduledTime ?? 'n/a'}`);
  // Attendance queue outbox: re-send anything the live path could not enqueue.
  // Dynamic import keeps the queue code out of every other request path.
  ctx.waitUntil((async () => {
    try {
      const { flushAttendanceOutbox } = await import('../automations/human-resources/attendance-queue');
      const out = await flushAttendanceOutbox(env);
      if (out.sent) console.log(`[attendance-queue] flushed ${out.sent} event(s)`);
    } catch (e: any) {
      console.error('[attendance-queue] flush failed:', e?.message);
    }
  })());
  try {
    await runScheduled(event, env, ctx);
  } catch (e: any) {
    console.error('[cron] scheduled handler error:', e?.message, e?.stack?.slice(0, 300));
  }
};
