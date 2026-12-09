"use client";

// quote-template/TextStyleControl.tsx — ONE reusable face/size/colour/align
// control for every text block in the template (title, meta, parties, totals,
// section headings, company name). The saved value is a TemplateTextStyle;
// the renderer turns it into the same inline CSS in preview, drawer and print.
import React from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold } from "lucide-react";
import type { TemplateTextStyle } from "@/core-quote/types";
import { FONT_FAMILIES, TEXT_FACE_GROUPS, TEXT_SIZE_PRESETS } from "@/core-quote/template";
import { ColorInput, Field, NumberInput, Segmented, Select } from "./controls";

export const EMPTY_STYLE: TemplateTextStyle = { family: "", size: 9, color: "", bold: false, align: "" };

interface Props {
  value: TemplateTextStyle;
  onChange: (patch: Partial<TemplateTextStyle>) => void;
  /** Blocks that keep their own default face (the company name uses brand.nameFamily). */
  showFamily?: boolean;
  showAlign?: boolean;
  /** Blocks with no default alignment choice (the title is right-aligned). */
  allowInherit?: boolean;
}

export default function TextStyleControl({ value, onChange, showFamily = true, showAlign = true, allowInherit = true }: Props) {
  const alignOptions: Array<{ value: TemplateTextStyle["align"]; label: React.ReactNode }> = [
    ...(allowInherit ? [{ value: "" as const, label: <span className="text-[10px]">Default</span> }] : []),
    { value: "left", label: <AlignLeft size={12} /> },
    { value: "center", label: <AlignCenter size={12} /> },
    { value: "right", label: <AlignRight size={12} /> },
  ];
  return (
    <div className="space-y-2">
      {showFamily ? (
        <Field label="Font">
          <Select value={value.family} onChange={(v) => onChange({ family: v })}>
            <option value="">Document font</option>
            {TEXT_FACE_GROUPS.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.faces.filter((f) => (FONT_FAMILIES as readonly string[]).includes(f)).map((f) => <option key={f} value={f}>{f}</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
      ) : null}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Size">
          <div className="flex items-center gap-1">
            <NumberInput value={value.size} min={5} max={36} step={0.5} suffix="pt" onChange={(v) => onChange({ size: v })} />
          </div>
        </Field>
        <Field label="Colour">
          <ColorInput value={value.color} onChange={(v) => onChange({ color: v })} />
        </Field>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {TEXT_SIZE_PRESETS.map((p) => (
          <button key={p} type="button" onClick={() => onChange({ size: p })} className={`rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${value.size === p ? "border-[var(--color-brand-indigo)] text-[var(--color-brand-indigo)]" : "border-[var(--border-card)] text-[var(--text-tertiary)]"}`}>{p}</button>
        ))}
        <button type="button" onClick={() => onChange({ bold: !value.bold })} aria-pressed={value.bold} title="Bold" className={`rounded-md border p-1 ${value.bold ? "border-[var(--color-brand-indigo)] text-[var(--color-brand-indigo)]" : "border-[var(--border-card)] text-[var(--text-tertiary)]"}`}><Bold size={12} /></button>
      </div>
      {showAlign ? <Segmented<TemplateTextStyle["align"]> size="xs" value={value.align} onChange={(v) => onChange({ align: v })} options={alignOptions} /> : null}
    </div>
  );
}
