import type { Channel, InboxFilter, LeadStatus } from "@/lib/types";

export interface InboxFilterState {
  filter: InboxFilter;
  channel: Channel | "all";
  status: LeadStatus | "all";
  source: string | "all";
  assignee: string | "all" | "unassigned";
}

export const ALL_FILTERS: InboxFilterState = {
  filter: "all",
  channel: "all",
  status: "all",
  source: "all",
  assignee: "all",
};

export function buildQuery(filters: InboxFilterState, query: string): string {
  const params = new URLSearchParams();
  params.set("filter", filters.filter);
  params.set("channel", filters.channel);
  params.set("status", filters.status);
  params.set("source", filters.source);
  params.set("assignee", filters.assignee);
  if (query.trim()) params.set("q", query.trim());
  return params.toString();
}
