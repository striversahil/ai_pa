// lead-attribution/api.ts — HTTP surface for lead campaign attribution.
import { api } from "@/api/client";
import type { LeadAttribution } from "./types";

export interface AttributionResponse {
  attribution: LeadAttribution | null;
}

export const fetchDmLeadAttribution = (leadId: string) =>
  api.get<AttributionResponse>(`/digital-marketing/leads/${encodeURIComponent(leadId)}/attribution`);

export const refreshDmLeadAttribution = (leadId: string) =>
  api.post<AttributionResponse>(`/digital-marketing/leads/${encodeURIComponent(leadId)}/attribution`);

export const fetchCaptureLeadAttribution = (leadId: string) =>
  api.get<AttributionResponse>(`/leads/capture/${encodeURIComponent(leadId)}/attribution`);

export const refreshCaptureLeadAttribution = (leadId: string) =>
  api.post<AttributionResponse>(`/leads/capture/${encodeURIComponent(leadId)}/attribution`);
