"use client";

import {
  CHANNELS,
  CHANNEL_META,
  INBOX_FILTERS,
  LEAD_STATUSES,
  LEAD_STATUS_META,
} from "@/lib/lead-utils";
import type {
  Channel,
  InboxCounts,
  InboxFilter,
  LeadSourceRecord,
  LeadStatus,
  UserRecord,
} from "@/lib/types";
import type { InboxFilterState } from "./inbox-query";
import { cn } from "../ui";

export type { InboxFilterState };

const SELECT_CLASS =
  "select h-8 min-w-0 rounded-lg bg-white px-2 text-[10.5px] font-medium text-[var(--ink)] outline-none";

export function InboxFilters({
  value,
  counts,
  sources,
  users,
  onChange,
}: {
  value: InboxFilterState;
  counts: InboxCounts;
  sources: LeadSourceRecord[];
  users: Array<Pick<UserRecord, "id" | "name" | "email">>;
  onChange: (next: Partial<InboxFilterState>) => void;
}) {
  return (
    <div className="mt-3 space-y-2">
      <div className="flex items-center gap-1 overflow-x-auto pb-0.5 scroll-thin">
        {INBOX_FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange({ filter: item.id })}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10.5px] font-semibold transition",
              value.filter === item.id ? "bg-[#141412] text-white" : "text-[var(--muted)] hover:bg-[#f1f1e9]"
            )}
          >
            {item.label}
            {counts[item.key] > 0 ? (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[8.5px] tabular-nums",
                  value.filter === item.id
                    ? "bg-[var(--brand)] text-[#141412]"
                    : "bg-[#e9e9de] text-[var(--muted)]"
                )}
              >
                {counts[item.key] > 99 ? "99+" : counts[item.key]}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <select
          aria-label="Filter by channel"
          value={value.channel}
          onChange={(event) => onChange({ channel: event.target.value as Channel | "all" })}
          className={SELECT_CLASS}
        >
          <option value="all">All channels</option>
          {CHANNELS.map((channel) => (
            <option key={channel} value={channel}>
              {CHANNEL_META[channel].label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by lead stage"
          value={value.status}
          onChange={(event) => onChange({ status: event.target.value as LeadStatus | "all" })}
          className={SELECT_CLASS}
        >
          <option value="all">All stages</option>
          {LEAD_STATUSES.map((status) => (
            <option key={status} value={status}>
              {LEAD_STATUS_META[status].label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by lead source"
          value={value.source}
          onChange={(event) => onChange({ source: event.target.value })}
          className={SELECT_CLASS}
        >
          <option value="all">All sources</option>
          {sources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by assignee"
          value={value.assignee}
          onChange={(event) =>
            onChange({ assignee: event.target.value as InboxFilterState["assignee"] })
          }
          className={SELECT_CLASS}
        >
          <option value="all">Anyone</option>
          <option value="unassigned">Unassigned</option>
          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {user.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
