// Procurement Panel — the sourcing queue + the product line it quotes against.
//
// Not a scheduled job: this automation exists so the merged panel appears in
// the Automations registry with its own dashboard (slug: `procurement-panel`).
// Live data flows through /api/enquiries/* (view=procurement, PII-redacted) and
// /api/product-line/* ; the frontend panel subscribes to those events.
import type { AutomationContext } from '../../modules/automation/types';

export async function data(_ctx: AutomationContext) {
  return {
    analysis: 'procurement-panel',
    note: 'Sourcing Queue served live from /api/enquiries?view=procurement; Product Line from /api/product-line/*',
  };
}
