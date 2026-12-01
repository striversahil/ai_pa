"use client";

// MovementsTab.tsx — the ledger. Pending adjustments are the only editable rows.
import React from "react";
import { Check, Search, Trash2 } from "lucide-react";
import { ChangesBanner, Pager } from "@/components/ui/Pager";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { SearchSelect, type SearchOption } from "@/components/ui/SearchSelect";
import { field, ghostBtn, iconBtn } from "@/components/ui/tokens";
import { useStockMovements } from "@/stock/hooks";
import { stockApi } from "@/stock/api";
import { kindClass, MOVEMENT_LABEL, trimNum } from "@/stock/format";
import { Empty, ErrorLine, Pill } from "./shared";
import { MOVEMENT_KINDS } from "@/stock/types";

const COLS = "92px 96px minmax(200px,1.6fr) 90px minmax(120px,1fr) 84px 78px minmax(90px,0.8fr) 72px";
const cell = "px-2.5 py-2 text-[11px] text-[var(--text-secondary)] truncate";

export function MovementsTab({ canEdit }: { canEdit: boolean }) {
  const [kind, setKind] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [busy, setBusy] = React.useState("");
  const [err, setErr] = React.useState("");
  const [voiding, setVoiding] = React.useState<string | null>(null);
  const filters = React.useMemo(() => ({ kind, status, from, to }), [kind, status, from, to]);
  const list = useStockMovements(filters);

  const kindOptions: SearchOption[] = [{ value: "", label: "Every kind" }, ...MOVEMENT_KINDS.map((k) => ({ value: k, label: MOVEMENT_LABEL[k] }))];

  const act = async (id: string, mode: "approve" | "void") => {
    setBusy(id); setErr("");
    try {
      if (mode === "approve") await stockApi.approveMovement(id);
      else await stockApi.voidMovement(id);
      setVoiding(null);
      list.refresh();
    } catch (e: any) {
      setErr(String(e?.message ?? "action failed"));
    } finally { setBusy(""); }
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-5">
        <label className="col-span-2 flex items-center gap-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 lg:col-span-1">
          <Search size={13} className="text-[var(--text-tertiary)]" />
          <input className="w-full bg-transparent py-2 text-xs outline-none" placeholder="SKU, product, note…" value={list.q} onChange={(e) => list.setQ(e.target.value)} />
        </label>
        <SearchSelect options={kindOptions} value={kind} onChange={setKind} placeholder="Kind" />
        <SearchSelect
          options={[{ value: "", label: "Any status" }, { value: "approved", label: "Approved" }, { value: "pending", label: "Pending approval" }]}
          value={status} onChange={setStatus} placeholder="Status"
        />
        <div className="flex items-center gap-1">
          <input type="date" className={`${field} py-1.5 text-[11px]`} value={from} onChange={(e) => setFrom(e.target.value)} />
          <span className="text-[var(--text-tertiary)]">→</span>
          <input type="date" className={`${field} py-1.5 text-[11px]`} value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>

      <ErrorLine>{err}</ErrorLine>
      <ChangesBanner count={list.changes} onRefresh={list.refresh} />

      <div className="overflow-x-auto">
        <div className="min-w-[1060px]">
          <div className="grid items-center border-b border-[var(--border-card)] bg-[var(--surface-sunken)]" style={{ gridTemplateColumns: COLS }}>
            {["Day", "Kind", "Variant", "Qty", "Location", "Rate", "Status", "By", ""].map((h) => (
              <div key={h} className="px-2.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wider text-[var(--text-tertiary)]">{h}</div>
            ))}
          </div>
          {list.loading && !list.rows.length ? (
            <div className="space-y-1.5 py-3">{[0, 1, 2, 3].map((i) => <div key={i} className="h-8 animate-pulse rounded-lg bg-[var(--bg-input)]" />)}</div>
          ) : !list.rows.length ? (
            <Empty title="No movements" hint="Post an opening balance or a purchase to start the ledger." />
          ) : (
            list.rows.map((m) => {
              const pending = m.status === "pending";
              const signed = m.kind === "transfer" || m.kind === "adjustment" ? m.qty : (m.kind === "sales-out" || m.kind === "scrap-out" ? -m.qty : m.qty);
              return (
                <div key={m.id} className="grid items-center border-b border-[var(--border-card)] last:border-0" style={{ gridTemplateColumns: COLS }}>
                  <div className={`${cell} whitespace-nowrap`}>{m.day}</div>
                  <div className={`${cell} font-semibold ${kindClass(m.kind)}`}>{MOVEMENT_LABEL[m.kind] ?? m.kind}</div>
                  <div className={`${cell} min-w-0`}>
                    <div className="flex items-center gap-1.5"><span className="font-mono text-[10px] font-bold text-[var(--color-brand-indigo)]">{m.sku}</span></div>
                    <div className="truncate font-semibold text-[var(--text-primary)]">{m.productName}</div>
                    <div className="truncate text-[10px] text-[var(--text-tertiary)]">{m.specLabel || m.note || "—"}</div>
                  </div>
                  <div className="px-2.5 py-2 text-right text-[11px] font-bold tabular-nums text-[var(--text-primary)]">{trimNum(signed)} <span className="text-[10px] font-normal text-[var(--text-tertiary)]">{m.uom || ""}</span></div>
                  <div className={`${cell} whitespace-nowrap`}>{m.locationName || m.locationId}{m.toLocationId ? " → " + m.toLocationId : ""}</div>
                  <div className={`${cell} text-right tabular-nums`}>{m.rate ? trimNum(m.rate) : "—"}</div>
                  <div className="px-2.5 py-2">{pending ? <Pill tone="warning">pending</Pill> : <Pill tone="success">approved</Pill>}</div>
                  <div className={`${cell}`}>{m.createdBy || "—"}</div>
                  <div className="flex items-center justify-end gap-1 pr-2">
                    {pending && canEdit ? (
                      <>
                        <button type="button" className={iconBtn} title="Approve" disabled={busy === m.id} onClick={() => act(m.id, "approve")}><Check size={13} /></button>
                        <button type="button" className={iconBtn} title="Void pending" disabled={busy === m.id} onClick={() => setVoiding(m.id)}><Trash2 size={13} /></button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      <Pager page={list.page} limit={list.limit} total={list.total} totalPages={list.totalPages} onPage={list.setPage} noun="movements" />
      <ConfirmDialog
        open={!!voiding}
        title="Void this pending movement?"
        message="The row is deleted and never touches stock balances. Approved movements cannot be voided."
        confirmLabel="Void"
        busy={!!busy}
        onCancel={() => setVoiding(null)}
        onConfirm={() => voiding && act(voiding, "void")}
      />
    </div>
  );
}
