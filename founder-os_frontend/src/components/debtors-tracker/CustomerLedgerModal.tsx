"use client";

import type { CustomerAgeingRow, CustomerLedger } from "@/debtors-tracker/types";
import CustomerLedgerView from "./CustomerLedgerView";
import { OverlayPortal, OVERLAY_Z } from "@/components/ui/Overlay";

/** Accounts/sales: complete invoice + receipt statement with CSV/print. */
export default function CustomerLedgerModal({
  customer, onClose, asOf, loadLedger,
}: {
  customer: CustomerAgeingRow | null;
  onClose: () => void;
  asOf?: string | null;
  loadLedger?: (customerKey: string, opts: { asOf?: string | null }) => Promise<CustomerLedger>;
}) {
  if (!customer) return null;

  return (
    <OverlayPortal>
    <div className={`fixed inset-0 ${OVERLAY_Z} flex items-start justify-center overflow-y-auto bg-black/50 px-3 py-6`} onClick={onClose}>
      <div
        className="w-full max-w-6xl rounded-2xl border border-zinc-200 bg-white p-4 shadow-xl dark:border-zinc-800 dark:bg-zinc-950 sm:p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <CustomerLedgerView customer={customer} onClose={onClose} asOf={asOf} loadLedger={loadLedger} />
      </div>
    </div>
    </OverlayPortal>
  );
}
