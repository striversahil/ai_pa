"use client";

// PendingQueries — the queries in ONE review stage, item-wise (founder ask
// 2026-12-17). Management could not tell what was pending: the old strip was
// a flat inbox whose only way to see the item was an "Open enquiry" button.
// Now each ITEM with a query is one minimized pending row; opening it shows
// the item's purchase price / quoted rate and the conversation inline, so the
// desk answers in place — the same way the Fix spec / Rates awaiting cards
// work. Pure display: the caller owns the data and the write verbs.
import React, { useMemo, useState } from "react";
import type { Enquiry, EnquiryItem, EnquiryItemRate } from "@/types";
import type { DeskInbox } from "@/enquiry-threads/useThreads";
import { CATEGORY_LABEL, isMyTurn, type EnquiryThread } from "@/enquiry-threads/types";
import { inr } from "@/lib/format";
import ThreadCard from "@/components/enquiry-threads/ThreadCard";

interface Group { key: string; enquiryId: string; itemIndex: number; threads: EnquiryThread[]; mine: boolean; updatedAt: string }

function groupByItem(threads: EnquiryThread[]): Group[] {
  const byKey = new Map<string, Group>();
  for (const t of threads) {
    const key = `${t.enquiryId}:${t.itemIndex}`;
    const g = byKey.get(key) ?? { key, enquiryId: t.enquiryId, itemIndex: t.itemIndex, threads: [], mine: false, updatedAt: "" };
    g.threads.push(t);
    g.mine = g.mine || isMyTurn(t, "management");
    if (t.updatedAt > g.updatedAt) g.updatedAt = t.updatedAt;
    byKey.set(key, g);
  }
  // Waiting on management first, then newest activity.
  return [...byKey.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || b.updatedAt.localeCompare(a.updatedAt));
}

/** The decided quote, else the cheapest one procurement logged. */
function purchaseQuote(it: EnquiryItem): { q: EnquiryItemRate; decided: boolean } | null {
  const rates = (it.rates ?? []).filter((r) => Number(r.rate) > 0);
  if (rates.length === 0) return null;
  const all = it.rates ?? [];
  const idx = it.selectedRateIdx;
  const byIdx = idx != null && Number(all[idx]?.rate) > 0 ? all[idx] : undefined;
  const chosen = byIdx ?? (it.selectedVendor ? rates.find((r) => r.vendor === it.selectedVendor) : undefined);
  if (chosen) return { q: chosen, decided: true };
  return { q: rates.reduce((a, b) => (b.rate < a.rate ? b : a)), decided: false };
}

/** Item facts management needs to answer: spec, qty, purchase vs quoted. */
function ItemFacts({ it }: { it: EnquiryItem }) {
  const pq = purchaseQuote(it);
  const quoted = Number(it.finalRate) > 0 ? Number(it.finalRate) : null;
  const unit = it.rateUnit || pq?.q.size || "";
  const quotes = (it.rates ?? []).filter((r) => Number(r.rate) > 0);
  return (
    <div className="space-y-2 rounded-xl border border-[var(--border-card)] bg-[var(--bg-input)]/40 p-3">
      <p className="text-[11px] text-[var(--text-secondary)]">
        <b className="text-[var(--text-primary)]">Qty {it.qty || "—"}</b>
        {it.spec ? <> · {it.spec}</> : null}
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        <Fact label={pq?.decided ? "Purchase price (chosen)" : "Purchase price (lowest quote)"}
          value={pq ? inr(pq.q.rate) : "No vendor quote yet"}
          sub={pq ? [pq.q.vendor, pq.q.size, pq.q.discountPercent ? `${pq.q.discountPercent}% vendor discount` : ""].filter(Boolean).join(" · ") : undefined} />
        <Fact label="Quoted to sales" value={quoted ? inr(quoted) : "Not decided yet"} strong
          sub={quoted ? [unit && `per ${unit}`, it.finalDiscountPercent ? `${it.finalDiscountPercent}% discount` : ""].filter(Boolean).join(" · ") || undefined : undefined} />
        <Fact label="Markup" value={it.markup != null && quoted ? `${it.markup}%` : "—"}
          sub={pq && quoted ? `${inr(quoted - pq.q.rate)} over purchase` : undefined} />
      </div>
      {quotes.length > 1 && (
        <p className="text-[10px] text-[var(--text-tertiary)]">
          All quotes: {quotes.map((r) => `${r.vendor} ${inr(r.rate)}${r.size ? ` (${r.size})` : ""}`).join(" · ")}
        </p>
      )}
    </div>
  );
}

