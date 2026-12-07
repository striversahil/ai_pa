"use client";

// CustomerCallLog — the "Call log" button inside a Customer Master account.
// Opens a thread of every dialer / phone call to this customer, newest first:
// which number was dialed and whose it is (contact person · designation), the
// disposition, talk time, the agent's remarks and any callback, plus the
// contact persons themselves. One row per tried number, so a lead worked on
// three numbers shows three entries. Data: GET /api/dialer/customers/:id/calls.
import { useState } from "react";
import { ChevronDown, MessageSquareText, Phone, PhoneCall, PhoneMissed, User } from "lucide-react";
import { useLiveQuery } from "@/hooks/useLiveData";
import { fmtIstDateTime, relAgo } from "@/lib/format";
import { DIALER_EVENTS, dialerApi, fmtDuration, type ThreadCall } from "@/telecalling/dialer";

type PurposeFilter = "all" | "lead" | "payment";

const PURPOSE_TABS: { key: PurposeFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "lead", label: "Lead log" },
  { key: "payment", label: "Payment log" },
];

function tone(c: ThreadCall): string {
  if (c.connected) return "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400";
  if (!c.disposition) return "bg-zinc-500/10 text-zinc-600 dark:text-zinc-400";
  return "bg-amber-500/10 text-amber-700 dark:text-amber-400";
}

function CallEntry({ c }: { c: ThreadCall }) {
  const label = c.dispositionLabel || (c.origin === "phone" ? "Phone dialer" : c.status.toLowerCase());
  const who = [c.contactName, c.designation].filter(Boolean).join(" · ");
  return (
    <li className="relative pl-6">
      <span className={`absolute -left-2 top-1 flex h-4 w-4 items-center justify-center rounded-full ${c.connected ? "bg-emerald-500" : "bg-zinc-300 dark:bg-zinc-600"}`}>
        {c.connected ? <PhoneCall className="h-2.5 w-2.5 text-white" /> : <PhoneMissed className="h-2.5 w-2.5 text-white" />}
      </span>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${tone(c)}`}>{label}</span>
        {c.purpose === "payment" && (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">Payment</span>
        )}
        <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">{fmtIstDateTime(c.at)}</span>
        <span className="text-[10px] text-zinc-400">{relAgo(c.at)}</span>
      </div>
      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-600 dark:text-zinc-400">
        <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{c.number || "—"}</span>
        {who && <span className="inline-flex items-center gap-1"><User className="h-3 w-3" />{who}</span>}
        <span>{c.durationSec > 0 ? `talk ${fmtDuration(c.durationSec)}` : "no talk time"}</span>
        {c.agentName && <span>by {c.agentName}</span>}
        {c.manual && <span className="rounded bg-zinc-500/10 px-1">manual</span>}
        {c.autoSaved && <span className="rounded bg-zinc-500/10 px-1">auto-saved</span>}
      </p>
      {c.remarks && (
        <p className="mt-1.5 whitespace-pre-line break-words rounded-xl rounded-tl-sm border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
          {c.remarks}
        </p>
      )}
      {c.callbackAt && <p className="mt-1 text-[11px] text-indigo-600 dark:text-indigo-400">Callback {fmtIstDateTime(c.callbackAt)}</p>}
    </li>
  );
}

export default function CustomerCallLog({ customerId, defaultOpen = false }: { customerId: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const [filter, setFilter] = useState<PurposeFilter>("all");
  const q = useLiveQuery(() => dialerApi.customerCalls(customerId), { events: DIALER_EVENTS, deps: [customerId] });
  if (q.error && !q.data) return null; // no telecalling / master access: nothing to show
  const all = q.data?.calls ?? [];
  const contacts = q.data?.contacts ?? [];
  const calls = filter === "all" ? all : all.filter((c) => (c.purpose === "payment" ? "payment" : "lead") === filter);
  const connected = calls.filter((c) => c.connected).length;
  const payments = all.filter((c) => c.purpose === "payment").length;

  return (
    <section className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] dark:border-zinc-800 dark:bg-zinc-900/50">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-zinc-50/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/40 dark:hover:bg-zinc-800/40 sm:px-5"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <MessageSquareText className="h-4 w-4" />
          </span>
          <span className="min-w-0">
            <span className="block text-[13px] font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
              Call log {q.loading ? "" : `(${calls.length})`}
            </span>
            <span className="mt-0.5 block text-[11px] text-zinc-500 dark:text-zinc-400">
              {q.loading ? "Loading conversation history…" : calls.length ? `${connected} connected · last ${relAgo(calls[0].at)}` : "No dialer or phone calls yet"}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {open ? "Hide" : "Open"}
          <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>

      {open && (
        <div className="space-y-3 border-t border-zinc-100 px-4 py-3.5 dark:border-zinc-800/80 sm:px-5">
          {/* Lead log vs Payment log: payment rows are the auto dialer's follow-up window calls. */}
          <div className="flex flex-wrap items-center gap-1.5">
            {PURPOSE_TABS.map((t) => {
              const n = t.key === "all" ? all.length : t.key === "payment" ? payments : all.length - payments;
              const on = filter === t.key;
              return (
                <button key={t.key} type="button" onClick={() => setFilter(t.key)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${on ? "bg-indigo-600 text-white" : "border border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"}`}>
                  {t.label} ({n})
                </button>
              );
            })}
          </div>
          {contacts.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {contacts.map((p, i) => (
                <div key={i} className="rounded-xl border border-zinc-200 px-2.5 py-1.5 text-[11px] dark:border-zinc-800">
                  <p className="font-semibold text-zinc-800 dark:text-zinc-100">
                    {p.name || (i === 0 ? "Primary contact" : "Contact")}
                    {p.designation && <span className="font-normal text-zinc-500"> · {p.designation}</span>}
                  </p>
                  <p className="text-zinc-500">{p.phones.join(", ")}</p>
                </div>
              ))}
            </div>
          )}
          {calls.length === 0 ? (
            <p className="text-[11px] text-zinc-500">
              {filter === "all" ? "No dialer or phone calls to this customer yet." : `No ${filter === "payment" ? "payment follow-up" : "lead"} calls yet.`}
            </p>
          ) : (
            <ol className="max-h-[28rem] space-y-4 overflow-y-auto border-l border-zinc-200 pl-0 pr-1 dark:border-zinc-800">
              {calls.map((c) => <CallEntry key={c.id} c={c} />)}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}