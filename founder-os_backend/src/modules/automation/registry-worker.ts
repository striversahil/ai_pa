/**
 * Worker-safe automation registry: statically imports every automation (no
 * fs globbing), upserts definitions into the Automation table, and registers
 * them with the engine. Cron scheduling is intentionally NOT wired here —
 * scheduled runs happen via GitHub Actions calling /api/trigger/:slug.
 */
import { logger } from '../../shared/logger';
import { prisma } from '../../shared/prisma';
import type { AutomationDefinition, AutomationModule } from './types';
import { AutomationEngine } from './engine';

import * as dataRetention from '../../automations/data-retention';
import * as morningQueueDrain from '../../automations/morning-queue-drain';
import * as notificationBatcher from '../../automations/notification-batcher';
import * as orphanedMessageRecovery from '../../automations/orphaned-message-recovery';
import * as outboundIntentRecovery from '../../automations/outbound-intent-recovery';
import * as slaMonitor from '../../automations/sla-monitor';
import * as telecallingAgentAnalysis from '../../automations/telecalling-agent-analysis';
import * as waEngineMonitor from '../../automations/wa-engine-monitor';
import * as whatsappMarketing from '../../automations/whatsapp-marketing';
import * as telecalling from '../../automations/telecalling';
import * as accounts from '../../automations/accounts';
import * as digitalMarketing from '../../automations/digital-marketing';
import * as humanResources from '../../automations/human-resources';
import * as whatsappAutopilot from '../../automations/whatsapp-autopilot';
import * as crm from '../../automations/crm';
import * as productLine from '../../automations/product-line';
import * as samarthOverview from '../../automations/samarth-overview';
import * as sahilOverview from '../../automations/sahil-overview';
import * as linkedin from '../../automations/linkedin';
import * as debtorsTracker from '../../automations/debtors-tracker';
import * as masterData from '../../automations/master-data';
import * as reportingSheet from '../../automations/reporting-sheet';
import * as stock from '../../automations/stock';

const MODULES: Record<string, AutomationModule> = {
  'data-retention': dataRetention as AutomationModule,
  'morning-queue-drain': morningQueueDrain as AutomationModule,
  'notification-batcher': notificationBatcher as AutomationModule,
  'orphaned-message-recovery': orphanedMessageRecovery as AutomationModule,
  'outbound-intent-recovery': outboundIntentRecovery as AutomationModule,
  'sla-monitor': slaMonitor as AutomationModule,
  'telecalling-agent-analysis': telecallingAgentAnalysis as AutomationModule,
  'wa-engine-monitor': waEngineMonitor as AutomationModule,
  'whatsapp-marketing': whatsappMarketing as AutomationModule,
  'telecalling': telecalling as AutomationModule,
  'accounts': accounts as AutomationModule,
  'digital-marketing': digitalMarketing as AutomationModule,
  'human-resources': humanResources as AutomationModule,
  'whatsapp-autopilot': whatsappAutopilot as AutomationModule,
  'crm': crm as AutomationModule,
  'product-line': productLine as AutomationModule,
  'samarth-overview': samarthOverview as AutomationModule,
  'sahil-overview': sahilOverview as AutomationModule,
  'linkedin': linkedin as AutomationModule,
  'debtors-tracker': debtorsTracker as AutomationModule,
  'master-data': masterData as AutomationModule,
  'reporting-sheet': reportingSheet as AutomationModule,
  'stock': stock as AutomationModule,
};

