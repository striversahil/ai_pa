"use client";

// QuotationDocument — the full quotation rendered on screen, from the SAME
// QuoteDocument the PDF is drawn from (core-quote/document.ts) — so the agent
// reads exactly what the client downloads. Pure props, no fetch.
import React from "react";
import { money, type QuoteDocument } from "@/core-quote/document";

export default function QuotationDocument({ doc }: { doc: QuoteDocument }) {
  const c = doc.columns;
  return (
    <article className="rounded-xl border border-[var(--border-card)] bg-white p-6 text-[12px] leading-relaxed text-slate-900 shadow-sm">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="flex items-start gap-3">
          {doc.logoUrl ? <img src={doc.logoUrl} alt="" className="h-12 w-12 object-contain" /> : null}
          <div>
            <h2 className="text-base font-bold text-[#0f3456]">{doc.companyName}</h2>
            {doc.companyBlock ? <p className="whitespace-pre-line text-[11px] text-slate-500">{doc.companyBlock}</p> : null}
            {doc.gstin ? <p className="text-[11px] text-slate-500">GSTIN: {doc.gstin}</p> : null}
          </div>
        </div>
        <div className="text-right">
          <p className="text-sm font-bold tracking-wide">{doc.title}</p>
          <dl className="mt-1 space-y-0.5 text-[11px]">
            {doc.meta.map((m) => (
              <div key={m.label} className="flex justify-end gap-2"><dt className="text-slate-500">{m.label}:</dt><dd className="font-medium">{m.value}</dd></div>
            ))}
          </dl>
        </div>
      </header>

      <section className="py-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">To</p>
        {doc.billTo.map((l, i) => <p key={i} className={i === 0 ? "font-semibold" : "text-slate-600"}>{l}</p>)}
      </section>

      <table className="w-full border-collapse">
        <thead>
          <tr className="bg-slate-100 text-left text-[11px]">
            <th className="px-2 py-1.5">{c.no}</th>
            <th className="px-2 py-1.5">{c.name}</th>
            <th className="px-2 py-1.5 text-right">{c.rate} (INR)</th>
            <th className="px-2 py-1.5 text-right">{c.qty}</th>
            <th className="px-2 py-1.5 text-right">{c.gst}</th>
            <th className="px-2 py-1.5 text-right">{c.amount} (INR)</th>
          </tr>
        </thead>
        <tbody>
          {doc.rows.map((r) => (
            <tr key={r.no} className="border-b border-slate-200 align-top">
              <td className="px-2 py-1.5">{r.no}</td>
              <td className="px-2 py-1.5">
                <p className="font-medium">{r.name}</p>
                {r.description ? <p className="whitespace-pre-line text-[10.5px] text-slate-500">{r.description}</p> : null}
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{money(r.rate)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.qty}{r.unit ? ` ${r.unit}` : ""}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{r.gstPct}%</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{money(r.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto mt-3 w-full max-w-xs space-y-1 text-[11.5px]">
        <div className="flex justify-between"><dt className="text-slate-500">{doc.gstMode === "inclusive" ? "Taxable value" : "Sub total"}</dt><dd className="tabular-nums">{money(doc.subTotal)}</dd></div>
        {doc.slabs.map((s) => (
          <div key={s.pct} className="flex justify-between"><dt className="text-slate-500">GST @ {s.pct}% on {money(s.taxable)}</dt><dd className="tabular-nums">{money(s.gst)}</dd></div>
        ))}
        <div className="flex justify-between border-t border-slate-300 pt-1 text-sm font-bold"><dt>Total (INR)</dt><dd className="tabular-nums">{money(doc.total)}</dd></div>
      </dl>

      {doc.terms.length ? (
        <section className="mt-4">
          <p className="text-[11px] font-bold">Terms</p>
          <ul className="list-disc pl-4 text-[11px] text-slate-600">{doc.terms.map((t, i) => <li key={i}>{t}</li>)}</ul>
        </section>
      ) : null}
      {doc.bankDetails ? (
        <section className="mt-3">
          <p className="text-[11px] font-bold">Bank details</p>
          <p className="whitespace-pre-line text-[11px] text-slate-600">{doc.bankDetails}</p>
        </section>
      ) : null}
      {doc.footer ? <p className="mt-5 text-center text-[11px] text-slate-500">{doc.footer}</p> : null}
    </article>
  );
}
