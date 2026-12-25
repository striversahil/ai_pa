import type { AutomationContext } from '../../modules/automation/types';
import { getDigitalMarketingLeadDashboard } from '../../modules/dm-leads/service';

/**
 * Digital Marketing workspace: live digital lead dashboard fed by Sales Quick
 * Capture (ap_flow Global Inbox + Digital Marketing → Lead Capture).
 * The old daily rollover/taskbar is retired — handler is a no-op kept only so
 * the registry/workspace slug stays registered.
 */
export async function handler(_ctx: AutomationContext): Promise<void> {
  /* retired: daily taskbar rollover */
}

/** Dashboard data provider — GET /api/automations/digital-marketing/data */
export async function data(ctx?: AutomationContext): Promise<unknown> {
  const query = (ctx?.subject ?? {}) as Record<string, any>;
  return getDigitalMarketingLeadDashboard(null, query);
}
