"use client";

// PendingChanges — the client's open change requests (mig 0220), shown in the
// drawer above the record so the agent sees what is waiting and a team lead /
// sales head can decide it right here. Renders nothing when none are pending.
import { useLiveQuery } from "@/hooks/useLiveData";
import { fetchCustomerChanges } from "@/customer-records/changes";
import ChangeRequestCard from "../ChangeRequestCard";

export default function PendingChanges({ customerId }: { customerId: string }) {
  const q = useLiveQuery(() => fetchCustomerChanges(customerId), { events: ["master-data"], deps: [customerId] });
  const pending = (q.data ?? []).filter((r) => r.status === "pending");
  if (pending.length === 0) return null;
  return (
    <section className="mb-3 space-y-2 rounded-2xl border border-sky-500/40 bg-sky-500/5 p-3">
      <p className="text-[12px] font-bold text-sky-700 dark:text-sky-300">
        {pending.length} change{pending.length === 1 ? "" : "s"} awaiting approval
      </p>
      {pending.map((r) => <ChangeRequestCard key={r.id} r={r} />)}
    </section>
  );
}
