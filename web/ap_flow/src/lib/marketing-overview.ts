import { q } from "./db";
import { getDashboardData } from "./dashboard";
import { getEmailSendStats, getEmailSentToday } from "./email-campaigns";
import { getEmailConfig } from "./email-settings";
import { computeWarmup } from "./email-utils";
import { getAdsStats } from "./ads-store";
import type { EmailSendStats, EmailWarmupState } from "./email-types";

export interface MarketingOverview {
  whatsapp: {
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    activeCampaigns: number;
    contacts: number;
    suppressions: number;
    templates: { all: number; approved: number; pending: number; rejected: number };
    weekly: Array<{ label: string; count: number }>;
  };
  email: EmailSendStats & {
    audienceEligible: number;
    audienceSuppressed: number;
    warmup: EmailWarmupState;
  };
  ads: {
    campaigns: number;
    responses: number;
    leadAds: number;
    ctwa: number;
    landingForms: number;
    linkClicks: number;
    pageViews: number;
  };
  leads: {
    total: number;
    newThisWeek: number;
    byChannel: Array<{ channel: string; count: number }>;
    topSources: Array<{ id: string; name: string; channel: string; count: number }>;
    recent: Array<{
      id: string;
      conversation_id: string | null;
      title: string | null;
      status: string;
      channel: string;
      contact_name: string | null;
      source_name: string | null;
      created_at: string;
    }>;
  };
}

export async function getMarketingOverview(): Promise<MarketingOverview> {
  const [dashboard, emailStats, adsStats, sentToday, emailConfig, totals, byChannel, sources, recent] =
    await Promise.all([
      getDashboardData(),
      getEmailSendStats(),
      getAdsStats(),
      getEmailSentToday(),
      getEmailConfig(),
      q<{ total: number; week: number }>(
        "SELECT (SELECT COUNT(*) FROM leads) AS total, (SELECT COUNT(*) FROM leads WHERE created_at >= datetime('now','-7 days')) AS week"
      ),
      q<{ channel: string; lead_count: number }>(
        `SELECT s.channel AS channel, COUNT(*) AS lead_count
           FROM leads l
           LEFT JOIN lead_sources s ON s.id = l.source_id
          GROUP BY s.channel
          ORDER BY lead_count DESC`
      ),
      q<{ id: string; name: string; channel: string; lead_count: number }>(
        `SELECT s.id, s.name, s.channel, COUNT(l.id) AS lead_count
           FROM lead_sources s
           LEFT JOIN leads l ON l.source_id = s.id
          GROUP BY s.id
         HAVING lead_count > 0
          ORDER BY lead_count DESC
          LIMIT 6`
      ),
      q<MarketingOverview["leads"]["recent"][number]>(
        `SELECT l.id, l.conversation_id, l.title, l.status, s.channel AS channel, l.created_at,
                c.name AS contact_name, s.name AS source_name
           FROM leads l
           LEFT JOIN contacts c ON c.id = l.contact_id
           LEFT JOIN lead_sources s ON s.id = l.source_id
          ORDER BY l.created_at DESC
          LIMIT 8`
      ),
    ]);

  const emailAudience = await q<{ total: number; suppressed: number }>(
    `SELECT
       (SELECT COUNT(DISTINCT lower(email)) FROM contacts WHERE email IS NOT NULL AND trim(email) <> '') AS total,
       (SELECT COUNT(*) FROM email_suppressions) AS suppressed`
  );

  const totalsRow = totals.rows[0] || { total: 0, week: 0 };
  const audienceRow = emailAudience.rows[0] || { total: 0, suppressed: 0 };

  return {
    whatsapp: {
      sent: dashboard.totals.sent,
      delivered: dashboard.totals.delivered,
      read: dashboard.totals.read,
      failed: dashboard.totals.failed,
      activeCampaigns: dashboard.totals.activeCampaigns,
      contacts: dashboard.totals.contacts,
      suppressions: dashboard.totals.suppressions,
      templates: {
        all: dashboard.templates.ALL || 0,
        approved: dashboard.templates.APPROVED || 0,
        pending: dashboard.templates.PENDING || 0,
        rejected: dashboard.templates.REJECTED || 0,
      },
      weekly: dashboard.weekly,
    },
    email: {
      ...emailStats,
      audienceEligible: Math.max(0, Number(audienceRow.total || 0) - Number(audienceRow.suppressed || 0)),
      audienceSuppressed: Number(audienceRow.suppressed || 0),
      warmup: computeWarmup(emailConfig, sentToday),
    },
    ads: {
      campaigns: adsStats.campaigns,
      responses: adsStats.responses,
      leadAds: adsStats.leadAds,
      ctwa: adsStats.ctwa,
      landingForms: adsStats.landingForms,
      linkClicks: adsStats.linkClicks,
      pageViews: adsStats.pageViews,
    },
    leads: {
      total: Number(totalsRow.total || 0),
      newThisWeek: Number(totalsRow.week || 0),
      byChannel: byChannel.rows.map((row) => ({ channel: row.channel, count: Number(row.lead_count) || 0 })),
      topSources: sources.rows.map((row) => ({
        id: row.id,
        name: row.name,
        channel: row.channel,
        count: Number(row.lead_count) || 0,
      })),
      recent: recent.rows,
    },
  };
}
