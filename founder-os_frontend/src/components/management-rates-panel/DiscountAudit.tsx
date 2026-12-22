"use client";

// DiscountAudit — decided lines whose selected quote carried a vendor discount
// but the decision recorded no customer discount (founder report 2026-12-22:
// a 31% vendor discount vanished from the decided rate). Management reviews
// each line and either applies (records the customer %) or skips it.
// The list lives above the Review Queue stages; the server owns the query.
import React, { useState } from "react";
import { useLiveDashboard } from "@/hooks/useLiveData";
import { fmtINR } from "@/enquiry/pricing";

interface Row {
  enquiryId: string;
  estNumber: string;
  enquiryNumber: string;
  dailyNo: number | null;
  clientCompany: string;
  itemIndex: number;
  itemName: string;
  qty: string;
  vendor: string;
  vendorRate: number;
  vendorDiscount: number;
  finalRate: number;
}

const label = (r: Row) =>
  r.estNumber || r.enquiryNumber || (r.dailyNo != null ? `Enquiry No ${r.dailyNo}` : "Enquiry");

export default function DiscountAudit({ onChanged }: { onChanged?: () => void }) {
  const audit = useLiveDashboard<{ rows: Row[] }>(async () => {
    const res = await fetch("/api/enquiries/discount-audit", { cache: "no-store" });
    if (!res.ok) throw new Error(`Load failed (HTTP ${res.status})`);
    return res.json();
  }, { events: ["enquiries"], pollMs: 60000 });
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const rows = audit.data?.rows ?? [];
  if (!rows.length) return null;

  const act = async (r: Row, action: "apply" | "skip") => {
    const key = `${r.enquiryId}:${r.itemIndex}:${action}`;
    setBusy(key);
    setErr(null);
    try {
      const res = await fetch(`/api/enquiries/${encodeURIComponent(r.enquiryId)}/discount-repair`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ itemIndex: r.itemIndex, action, discount: r.vendorDiscount }),
      });
      if (!res.ok) {
        const j = await res.json().catch(() => null);
        throw new Error(String((j as any)?.error || `Failed (${res.status})`));
      }
      await audit.refresh();
      onChanged?.();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-amber-500/40 bg-amber-500/[0.06] p-3">
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left bg-transparent border-0 cursor-pointer p-0">
        <span className="text-xs font-extrabold text-amber-700 dark:text-amber-400">
          ⚠ Discount review — {rows.length} decided line{rows.length === 1 ? "" : "s"} without a recorded customer discount
        </span>
        <span className="text-[10px] font-bold text-[var(--text-tertiary)]">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <p className="text-[11px] text-[var(--text-secondary)]">
            The selected quote carried a vendor discount, but the decision saved no customer discount — the quotation to the client shows no discount. Apply the vendor % or skip (quote without it).
          </p>
          {err && <p className="text-[11px] font-bold text-rose-500">{err}</p>}
          <ul className="space-y-1.5">
            {rows.map((r) => {
              const keyBase = `${r.enquiryId}:${r.itemIndex}`;
              return (
                <li key={keyBase} className="rounded-xl border border-[var(--border-card)] bg-[var(--bg-card)] p-2.5 text-[11px]">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-extrabold text-[var(--color-brand-indigo)]">{label(r)}</span>
                    {r.clientCompany && <span className="font-semibold text-[var(--text-primary)]">{r.clientCompany}</span>}
                    <span className="text-[var(--text-secondary)]">Item {r.itemIndex + 1}{r.itemName ? ` — ${r.itemName}` : ""}{r.qty ? ` · ${r.qty}` : ""}</span>
                  </div>
                  <div className="mt-1 flex flex-col gap-2 text-[var(--text-secondary)] sm:flex-row sm:flex-wrap sm:items-center">
                    <span className="font-mono">₹{r.vendorRate.toLocaleString("en-IN")} → {fmtINR(r.finalRate)}</span>
                    <span className="w-fit rounded-full border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">{r.vendorDiscount}% vendor off</span>
                    <button type="button" disabled={!!busy} onClick={() => { void act(r, "apply"); }}
                      className="min-h-11 w-full rounded-lg border-0 bg-indigo-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-indigo-500 disabled:opacity-50 cursor-pointer sm:min-h-0 sm:w-auto">
                      {busy === `${keyBase}:apply` ? "Applying…" : `Apply ${r.vendorDiscount}% to customer`}
                    </button>
                    <button type="button" disabled={!!busy} onClick={() => { void act(r, "skip"); }}
                      className="min-h-11 w-full rounded-lg border border-[var(--border-card)] bg-transparent px-2.5 py-1.5 text-[11px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-input)] disabled:opacity-50 cursor-pointer sm:min-h-0 sm:w-auto">
                      {busy === `${keyBase}:skip` ? "Skipping…" : "Skip"}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