const RULES: Record<string, Partial<AutomationDefinition>> = {
  'data-retention': {
    id: 'data-retention', name: 'Data Retention Cleanup', description: 'Daily at 3:00 AM, delete WhatsApp messages older than 90 days.', type: 'handler', trigger: { type: 'schedule', cron: '0 3 * * *' }, enabled: true,
  },
  'procurement-panel': {
    id: 'procurement-panel', name: 'Procurement Panel', description: 'Vendor sourcing + the product line it quotes against. Sourcing Queue: items awaiting rates, client PII hidden. Product Line: products, specs, vendors and rates.', type: 'handler', trigger: { type: 'manual' }, scope: 'procurement', enabled: true,
  },
  'enquiry-management': {
    id: 'enquiry-management', name: 'Management Panel', description: 'Rate review + quotes + product line + dispatch under one roof. Review Queue: rated items awaiting markup + finalize. Product Line: full catalogue control incl. Sales Rate.', type: 'handler', trigger: { type: 'manual' }, scope: 'enquiry-management', enabled: true,
  },
  'morning-queue-drain': {
    id: 'morning-queue-drain', name: 'Morning Queue Drain', description: 'Every minute, send due deferred WhatsApp messages (drain-locked, 60/cycle cap).', type: 'handler', trigger: { type: 'schedule', cron: '* * * * *' }, enabled: true,
  },
  'notification-batcher': {
    id: 'notification-batcher', name: 'Notification Batcher', description: 'Every 15 minutes, flush grouped alerts to WhatsApp.', type: 'handler', trigger: { type: 'schedule', cron: '*/15 * * * *' }, enabled: true,
  },
  'orphaned-message-recovery': {
    id: 'orphaned-message-recovery', name: 'Orphaned Message Recovery', description: 'Every 2 minutes, re-enqueue messages saved to DB but never classified.', type: 'handler', trigger: { type: 'schedule', cron: '*/2 * * * *' }, enabled: true,
  },
  'outbound-intent-recovery': {
    id: 'outbound-intent-recovery', name: 'Outbound Intent Recovery', description: 'Every minute, re-deferral persisted outbound intents once Redis is back.', type: 'handler', trigger: { type: 'schedule', cron: '* * * * *' }, enabled: true,
  },
  'sla-monitor': {
    id: 'sla-monitor', name: 'SLA Monitor', description: 'Every minute, flag SLA breaches and alert via Slack.', type: 'handler', trigger: { type: 'schedule', cron: '* * * * *' }, enabled: true,
  },
  'telecalling-agent-analysis': {
    id: 'telecalling-agent-analysis', name: 'Telecalling Agents → Dashboard', description: 'Reads the Telecalling Agents Google Sheet and computes per-agent metrics.', type: 'handler', trigger: { type: 'schedule', cron: '*/30 * * * *' },
    config: { sheetUrl: 'https://docs.google.com/spreadsheets/d/1OsQevXQpPT1x2iJgcg0lgUcOInxjZh3tvfNjxAbcENs/edit', range: 'A1:Z1000', maxDailySO: 50 }, scope: 'sheet-analysis', enabled: true,
  },
  'wa-engine-monitor': {
    id: 'wa-engine-monitor', name: 'WA Engine Pro Monitor', description: 'Every 5 minutes, check WA Engine Pro API connectivity and audit sustained outages.', type: 'handler', trigger: { type: 'schedule', cron: '*/5 * * * *' }, config: { windowDays: 7 }, scope: 'wa-engine', enabled: true,
  },
  'whatsapp-marketing': {
    id: 'whatsapp-marketing', name: 'WhatsApp Marketing', description: 'Multi-campaign WhatsApp marketing.', type: 'handler', trigger: { type: 'schedule', cron: '* * * * *' }, scope: 'whatsapp-marketing', enabled: true,
  },
  'telecalling': {
    id: 'telecalling', name: 'Sales Leaderboard', description: 'Region-based sales leaderboard: R1-R4 ownership, auto-dialer call KPIs, 20/80 close-credit split (generator automatic / 80% closer pick), conversion target and risk model.', type: 'handler', trigger: { type: 'schedule', cron: '*/30 * * * *' }, scope: 'telecalling', enabled: true,
  },
  'sales': {
    // Unified sales workspace: mounts the leaderboard / enquiries / customer
    // master panels plus the region-owned dispatch view. No module of its own —
    // the panels call their existing APIs.
    id: 'sales', name: 'Sales', description: 'Unified sales workspace — leaderboard, enquiries, customer master and region-owned dispatch under one roof.', type: 'handler', trigger: { type: 'manual' }, scope: 'telecalling', enabled: true,
  },
  'accounts': {
    id: 'accounts', name: 'Accounts', description: 'Recurring accounts taskbar: daily/monthly/yearly compliance tasks with senior/junior logging and remarks.', type: 'handler', trigger: { type: 'schedule', cron: '30 3 * * *' }, scope: 'accounts', enabled: true,
  },
  'digital-marketing': {
    id: 'digital-marketing', name: 'Digital Marketing', description: 'Daily BUI digital marketing taskbar: account sheet, weekly collateral posts (FB/IG/GBP/LI) and daily numeric inputs (Meta Ads, B2B, Whatsapp, Email) with root-managed roster and KRA/KPI.', type: 'handler', trigger: { type: 'schedule', cron: '30 3 * * *' }, scope: 'digital-marketing', enabled: true,
  },
  'human-resources': {
    id: 'human-resources', name: 'Human Resources', description: 'HR delegation task list with assignees, due date/time, status and remarks, plus a fixed/variable expense tracker with HR/root controls.', type: 'handler', trigger: { type: 'manual' }, scope: 'human-resources', enabled: true,
  },
  'whatsapp-autopilot': {
    id: 'whatsapp-autopilot', name: 'WhatsApp Autopilot', description: 'Structured business layer under WhatsApp: message lineage, per-chat task queue, LLM state transitions. Core loop runs on GH Actions (shadow mode — nothing sends).', type: 'handler', trigger: { type: 'schedule', cron: '*/5 * * * *' }, scope: 'autopilot', enabled: true,
  },
  'crm': {
    id: 'crm', name: 'CRM — Dispatch Floor', description: 'Sales orders synced from Zoho Books into D1 rows. Schedule each line item for a dispatch date, dispatch on the day, reschedule with a mandatory reason, and confirm orders Zoho stopped returning.', type: 'handler', trigger: { type: 'schedule', cron: '*/15 * * * *' }, scope: 'crm', enabled: true,
  },
  'product-line': {
    id: 'product-line', name: 'Product Line', description: 'Product master (KYP sheet as data): products, guide questions, vendors and quote facts. Root-editable.', type: 'handler', trigger: { type: 'manual' }, scope: 'product-line', enabled: true,
  },
  'samarth-overview': {
    id: 'samarth-overview', name: 'Samarth Overview', description: 'One-page concise highlight across all dashboards (Zoho, CRM, telecalling, enquiries, accounts, digital marketing, enterprise ops). Read-only aggregator, KV-cached 60s.', type: 'handler', trigger: { type: 'manual' }, scope: 'samarth', enabled: true,
  },
  'sahil-overview': {
    id: 'sahil-overview', name: 'Sahil Overview', description: 'One-page concise highlight across all dashboards (Zoho, CRM, telecalling, enquiries, accounts, digital marketing, enterprise ops). Read-only aggregator, KV-cached 60s.', type: 'handler', trigger: { type: 'manual' }, scope: 'sahil', enabled: true,
  },
  'linkedin': {
    id: 'linkedin', name: 'LinkedIn — Daily Founder Content', description: 'Daily BUI founder LinkedIn pipeline: 5 web-researched drafts/day, founder picks 1 on the dashboard, posting stays manual. Generated by the GH runner.', type: 'handler', trigger: { type: 'schedule', cron: '30 0 * * *' }, scope: 'linkedin', enabled: true,
  },
  'debtors-tracker': {
    id: 'debtors-tracker', name: 'Debtors Tracker', description: 'Pending-payments control desk: paste the debtors ageing sheet to import the invoice ledger, paste collections to keep the receipts ledger live; customer-wise ageing + summary. Deterministic — no LLM.', type: 'handler', trigger: { type: 'manual' }, scope: 'debtors-tracker', enabled: true,
  },
  'ai-usage': {
    id: 'ai-usage', name: 'AI Usage', description: 'Copilot turns per member (20/hr cap), pool health and daily trend. Read-only, root-only.', type: 'handler', trigger: { type: 'manual' }, scope: 'admin', enabled: true,
  },
  'master-data': {
    id: 'master-data', name: 'Customer Master', description: 'The Zoho customer book: region/zone, contact details, pipeline history, duplicate-review state. Reads are KV-cached; edits belong to the editors the sales-head appoints.', type: 'handler', trigger: { type: 'manual' }, scope: 'master-data', enabled: true,
  },
  'reporting-sheet': {
    id: 'reporting-sheet', name: 'Reporting Sheet', description: 'Weekly management review: department heads enter their sections (sales, CRM & operations, digital marketing); root sees everything. Auto-fill pulls live numbers, heads confirm or adjust.', type: 'handler', trigger: { type: 'manual' }, scope: 'reporting-sheet', enabled: true,
  },
  'stock': {
    id: 'stock', name: 'Stock', description: 'Manual SKU inventory: on-hand qty, reorder level and day-wise closing stock per product.', type: 'handler', trigger: { type: 'manual' }, scope: 'stock', enabled: true,
  },
};

