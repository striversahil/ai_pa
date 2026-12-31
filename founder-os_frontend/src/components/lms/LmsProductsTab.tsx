"use client";

// LmsProductsTab.tsx — product knowledge library inside the academy.
// Reuses the existing Sales → Products encyclopedia unchanged.
import React from 'react';
import SalesProductsTab from '@/components/sales-products/SalesProductsTab';
import { Package } from 'lucide-react';

export default function LmsProductsTab() {
  return (
    <div className="space-y-3">
      <div className="lms-surface flex flex-wrap items-center gap-3 rounded-3xl px-4 py-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--lms-glow)] text-[var(--lms-accent)]">
          <Package size={18} />
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-black tracking-tight">Product knowledge library</h3>
          <p className="text-[11px] text-[var(--lms-muted)]">Specs, required-by-type values, media attachments and order sheets — the live Product Line catalogue.</p>
        </div>
      </div>
      <div className="rounded-3xl border border-[var(--lms-line)] bg-[var(--lms-bg-2)]/55 p-3">
        <SalesProductsTab />
      </div>
    </div>
  );
}
