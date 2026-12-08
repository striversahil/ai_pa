"use client";

// ChangeRequestsPanel — the Customer Master queue of client edits raised by
// telecallers (mig 0220). Shows only what the viewer may decide (team lead:
// their regions; sales head / root: all) plus their own pending requests.
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchChangeQueue } from "@/customer-records/changes";
import ChangeRequestCard from "./ChangeRequestCard";

export default function ChangeRequestsPanel({ onOpen }: { onOpen?: (customerId: string) => void }) {
  const q = useLiveQuery(() => fetchChangeQueue(), { events: ["master-data"], deps: [] });
  const rows = q.data ?? [];
  if (rows.length === 0) return null;
  const decide = rows.filter((r) => r.canDecide).length;
  return (
    <section className="space-y-2 rounded-2xl border border-sky-500/40 bg-sky-500/5 p-4">
      <h3 className="text-sm font-bold text-sky-700 dark:text-sky-300">
        Client changes · {decide > 0 ? `${decide} waiting for you` : `${rows.length} pending`}
      </h3>
      <p className="text-[11px] text-[var(--text-tertiary)]">
        Edits telecallers made to a client. Nothing changes in the master until a team lead of that region or the sales head approves.
      </p>
      {rows.map((r) => <ChangeRequestCard key={r.id} r={r} showClient onOpen={onOpen} />)}
    </section>
  );
}
