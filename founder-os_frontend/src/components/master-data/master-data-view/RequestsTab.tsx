"use client";

// RequestsTab — the Customer Master Requests view: pending new-account
// requests raised from enquiries + client change requests waiting for a team
// lead / the sales head. Both queues share the live counts behind the tab badge.
import type { AccountRequest } from "@/client-link/api";
import type { ChangeRequest } from "@/customer-records/changes";
import AccountRequestsPanel from "../AccountRequestsPanel";
import ChangeRequestsPanel from "../ChangeRequestsPanel";

export default function RequestsTab({
  accountRequests, changeRequests, types, onOpen,
}: {
  accountRequests: AccountRequest[];
  changeRequests: ChangeRequest[];
  types: string[];
  onOpen?: (customerId: string) => void;
}) {
  const empty = accountRequests.length === 0 && changeRequests.length === 0;
  return (
    <div className="space-y-4">
      {empty ? (
        <section className="rounded-2xl border border-dashed border-zinc-300 px-5 py-8 text-center dark:border-zinc-700">
          <p className="text-sm font-semibold text-zinc-700 dark:text-zinc-200">No pending requests</p>
          <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            New client accounts and client edits raised from the sales desks land here for approval.
          </p>
        </section>
      ) : null}
      {accountRequests.length > 0 ? (
        <AccountRequestsPanel requests={accountRequests} types={types} />
      ) : null}
      {changeRequests.length > 0 ? (
        <ChangeRequestsPanel rows={changeRequests} onOpen={onOpen} />
      ) : null}
    </div>
  );
}
