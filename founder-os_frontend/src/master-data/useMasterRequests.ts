"use client";

// useMasterRequests — one shared live query for the Customer Master Requests
// tab badge + panels (new-account requests + client change requests).
import { useLiveQuery } from "@/hooks/useLiveData";
import { useCampaignAccess } from "@/campaigns/api";
import { useAccountRequests, useClientTypes } from "@/client-link/hooks";
import { fetchChangeQueue } from "@/customer-records/changes";

export function useMasterRequests() {
  const access = useCampaignAccess(true);
  const account = useAccountRequests(!!access?.canView);
  const changes = useLiveQuery(() => fetchChangeQueue(), { events: ["master-data"], deps: [] });
  const types = useClientTypes();
  const canSeeAccounts = !!access?.canView;
  const accountRequests = canSeeAccounts ? (account.data?.requests ?? []) : [];
  const changeRequests = changes.data ?? [];
  const pendingCount = accountRequests.length + changeRequests.length;
  return {
    accountRequests,
    changeRequests,
    types,
    pendingCount,
    loading: account.loading || changes.loading,
    refresh: () => {
      if (canSeeAccounts) account.refresh();
      changes.refresh();
    },
  };
}
