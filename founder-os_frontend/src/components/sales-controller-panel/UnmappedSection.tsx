"use client";

// UnmappedSection — Sales Controller queue of estimates with no Sales region.
// Region is NOT picked directly: every resolution links the estimate to an
// ACTIVE Customer Master client and derives the region from that client's
// district (or state for non-domestic). Missing client → create it first with
// a mandatory district, then map it here.
import { useState } from "react";
import { fmtNum } from "../TelecallingDashboard";
import type { DashData } from "../TelecallingDashboard";
import type { ClientSearchHit } from "@/client-link/api";
import { useClientTypes } from "@/client-link/hooks";
import type { MasterCustomerDetail } from "@/master-data/types";
import { clientHitFromCustomer } from "@/client-link/customer-hit";
import CreateCustomerModal from "../master-data/CreateCustomerModal";
import ClientSearchPicker from "./ClientSearchPicker";

export function UnmappedSection({
  unmapped,
  unmappedAccepted,
  busy,
  setBusy,
  setError,
  refreshAll,
}: {
  unmapped: DashData["unmapped"];
  unmappedAccepted: DashData["unmappedAccepted"];
  busy: boolean;
  setBusy: (b: boolean) => void;
  setError: (e: string | null) => void;
  refreshAll: () => void;
}) {
  const [picked, setPicked] = useState<Record<string, ClientSearchHit | null>>({});
  const [creatingFor, setCreatingFor] = useState<string | null>(null);
  const types = useClientTypes();

  const link = async (estimateId: string) => {
    const hit = picked[estimateId];
    if (!hit?.id || !hit.region) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/estimates/${encodeURIComponent(estimateId)}/region`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: hit.id }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || `Mapping failed (${res.status})`);
      setPicked((prev) => { const { [estimateId]: _omit, ...rest } = prev; return rest; });
      refreshAll();
    } catch (e: any) {
      setError(e?.message ?? "Mapping failed");
    } finally {
      setBusy(false);
    }
  };

  const onCreated = (customer: MasterCustomerDetail) => {
    const hit = clientHitFromCustomer(customer);
    if (creatingFor) setPicked((prev) => ({ ...prev, [creatingFor]: hit }));
    setCreatingFor(null);
    refreshAll();
  };

  const rowPicker = (estimateId: string) => (
    <ClientSearchPicker
      value={picked[estimateId] ?? null}
      onChange={(hit) => setPicked((prev) => ({ ...prev, [estimateId]: hit }))}
      onCreate={() => setCreatingFor(estimateId)}
      disabled={busy}
    />
  );

  const mapButton = (estimateId: string) => (
    <button
      type="button"
      onClick={() => void link(estimateId)}
      disabled={busy || !picked[estimateId]?.region}
      title={!picked[estimateId] ? "Pick an active Customer Master client first" : !picked[estimateId]?.region ? "This client has no mapped region" : "Map estimate to this client"}
      className="shrink-0 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-500 disabled:opacity-50"
    >
      Map client
    </button>
  );

  const items = unmapped?.items ?? [];
  return (
    <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="mb-1 text-lg font-bold text-amber-700 dark:text-amber-400">🧭 Unmapped estimates</h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {items.length > 0
              ? "Every resolution must map the estimate to an active Customer Master client — region follows the client's district. Create the client first if missing (district required)."
              : "Every estimate has a region."}
          </p>
        </div>
        <span className="text-xs text-zinc-600 dark:text-zinc-400">
          <span className="font-mono font-bold text-amber-600 dark:text-amber-400">{unmapped?.count ?? 0}</span> unmapped · ₹{fmtNum(unmapped?.value ?? 0)}
        </span>
      </div>

      {items.length > 0 && (
        <div className="max-h-80 space-y-1.5 overflow-y-auto pr-1">
          {items.map((it) => (
            <div key={it.estimateId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-white px-3 py-2 dark:bg-zinc-950">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-semibold text-zinc-900 dark:text-white">{it.customerName ?? "—"}</div>
                <div className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                  {it.estimateNumber ?? it.estimateId} · ₹{fmtNum(Number(it.total ?? 0))}
                  {it.status ? ` · ${it.status}` : ""}
                  {it.generatedBy ? ` · by ${it.generatedBy}` : ""}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                {rowPicker(it.estimateId)}
                {mapButton(it.estimateId)}
              </div>
            </div>
          ))}
        </div>
      )}

      {unmappedAccepted && unmappedAccepted.count > 0 && (
        <div className="mt-4 border-t border-amber-500/20 pt-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-amber-700 dark:text-amber-400">Accepted, no lead region</h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Accepted deals outside every region — map each to an active Customer Master client to give it a region and owner.
              </p>
            </div>
            <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
              {unmappedAccepted.count} · ₹{fmtNum(unmappedAccepted.value)} · {fmtNum(unmappedAccepted.points)} pts unlinked
            </span>
          </div>
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {(unmappedAccepted.items ?? []).map((it) => (
              <div key={it.estimateId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-white px-3 py-2 dark:bg-zinc-950">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-sm font-semibold text-zinc-900 dark:text-white">
                    {it.customerName ?? "—"}
                    {!it.hasCreator && (
                      <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 text-[9px] font-bold text-rose-500">No lead creator</span>
                    )}
                  </div>
                  <div className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                    {it.estimateNumber ?? it.estimateId} · ₹{fmtNum(Number(it.total ?? 0))} · {it.status ?? ""}
                    {it.date ? ` · ${it.date}` : ""}
                    {it.generatedBy ? ` · by ${it.generatedBy}` : ""}
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-2">
                  {rowPicker(it.estimateId)}
                  {mapButton(it.estimateId)}
                </div>
              </div>
            ))}
          </div>
          {unmappedAccepted.count > (unmappedAccepted.items?.length ?? 0) && (
            <p className="mt-1 text-[10px] text-zinc-500 dark:text-zinc-600">
              Showing the first {unmappedAccepted.items?.length ?? 0} of {unmappedAccepted.count}.
            </p>
          )}
        </div>
      )}

      <CreateCustomerModal
        open={!!creatingFor}
        onClose={() => setCreatingFor(null)}
        onCreated={onCreated}
        typeOptions={types}
      />
    </section>
  );
}
