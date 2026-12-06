"use client";

// BusinessHistory — the read-only client history ledger, directly below
// Contact. A year rail selects the business year; every tracked category is one
// full-width row so a telecaller can scan accepted value and declines quickly.
// Opening a row expands its year-wise detail inline, immediately under that row
// (never in a centred popup). The column belongs to the KYP seed, not the edit
// form, so no inputs live here.
import { useEffect, useRef, useState } from "react";
import {
  Check, ChevronDown, History, Minus, X,
} from "lucide-react";
import {
  businessYears, categoryCards, categoryHistory, categoryLabel, formatBusinessValue,
  type BusinessHistory, type BusinessHistoryCard, type BusinessHistoryYearEntry,
} from "@/master-data/business-history";
import SectionCard from "./SectionCard";

const DETAIL_ID = "business-history-detail";

function ItemList({ items, tone }: { items: string[]; tone: "emerald" | "rose" }) {
  return (
    <ul className="mt-1.5 grid gap-1 sm:grid-cols-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2 text-[12px] leading-relaxed text-zinc-700 dark:text-zinc-300">
          <span className={`mt-1.5 h-1 w-1 shrink-0 rounded-full ${tone === "emerald" ? "bg-emerald-500" : "bg-rose-400"}`} />
          <span className="break-words">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function YearBlock({ entry, current }: { entry: BusinessHistoryYearEntry; current: boolean }) {
  return (
    <details open={current} className="group rounded-xl border border-zinc-200/90 bg-white dark:border-zinc-800 dark:bg-zinc-900/60">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          <ChevronDown className="h-3.5 w-3.5 text-zinc-400 transition-transform group-open:rotate-180" />
          <span className="text-[13px] font-bold text-zinc-900 dark:text-zinc-100">{entry.year}</span>
          {current ? (
            <span className="rounded-full bg-indigo-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-indigo-600 dark:text-indigo-300">Selected year</span>
          ) : null}
        </span>
        <span className="flex flex-wrap items-center gap-2 text-[11px]">
          {entry.accepted ? (
            <span className="font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">Accepted {formatBusinessValue(entry.accepted.valuePaise)}</span>
          ) : <span className="text-zinc-500 dark:text-zinc-400">No accepted value</span>}
          {entry.declined ? <span className="font-medium text-rose-600 dark:text-rose-400">Declined {entry.declined.items.length}</span> : null}
        </span>
      </summary>
      <div className="space-y-3 border-t border-zinc-100 px-3 py-3 dark:border-zinc-800">
        {entry.accepted ? (
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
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
            <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">
              Declined · {entry.declined.items.length} item{entry.declined.items.length === 1 ? "" : "s"}
            </p>
            <ItemList items={entry.declined.items} tone="rose" />
          </div>
        ) : null}
      </div>
    </details>
  );
}

function CategoryRow({ card }: { card: BusinessHistoryCard }) {
  return (
    <>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
        card.accepted
          ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
          : "bg-zinc-500/10 text-zinc-500 dark:text-zinc-400"
      }`}>
        {card.accepted ? <Check className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-semibold text-zinc-900 dark:text-zinc-100">{categoryLabel(card.category)}</span>
        <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {card.accepted ? (
            <>
              <span className="text-[9px] font-semibold uppercase tracking-wide text-emerald-600/80 dark:text-emerald-400/80">Accepted</span>
              <span className="text-[13px] font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{formatBusinessValue(card.accepted.valuePaise)}</span>
            </>
          ) : (
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">No accepted business</span>
          )}
          {card.declined ? (
            <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
              Declined · {card.declined.items.length} item{card.declined.items.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </span>
      </span>
    </>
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

  const acceptedTotal = cards.reduce((sum, card) => sum + (card.accepted?.valuePaise ?? 0), 0);
  const acceptedCategories = cards.filter((card) => card.accepted).length;
  const declineCount = cards.reduce((sum, card) => sum + (card.declined?.items.length ?? 0), 0);

  // The panel is inserted under its row, so bring it into view when opened.
  useEffect(() => {
    if (!openCategory) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    detailRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "nearest" });
  }, [openCategory]);

  const pickYear = (value: string) => {
    setYear(value);
    setOpen(null);
  };

  const action = years.length > 0 ? (
    <div
      role="group"
      aria-label="Business history year"
      className="flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-zinc-100/90 p-1 dark:bg-zinc-800/70"
    >
      {years.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === selected}
          onClick={() => pickYear(value)}
          className={`shrink-0 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
            value === selected
              ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-white"
              : "text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          }`}
        >
          {value}
        </button>
      ))}
    </div>
  ) : undefined;

  return (
    <SectionCard icon={History} tone="emerald" title="Business History" hint="Read-only KYP purchase and decline record" action={action} bodyClassName="sm:px-5">
      {history === undefined ? (
        <div className="space-y-2" aria-label="Loading business history">
          <div className="h-16 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />
          {[0, 1, 2].map((n) => <div key={n} className="h-12 animate-pulse rounded-xl bg-zinc-100 dark:bg-zinc-800" />)}
        </div>
      ) : years.length === 0 || !selected ? (
        <div className="flex items-start gap-3 rounded-xl border border-dashed border-zinc-200 px-3.5 py-3 dark:border-zinc-800">
          <History className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
          <div>
            <p className="text-[13px] font-medium text-zinc-700 dark:text-zinc-200">No purchase or decline history in the tracked categories.</p>
            <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">KYP history appears here when a tracked year is available.</p>
          </div>
        </div>
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">Accepted in {selected}</p>
              <p className={`mt-0.5 text-xl font-semibold tracking-tight tabular-nums ${acceptedTotal > 0 ? "text-emerald-700 dark:text-emerald-300" : "text-zinc-500 dark:text-zinc-400"}`}>
                {acceptedTotal > 0 ? formatBusinessValue(acceptedTotal) : "No accepted business"}
              </p>
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {acceptedCategories} accepted categor{acceptedCategories === 1 ? "y" : "ies"}
              {declineCount > 0 ? ` · ${declineCount} declined item${declineCount === 1 ? "" : "s"}` : ""}
            </p>
          </div>

          <div className="overflow-hidden rounded-xl border border-zinc-200/90 dark:border-zinc-800">
            {cards.map((card) => {
              const isOpen = openCategory === card.category;
              return (
                <div key={card.category} className="border-b border-zinc-100 last:border-b-0 dark:border-zinc-800/80">
                  <button
                    type="button"
                    onClick={() => setOpen(isOpen ? null : card.category)}
                    aria-expanded={isOpen}
                    aria-controls={`${DETAIL_ID}-${card.category}`}
                    className={`group flex w-full items-center gap-3 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 sm:px-3.5 ${
                      isOpen
                        ? "bg-indigo-50/60 dark:bg-indigo-950/20"
                        : card.accepted
                          ? "bg-emerald-50/30 hover:bg-emerald-50/70 dark:bg-emerald-950/10 dark:hover:bg-emerald-950/20"
                          : "bg-white hover:bg-zinc-50 dark:bg-zinc-900/30 dark:hover:bg-zinc-800/40"
                    }`}
                  >
                    <CategoryRow card={card} />
                    <ChevronDown className={`-ml-1 h-4 w-4 shrink-0 text-zinc-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                  </button>
                  {isOpen ? (
                    <div
                      ref={detailRef}
                      id={`${DETAIL_ID}-${card.category}`}
                      className="scroll-mt-4 border-t border-indigo-100/80 bg-indigo-50/35 px-3 py-3 dark:border-indigo-950/50 dark:bg-indigo-950/10 sm:px-3.5"
                    >
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">{categoryLabel(card.category)}</p>
                          <p className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">Accepted and declined business, year by year</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setOpen(null)}
                          aria-label="Close business history detail"
                          className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-white hover:text-zinc-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="space-y-2">
                        {categoryHistory(history, card.category).map((entry) => (
                          <YearBlock key={entry.year} entry={entry} current={entry.year === selected} />
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}
    </SectionCard>
  );
}