/**
 * Slugs that stay REGISTERED and running but never render as blocks in the
 * /automations registry console nor in the admin dashboard/scope assignment
 * (founder decision 2026-12-13). They are background jobs or secondary
 * dashboards folded out of the root console; `AutomationEngine` still serves
 * them, and `/session` still opens the ones that own a dashboard.
 *
 * `GET /api/automations` is the ONE list both the registry console and the
 * Users & Permissions dashboard picker read, so filtering there hides them
 * from both. Deleting the registry entry instead would stop the job /
 * dashboard, which is not what this is — it is visibility only.
 */
export const REGISTRY_HIDDEN_SLUGS = new Set<string>([
  // background jobs (no dashboard)
  'data-retention', 'morning-queue-drain', 'notification-batcher',
  'orphaned-message-recovery', 'outbound-intent-recovery', 'sla-monitor',
  // secondary dashboards
  'telecalling-agent-analysis', 'wa-engine-monitor', 'whatsapp-marketing',
  'whatsapp-autopilot', 'sahil-overview', 'samarth-overview', 'linkedin',
  'ai-usage', 'reporting-sheet',
]);

/** slug → permission scope, from the RULES map (mirrors rule.json `scope`). */
export const AUTOMATION_SCOPES: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(RULES).flatMap(([slug, r]) => (r.scope ? [[slug, r.scope]] : [])),
  ),
};

