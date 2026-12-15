import { q } from "./db";

export interface DashboardData {
  templates: Record<string, number>;
  campaigns: Array<{
    id: string;
    name: string;
    status: string;
    category: string;
    template_name: string;
    total_count: number;
    sent_count: number;
    delivered_count: number;
    read_count: number;
    failed_count: number;
    created_at: string;
  }>;
  totals: {
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    spend: number;
    activeCampaigns: number;
    contacts: number;
    suppressions: number;
  };
  weekly: Array<{ label: string; count: number }>;
}

export async function getDashboardData(): Promise<DashboardData> {
  const templateResult = await q<{ status: string; count: number }>(
    "SELECT status, COUNT(*) AS count FROM templates GROUP BY status"
  );
  const templates: Record<string, number> = { ALL: 0 };
  for (const row of templateResult.rows) {
    templates[row.status] = Number(row.count);
    templates.ALL += Number(row.count);
  }

  const campaignResult = await q<DashboardData["campaigns"][number]>(
    "SELECT c.id, c.name, c.status, c.total_count, c.sent_count, c.delivered_count, c.read_count, c.failed_count, c.created_at, t.name AS template_name, t.category FROM campaigns c JOIN templates t ON t.id = c.template_id ORDER BY c.created_at DESC LIMIT 6"
  );

  const totalsResult = await q<{
    sent: number;
    delivered: number;
    read: number;
    failed: number;
    spend: number;
    active: number;
  }>(
    "SELECT COALESCE(SUM(sent_count),0) AS sent, COALESCE(SUM(delivered_count),0) AS delivered, COALESCE(SUM(read_count),0) AS read, COALESCE(SUM(failed_count),0) AS failed, COALESCE(SUM(estimated_cost),0) AS spend, COALESCE(SUM(CASE WHEN status IN ('RUNNING','PAUSED','QUEUED') THEN 1 ELSE 0 END),0) AS active FROM campaigns"
  );
  const contactsResult = await q<{ count: number }>(
    "SELECT COUNT(DISTINCT phone) AS count FROM campaign_recipients"
  );
  const suppressionResult = await q<{ count: number }>("SELECT COUNT(*) AS count FROM suppressions");

  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const weeklyResult = await q<{ day: string; count: number }>(
    "SELECT substr(updated_at, 1, 10) AS day, COUNT(*) AS count FROM campaign_recipients WHERE updated_at >= $1 AND status IN ('SENT','DELIVERED','READ','FAILED') GROUP BY substr(updated_at, 1, 10)",
    [cutoff]
  );
  const byDay = new Map<string, number>();
  for (const row of weeklyResult.rows) byDay.set(row.day, Number(row.count));
  const weekly: Array<{ label: string; count: number }> = [];
  for (let index = 6; index >= 0; index -= 1) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - index);
    const key = date.toISOString().slice(0, 10);
    weekly.push({
      label: date.toLocaleDateString("en-GB", { weekday: "short" }),
      count: byDay.get(key) || 0,
    });
  }

  return {
    templates,
    campaigns: campaignResult.rows,
    totals: {
      sent: Number(totalsResult.rows[0]?.sent || 0),
      delivered: Number(totalsResult.rows[0]?.delivered || 0),
      read: Number(totalsResult.rows[0]?.read || 0),
      failed: Number(totalsResult.rows[0]?.failed || 0),
      spend: Number(totalsResult.rows[0]?.spend || 0),
      activeCampaigns: Number(totalsResult.rows[0]?.active || 0),
      contacts: Number(contactsResult.rows[0]?.count || 0),
      suppressions: Number(suppressionResult.rows[0]?.count || 0),
    },
    weekly,
  };
}
