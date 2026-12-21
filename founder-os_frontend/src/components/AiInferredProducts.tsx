"use client";

import React, { useState } from "react";

export interface AiInferredProduct {
  id: string;
  name: string;
  category: string;
}

interface AiInferredProductsProps {
  candidates: AiInferredProduct[];
  /** productId to classify; null = keep the item unclassified. */
  onPick: (productId: string | null) => Promise<void> | void;
}

/** Sales picker for an ambiguous item: the AI resolver's validated inferred
 *  products (aliases are hints only; no heuristic matching). The agent picks
 *  one — which re-runs the live required-spec AI check — or explicitly keeps
 *  the item unclassified. Completely unrelated items carry no candidates and
 *  never see this picker. */
export default function AiInferredProducts({ candidates, onPick }: AiInferredProductsProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const list = Array.isArray(candidates) ? candidates.filter((c) => c && c.id && c.name) : [];
  if (list.length === 0) return null;

  const pick = async (productId: string | null) => {
    if (busy) return;
    setErr(null);
    setBusy(productId ?? "__unclassified__");
    try {
      await onPick(productId);
    } catch (e: any) {
      setErr(String(e?.message ?? e ?? "Could not save classification"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-2 rounded-xl border border-indigo-500/30 bg-indigo-500/5 p-2.5 space-y-2">
      <div>
        <p className="text-[10px] font-extrabold uppercase tracking-wide text-indigo-500">AI inferred products</p>
        <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
          AI thinks this item could be one of these — pick the right one, or keep it unclassified.
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {list.map((c) => (
          <button
            key={c.id}
            type="button"
            disabled={!!busy}
            onClick={() => void pick(c.id)}
            className="px-2 py-1 rounded-lg border border-indigo-500/35 bg-white/70 dark:bg-black/20 text-[11px] font-bold text-[var(--text-primary)] hover:bg-indigo-500/10 cursor-pointer disabled:opacity-50"
          >
            {busy === c.id ? "Checking specs…" : c.name}
            {c.category ? <span className="ml-1 font-medium text-[var(--text-tertiary)]">· {c.category}</span> : null}
          </button>
        ))}
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void pick(null)}
          className="px-2 py-1 rounded-lg border border-[var(--border-card)] bg-transparent text-[11px] font-bold text-[var(--text-secondary)] hover:bg-[var(--bg-input)]/60 cursor-pointer disabled:opacity-50"
        >
          {busy === "__unclassified__" ? "Saving…" : "Keep unclassified"}
        </button>
      </div>
      {err && <p className="text-[11px] font-semibold text-[var(--color-danger)]">{err}</p>}
    </div>
  );
}
