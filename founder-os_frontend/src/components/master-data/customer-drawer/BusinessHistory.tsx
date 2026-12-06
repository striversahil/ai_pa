"use client";

// BusinessHistory — the read-only client history section, directly below
// Contact. One year at a time: accepted categories carry their business value
// (green), declined-only categories stay muted grey. Clicking a card expands the
// category's full year-wise detail inline (selected year expanded, the rest togglable).
//
// It is deliberately outside the drawer's editing branch: the column is
// owned by the KYP history seed, never by the edit form. No inputs live here.
import { useEffect, useRef, useState } from "react";
import { ChevronRight, X } from "lucide-react";
import {
  businessYears, categoryCards, categoryHistory, categoryLabel, formatBusinessValue,
  type BusinessHistory, type BusinessHistoryCard, type BusinessHistoryYearEntry,
} from "@/master-data/business-history";
import { Chip, SectionTitle } from "../ui";

function ItemList({ items, tone }: { items: string[]; tone: "emerald" | "rose" }) {
  return (
    <ul className="mt-1.5 space-y-1">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-xs leading-relaxed text-zinc-700 dark:text-zinc-300">
          <span className={`mt-1.5 h-1 w-1 shrink-0 rounded-full ${tone === "emerald" ? "bg-emerald-500" : "bg-rose-400"}`} />
          <span className="break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function HistoryCard({
  card, selected, onClick,
}: { card: BusinessHistoryCard; selected: boolean; onClick: () => void }) {
  const accepted = card.accepted;
  const tone = accepted
    ? "border-emerald-200 bg-emerald-50/70 hover:border-emerald-300 hover:bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:hover:border-emerald-800"
    : "border-zinc-200 bg-zinc-50/70 hover:border-zinc-300 hover:bg-zinc-100/70 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:border-zinc-700";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={selected}
      aria-controls="business-history-detail"
      className={`group flex w-full items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${tone} ${
        selected ? "ring-2 ring-indigo-500/30 dark:ring-indigo-400/30" : ""
      }`}
    >
      <div className="min-w-0">
        <p className={`text-xs font-semibold ${accepted ? "text-emerald-950 dark:text-emerald-100" : "text-zinc-700 dark:text-zinc-200"}`}>
          {categoryLabel(card.category)}
        </p>
        <div className="mt-1 space-y-0.5">
          {accepted ? (
            <p className="flex flex-wrap items-baseline gap-x-1.5">
              <span className="text-[9px] font-semibold uppercase tracking-wide text-emerald-600/80 dark:text-emerald-400/80">Accepted</span>
              <span className="text-sm font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{formatBusinessValue(accepted.valuePaise)}</span>
            </p>
          ) : (
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">No accepted business</p>
          )}
          {card.declined ? (
            <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              Declined · {card.declined.items.length} item{card.declined.items.length === 1 ? "" : "s"}
            </p>
          ) : null}
        </div>
      </div>
      <ChevronRight className={`mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform dark:text-zinc-500 ${selected ? "rotate-90" : "group-hover:translate-x-0.5"}`} />
    </button>
  );
}

function YearBlock({ entry, current }: { entry: BusinessHistoryYearEntry; current: boolean }) {
  return (
    <details open={current} className="group rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900/40">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <ChevronRight className="h-3.5 w-3.5 text-zinc-400 transition-transform group-open:rotate-90" />
          <span className="text-sm font-bold text-zinc-900 dark:text-zinc-100">{entry.year}</span>
          {current ? <span className="rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">Selected</span> : null}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-[11px]">
          {entry.accepted ? (
            <span className="font-semibold text-emerald-700 dark:text-emerald-300">Accepted {formatBusinessValue(entry.accepted.valuePaise)}</span>
          ) : <span className="text-zinc-500 dark:text-zinc-400">No accepted value</span>}
          {entry.declined ? <span className="font-medium text-rose-600 dark:text-rose-400">Declined {entry.declined.items.length}</span> : null}
        </span>
      </summary>
      <div className="space-y-3 border-t border-zinc-100 px-3 py-3 dark:border-zinc-800">
        {entry.accepted ? (
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
              Accepted · {formatBusinessValue(entry.accepted.valuePaise)}
            </p>
            {entry.accepted.items.length > 0 ? (
              <ItemList items={entry.accepted.items} tone="emerald" />
            ) : (
              <p className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">Value on record; the source carried no item lines.</p>
            )}
          </div>
        ) : null}
        {entry.declined ? (
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">
              Declined · {entry.declined.items.length} item{entry.declined.items.length === 1 ? "" : "s"}
            </p>
            <ItemList items={entry.declined.items} tone="rose" />
          </div>
        ) : null}
      </div>
    </details>
  );
}

export default function BusinessHistorySection({ history }: { history?: BusinessHistory | null }) {
  const years = businessYears(history);
  const [year, setYear] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const detailRef = useRef<HTMLDivElement | null>(null);
  const selected = year && years.includes(year) ? year : (years[0] ?? "");
  const cards = categoryCards(history, selected);
  const openCategory = open && categoryHistory(history, open).length > 0 ? open : null;

  // The detail is inline, so bring it into view when it opens — especially on
  // a long card grid where it would otherwise appear below the fold.
  useEffect(() => {
    if (!openCategory) return;
    detailRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [openCategory]);

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900/60">
      <SectionTitle hint="Read-only">Business History</SectionTitle>

      {history === undefined ? (
        <div className="space-y-2" aria-label="Loading business history">
          <div className="h-7 w-44 animate-pulse rounded-full bg-zinc-100 dark:bg-zinc-800" />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {[0, 1, 2].map((n) => <div key={n} className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />)}
          </div>
        </div>
      ) : years.length === 0 || !selected ? (
        <p className="rounded-xl border border-dashed border-zinc-200 px-3 py-2.5 text-xs text-zinc-400 dark:border-zinc-800 dark:text-zinc-500">
          No purchase or decline history in the tracked categories.
        </p>
      ) : (
        <>
          <div className="-mx-1 mb-3 flex gap-1.5 overflow-x-auto px-1 pb-1">
            {years.map((value) => (
              <span key={value} className="shrink-0">
                <Chip active={value === selected} onClick={() => setYear(value)}>{value}</Chip>
              </span>
            ))}
          </div>
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {cards.map((card) => (
              <HistoryCard
                key={card.category}
                card={card}
                selected={openCategory === card.category}
                onClick={() => setOpen(openCategory === card.category ? null : card.category)}
              />
            ))}
          </div>

          {openCategory ? (
            <div
              ref={detailRef}
              id="business-history-detail"
              className="mt-3 scroll-mt-3 overflow-hidden rounded-xl border border-zinc-200 bg-zinc-50/70 dark:border-zinc-800 dark:bg-zinc-900/50"
            >
              <div className="flex items-start justify-between gap-3 border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
                <div className="min-w-0">
                  <p className="text-xs font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">{categoryLabel(openCategory)}</p>
                  <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Accepted and declined business, year by year</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(null)}
                  aria-label="Close business history detail"
                  className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-2 p-2.5">
                {categoryHistory(history, openCategory).map((entry) => (
                  <YearBlock key={entry.year} entry={entry} current={entry.year === selected} />
                ))}
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