function Fact({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) {
  return (
    <div className="rounded-lg bg-[var(--bg-card)] px-2.5 py-2">
      <p className="text-[9px] font-extrabold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</p>
      <p className={`text-sm font-extrabold ${strong ? "text-indigo-600 dark:text-indigo-400" : "text-[var(--text-primary)]"}`}>{value}</p>
      {sub && <p className="text-[10px] text-[var(--text-secondary)]">{sub}</p>}
    </div>
  );
}

function PendingRow({ g, enquiry, inbox }: { g: Group; enquiry?: Enquiry; inbox: DeskInbox }) {
  const [open, setOpen] = useState(false);
  const it = enquiry?.items?.[g.itemIndex];
  const t0 = g.threads[0];
  const label = t0.enquiryLabel || enquiry?.estNumber || enquiry?.clientCompany || "Enquiry";
  const cats = [...new Set(g.threads.map((t) => t.category).filter(Boolean))] as string[];
  const resolved = g.threads.every((t) => t.status === "resolved");
  return (
    <article className={`rounded-xl border bg-[var(--bg-card)] ${g.mine && !resolved ? "border-indigo-500/45" : "border-[var(--border-card)]"}`}>
      <button type="button" onClick={() => setOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-3 py-2.5 text-left">
        <span className="min-w-0">
          <span className="block truncate text-xs font-bold text-[var(--text-primary)]">
            <span className="text-indigo-600 dark:text-indigo-400">{label}</span>
            {enquiry?.clientCompany && label !== enquiry.clientCompany ? <span className="text-[var(--text-secondary)]"> · {enquiry.clientCompany}</span> : null}
            {" · "}Item {g.itemIndex + 1} — {it?.name || t0.itemName || "item"}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10px] text-[var(--text-secondary)]">
            {cats.map((c) => (
              <span key={c} className="rounded border border-[var(--border-card)] px-1.5 py-0.5 font-extrabold uppercase tracking-wide">{(CATEGORY_LABEL as any)[c] ?? c}</span>
            ))}
            <span>{g.threads.length} quer{g.threads.length === 1 ? "y" : "ies"}</span>
            {it && Number(it.finalRate) > 0 && <span>· quoted {inr(Number(it.finalRate))}</span>}
          </span>
        </span>
        <span className="flex flex-shrink-0 items-center gap-2">
          {resolved ? <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400">Resolved</span>
            : g.mine ? <span className="rounded-full bg-indigo-500 px-2 py-0.5 text-[10px] font-extrabold text-white">Your reply</span>
            : <span className="rounded-full bg-[var(--bg-input)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--text-secondary)]">Waiting on other desk</span>}
          <span className="text-[11px] font-bold text-[var(--text-secondary)]">{open ? "▾" : "▸"}</span>
        </span>
      </button>
      {open && (
        <div className="space-y-2 border-t border-[var(--border-card)] px-3 py-3">
          {it ? <ItemFacts it={it} /> : <p className="text-[11px] text-[var(--text-tertiary)]">Item details are not loaded for this enquiry.</p>}
          {g.threads.map((t) => (
            <ThreadCard key={t.id} thread={t} desk="management" showItem={false} defaultOpen
              onReply={(x, a) => inbox.act.reply(t.id, x, a)} onResolve={() => inbox.act.resolve(t.id)} onReopen={() => inbox.act.reopen(t.id)} />
          ))}
        </div>
      )}
    </article>
  );
}

export default function PendingQueries({ inbox, enquiries }: { inbox: DeskInbox; enquiries: Map<string, Enquiry> }) {
  const [showResolved, setShowResolved] = useState(false);
  const open = useMemo(() => groupByItem(inbox.open), [inbox.open]);
  const resolved = useMemo(() => groupByItem(inbox.resolved), [inbox.resolved]);
  const mine = open.filter((g) => g.mine).length;
  if (open.length === 0 && resolved.length === 0) return null;
  return (
    <section className="space-y-2 rounded-2xl border border-[var(--border-card)] bg-[var(--bg-card)] p-3">
      <p className="text-xs font-extrabold text-[var(--text-primary)]">
        Items with queries
        <span className="ml-2 rounded-full bg-[var(--bg-input)] px-2 py-0.5 text-[10px] text-[var(--text-secondary)]">{open.length}</span>
        {mine > 0 && <span className="ml-1 rounded-full bg-indigo-500/15 px-2 py-0.5 text-[10px] text-indigo-600 dark:text-indigo-400">{mine} waiting on you</span>}
      </p>
      {open.length === 0 && <p className="text-[11px] text-[var(--text-tertiary)]">No open queries in this stage.</p>}
      {open.map((g) => <PendingRow key={g.key} g={g} enquiry={enquiries.get(g.enquiryId)} inbox={inbox} />)}
      {resolved.length > 0 && (
        <button type="button" onClick={() => setShowResolved((v) => !v)}
          className="cursor-pointer border-0 bg-transparent p-0 text-[11px] font-bold text-[var(--text-secondary)] hover:text-[var(--text-primary)]">
          {showResolved ? "▾ Hide" : "▸ Show"} resolved ({resolved.length})
        </button>
      )}
      {showResolved && resolved.map((g) => <PendingRow key={g.key} g={g} enquiry={enquiries.get(g.enquiryId)} inbox={inbox} />)}
    </section>
  );
}
