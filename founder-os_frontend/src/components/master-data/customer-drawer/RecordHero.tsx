"use client";

import {
  Check, Copy, Hash, Mail, MapPin, PhoneCall, ShieldCheck,
} from "lucide-react";
import type { MasterCustomer, MasterCustomerDetail } from "@/master-data/types";
import { formatPhone, initials, telHref } from "@/master-data/normalize";

export type CopyState = "idle" | "copied" | "error";

function StatusPill({ status }: { status: string }) {
  const inactive = status.toLowerCase() === "inactive";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
      inactive
        ? "bg-zinc-500/10 text-zinc-600 dark:text-zinc-300"
        : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
    }`}>
      <span className={`h-1.5 w-1.5 rounded-full ${inactive ? "bg-zinc-400" : "bg-emerald-500"}`} />
      {inactive ? "Inactive" : "Active"}
    </span>
  );
}

/** The always-visible identity and calling surface of a client record. */
export default function RecordHero({
  shown, titleId, copyState, onCopyPhone,
}: {
  shown: MasterCustomer & Partial<MasterCustomerDetail>;
  titleId: string;
  copyState: CopyState;
  onCopyPhone: (phone: string) => void;
}) {
  const name = shown.company || shown.name;
  const types = Array.isArray(shown.customerTypes) && shown.customerTypes.length > 0
    ? shown.customerTypes
    : (shown.typeBase ? [shown.typeBase] : []);
  const location = [shown.city, shown.state, shown.zone].filter(Boolean).join(" · ");
  const primaryPhone = shown.phones[0] ?? "";
  const email = shown.emails[0] ?? "";

  return (
    <div className="min-w-0">
      <div className="flex items-start gap-3">
        <span
          aria-hidden
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-600 to-violet-500 text-sm font-extrabold tracking-wide text-white shadow-sm ring-1 ring-black/5 sm:h-14 sm:w-14"
        >
          {initials(name)}
        </span>
        <div className="min-w-0 flex-1 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusPill status={shown.status} />
            <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900/[0.04] px-2 py-1 text-[10px] font-medium text-zinc-500 dark:bg-white/[0.06] dark:text-zinc-400">
              <ShieldCheck className="h-3 w-3" /> Customer record
            </span>
          </div>
          <h2 id={titleId} className="mt-1.5 break-words text-xl font-semibold tracking-tight text-zinc-950 dark:text-white sm:text-2xl">
            {name}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin className="h-3 w-3 shrink-0" />
              <span className="truncate">{location || "Location not on file"}</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Hash className="h-3 w-3 shrink-0" /> {shown.zohoCustomerId.startsWith("MANUAL-") ? "Customer ID" : "Zoho"} {shown.zohoCustomerId}
            </span>
          </div>
          {types.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {types.map((type) => (
                <span key={type} className="rounded-full border border-indigo-200/70 bg-indigo-50/70 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300">
                  {type}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-indigo-100/80 pt-3 dark:border-indigo-950/40">
        {primaryPhone ? (
          <>
            <a
              href={telHref(primaryPhone)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-emerald-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              aria-label={`Call ${formatPhone(primaryPhone)}`}
            >
              <PhoneCall className="h-4 w-4" />
              Call {formatPhone(primaryPhone)}
            </a>
            <button
              type="button"
              onClick={() => onCopyPhone(primaryPhone)}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
              aria-label="Copy primary phone number"
              title="Copy primary phone number"
            >
              {copyState === "copied" ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copyState === "copied" ? "Copied" : copyState === "error" ? "Copy failed" : "Copy"}
            </button>
          </>
        ) : (
          <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-dashed border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-500 dark:border-zinc-700 dark:text-zinc-400">
            <PhoneCall className="h-4 w-4" /> No phone number on file
          </span>
        )}
        {email && (
          <a
            href={`mailto:${email}`}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-zinc-200 bg-white/80 px-3 py-2 text-xs font-semibold text-zinc-600 transition-colors hover:border-zinc-300 hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 dark:border-zinc-700 dark:bg-zinc-900/60 dark:text-zinc-300 dark:hover:bg-zinc-800"
            title={email}
          >
            <Mail className="h-3.5 w-3.5" /> Email
          </a>
        )}
        <span className="ml-auto hidden text-[11px] text-zinc-500 dark:text-zinc-400 sm:block">
          {shown.contact ? <>Ask for <strong className="font-semibold text-zinc-700 dark:text-zinc-200">{shown.contact}</strong></> : "No contact person on file"}
        </span>
      </div>
    </div>
  );
}
