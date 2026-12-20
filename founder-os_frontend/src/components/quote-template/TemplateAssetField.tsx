"use client";

import React, { useRef } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useTemplateAsset } from "@/core-quote/useTemplateAsset";

export default function TemplateAssetField({ label, hint, value, onChange, compact = false }: { label?: string; hint?: string; value: string; onChange: (url: string) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const { busy, error, upload } = useTemplateAsset();
  const choose = async (file?: File) => {
    if (!file) return;
    const url = await upload(file);
    if (url) onChange(url);
    if (input.current) input.current.value = "";
  };
  return (
    <div className="space-y-1.5">
      {label ? <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">{label}</div> : null}
      {value ? (
        <div className="relative overflow-hidden rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)]">
          <img src={value} alt="" className={`w-full object-contain ${compact ? "h-14" : "h-24"}`} loading="lazy" decoding="async" />
          <div className="absolute right-1.5 top-1.5 flex gap-1">
            <button type="button" onClick={() => input.current?.click()} className="rounded-md bg-black/60 px-2 py-1 text-[10px] font-semibold text-white hover:bg-black/75">{busy ? "Uploading…" : "Replace"}</button>
            <button type="button" onClick={() => onChange("")} className="rounded-md bg-black/60 p-1 text-white hover:bg-rose-600" aria-label="Remove image"><Trash2 size={12} /></button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => input.current?.click()} disabled={busy} className={`flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--border-card)] bg-[var(--bg-input)] text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--color-brand-indigo)] ${compact ? "py-2.5" : "py-5"}`}>
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {busy ? "Uploading…" : "Upload image"}
        </button>
      )}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/bmp" className="hidden" onChange={(e) => void choose(e.target.files?.[0])} />
      <p className="text-[10px] text-[var(--text-tertiary)]">{hint ?? "PNG, JPEG or BMP · max 1 MB"}</p>
      {error ? <p className="text-[10px] font-semibold text-rose-600">{error}</p> : null}
    </div>
  );
}