/** Dashboards with more than one granting scope (legacy aliases). Reads use
 *  any listed scope; mutations still enforce the narrower scope in the route. */
export const AUTOMATION_ACCESS_SCOPES: Record<string, string[]> = {
  'debtors-tracker': ['debtors-tracker', 'payment-tracker', 'accounts', 'sales-head'],
  // Legacy slug: dashboard bookmarks and old clients keep working.
  'payment-tracker': ['debtors-tracker', 'payment-tracker', 'accounts', 'sales-head'],
  // Dispatch floor opens the Accounts dashboard for the cash report tab only
  // (task lanes stay lane-scoped server-side; cash writes gate per route).
  'accounts': ['accounts', 'dispatch'],
  // Unified Sales workspace carries the `telecalling` scope — a `sales-head`
  // holder opens it without needing the agent scope granted separately
  // (mirrors the frontend IMPLIED_SCOPES sales-head bundle + DEFAULT_ROLES).
  'sales': ['telecalling', 'sales-head'],
};

export function accessScopesFor(slug: string, scope?: string | null): string[] {
  return AUTOMATION_ACCESS_SCOPES[slug] ?? [String(scope || slug)];
}

/**
 * Registry rows for the admin console + workspace catalog. One home for the
 * `automation.findMany({ orderBy: { createdAt: 'asc' } })` copies in
 * worker/routes/automations.ts and worker/routes/session.ts.
 */
export async function listAutomationDefs(prisma: any): Promise<any[]> {
  return (prisma as any).automation.findMany({ orderBy: { createdAt: 'asc' } });
}

