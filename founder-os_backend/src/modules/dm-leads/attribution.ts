// dm-leads/attribution.ts — explicit campaign attribution snapshot helpers.
// ap_flow now tags campaign sends/replies explicitly and sends the attribution
// in its webhooks; CRM only stores/reads the snapshot (no resolver heuristics).
import {
  emptyAttribution,
  normalizeMatch,
  snapshotFromMatches,
  type LeadAttribution,
  type LeadAttributionMatch,
} from './attribution-pure';
import { getCoreLeadFacts, getLeadAttribution, saveLeadAttribution } from './attribution-store';
import { getDmLeadOrigin } from './store';
import type { ApflowAttribution } from '../ap-flow/pure';

function toMatch(attr: ApflowAttribution): LeadAttributionMatch | null {
  return normalizeMatch({
    kind: attr.kind,
    channelLabel: attr.channelLabel,
    campaignId: attr.campaignId,
    campaignName: attr.campaignName,
    adId: attr.adId,
    adName: attr.adName,
    templateName: attr.templateName || attr.subject,
    subject: attr.subject,
    sentAt: attr.sentAt,
    matchedBy: attr.matchedBy || 'ap_flow_explicit',
    details: Object.fromEntries(
      Object.entries(attr.details ?? {}).map(([k, v]) => [k, String(v ?? '')]),
    ),
  });
}

export async function saveExplicitApflowAttribution(
  crmDb: any,
  leadId: string,
  attr: ApflowAttribution | null | undefined,
): Promise<LeadAttribution | null> {
  if (!crmDb || !leadId || !attr) return null;
  const match = toMatch(attr);
  if (!match) return null;
  const snapshot = snapshotFromMatches([match], attr.channelLabel, new Date().toISOString());
  await saveLeadAttribution(crmDb, leadId, snapshot);
  return snapshot;
}

export async function getDigitalLeadAttribution(
  crmDb: any,
  leadId: string,
): Promise<LeadAttribution | null> {
  const tag = await getDmLeadOrigin(crmDb, leadId);
  if (!tag) return null;
  return (await getLeadAttribution(crmDb, leadId)) ?? emptyAttribution();
}

export async function getCaptureLeadAttribution(
  crmDb: any,
  leadId: string,
): Promise<LeadAttribution | null> {
  const facts = await getCoreLeadFacts(crmDb, leadId);
  if (!facts) return null;
  return (await getLeadAttribution(crmDb, leadId)) ?? emptyAttribution();
}
