import { q } from "@/lib/db";
import { getSendingSettings } from "@/lib/settings";
import { AudienceManager } from "@/components/audience-manager";

export default async function AudiencePage() {
  const [suppressions, metrics, settings] = await Promise.all([
    q<{ id: string; phone: string; reason: string; source: string; created_at: string }>(
      "SELECT * FROM suppressions ORDER BY created_at DESC"
    ),
    q<{ contacts: number; suppressed_imports: number; failed: number; sent: number }>(
      "SELECT (SELECT count(DISTINCT phone)::int FROM campaign_recipients) AS contacts, (SELECT count(*)::int FROM import_rows WHERE status = 'SUPPRESSED') AS suppressed_imports, (SELECT count(*)::int FROM campaign_recipients WHERE status = 'FAILED') AS failed, (SELECT count(*)::int FROM campaign_recipients WHERE status IN ('SENT','DELIVERED','READ')) AS sent"
    ),
    getSendingSettings(),
  ]);
  return (
    <AudienceManager
      initialSuppressions={suppressions.rows}
      metrics={metrics.rows[0] || { contacts: 0, suppressed_imports: 0, failed: 0, sent: 0 }}
      defaultCountry={settings.defaultCountry}
    />
  );
}