export class AutomationRegistry {
  static async load(): Promise<void> {
    // ONE read for the whole registry.
    //
    // This used to be `Promise.all(RULES.map(loadOne))`, i.e. 31 concurrent
    // `automation.findUnique` round-trips on EVERY cold isolate. D1 serialized
    // them into ~15s of latency, and the boot middleware in worker/context.ts
    // (BOOT_WAIT_MS) made every dashboard request wait for it — the Sales
    // leaderboard's real "lag" was this, not its aggregation (2026-11-21).
    //
    // Definitions live in code (RULES), so the DB only supplies per-row state:
    // id / config / enabled / cooldown. One `findMany` is enough to compare and
    // to know which rows (if any) actually need a write.
    let rows: any[] = [];
    try {
      rows = (await prisma.automation.findMany({})) as any[];
    } catch (e: any) {
      logger.error({ error: e?.message }, 'Automation registry: read failed — registering code defaults');
    }
    const bySlug = new Map<string, any>((rows ?? []).map((r) => [String(r.slug), r]));
    await Promise.all(
      Object.entries(RULES).map(async ([slug, fileDef]) => {
        try {
          await this.loadOne(slug, fileDef, bySlug.get(slug) ?? null);
        } catch (e: any) {
          logger.error({ slug, error: e.message }, 'Automation registry: failed to load automation');
        }
      }),
    );
    logger.info({ count: Object.keys(RULES).length }, 'Automation registry loaded');
  }

  private static async loadOne(
    slug: string,
    fileDef: Partial<AutomationDefinition>,
    /** The stored row, pre-fetched by load() — null when this slug has none. */
    stored: any = undefined,
  ): Promise<void> {
    const module: AutomationModule = MODULES[slug] ?? {};

    const def: AutomationDefinition = {
      id: slug,
      name: fileDef.name ?? slug,
      description: fileDef.description,
      type: fileDef.type ?? 'rule',
      trigger: fileDef.trigger ?? { type: 'schedule', cron: '* * * * *' },
      condition: fileDef.condition ?? null,
      dedupField: fileDef.dedupField,
      actions: fileDef.actions ?? [],
      config: fileDef.config ?? {},
      cooldownMs: fileDef.cooldownMs ?? 0,
      enabled: fileDef.enabled ?? true,
    };

    // D1 write-budget protection: upsert on every boot burned ~100k writes/day
    // (each isolate boot + self-heal reload rewrote all definitions). Compare
    // the stored row first and only write when the definition actually changed.
    const desired = {
      name: def.name,
      description: def.description,
      type: def.type,
      triggerJson: JSON.stringify(def.trigger),
      conditionJson: def.condition ? JSON.stringify(def.condition) : null,
      actionsJson: JSON.stringify(def.actions ?? []),
      dedupField: def.dedupField ?? null,
    };

    let row: any;
    // `stored` comes from load()'s single read; a direct call (undefined) still
    // does its own lookup, and a genuinely missing row falls back to the write.
    const existing = stored === undefined
      ? await prisma.automation.findUnique({ where: { slug } })
      : stored;
    const unchanged =
      existing &&
      existing.name === desired.name &&
      existing.description === desired.description &&
      existing.type === desired.type &&
      existing.triggerJson === desired.triggerJson &&
      existing.conditionJson === desired.conditionJson &&
      existing.actionsJson === desired.actionsJson &&
      (existing.dedupField ?? null) === desired.dedupField;

    if (unchanged) {
      row = existing;
    } else {
      row = await prisma.automation.upsert({
        where: { slug },
        update: desired,
        create: {
          slug,
          ...desired,
          configJson: JSON.stringify(def.config ?? {}),
          enabled: def.enabled ?? true,
          cooldownMs: def.cooldownMs ?? 0,
        },
      });
    }

    const dbConfig = row.configJson ? JSON.parse(row.configJson) : {};
    def.config = { ...(def.config ?? {}), ...dbConfig };
    def.enabled = row.enabled;
    if (row.cooldownMs !== 0) def.cooldownMs = row.cooldownMs;

    AutomationEngine.register(slug, def, module, row.id, row.enabled);
    logger.info({ slug, type: def.type, trigger: def.trigger.type, enabled: def.enabled }, 'Automation registered');
  }
}