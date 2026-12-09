"use client";

import React from "react";
import { FONT_FAMILIES } from "@/core-quote/template";
import { pageSize } from "@/core-quote/paginate";
import type { PaperOrientation, PaperSize } from "@/core-quote/types";
import { Accordion, ColorInput, Field, NumberInput, SectionIntro, Segmented, Select, ToggleRow } from "./controls";
import type { GstMode } from "@/core-quote/types";
import type { SectionProps } from "./builder-types";

export default function GeneralSection({ design, update, template, patchTemplate }: SectionProps) {
  const size = pageSize(design);
  const margin = (key: "marginTop" | "marginRight" | "marginBottom" | "marginLeft", value: number) => update((d) => { d.paper[key] = value; });
  return (
    <div className="space-y-3">
      <SectionIntro title="General" text="Paper, typography and the page watermark that every quotation inherits." />

      <Accordion title="Paper" subtitle={`${design.paper.size} · ${size.w} × ${size.h} mm`} defaultOpen>
        <Field label="Paper size">
          <Segmented<PaperSize> value={design.paper.size} onChange={(v) => update((d) => { d.paper.size = v; })} options={[{ value: "A4", label: "A4" }, { value: "A5", label: "A5" }, { value: "Letter", label: "Letter" }]} />
        </Field>
        <Field label="Orientation">
          <Segmented<PaperOrientation> value={design.paper.orientation} onChange={(v) => update((d) => { d.paper.orientation = v; })} options={[{ value: "portrait", label: "Portrait" }, { value: "landscape", label: "Landscape" }]} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          {([["marginTop", "Top"], ["marginRight", "Right"], ["marginBottom", "Bottom"], ["marginLeft", "Left"]] as const).map(([k, label]) => (
            <Field key={k} label={`${label} margin`}><NumberInput value={design.paper[k]} min={0.15} max={2} step={0.05} suffix="in" onChange={(v) => margin(k, v)} /></Field>
          ))}
        </div>
        <p className="text-[10px] leading-snug text-[var(--text-tertiary)]">Margins are in inches; the header and footer bands sit inside them.</p>
      </Accordion>

      <Accordion title="Typography" subtitle={`${design.type.fontFamily} · ${design.type.fontSize} pt`} defaultOpen>
        <div className="grid grid-cols-[1fr_90px] gap-2">
          <Field label="Font family"><Select value={design.type.fontFamily} onChange={(v) => update((d) => { d.type.fontFamily = v; })}>{FONT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}</Select></Field>
          <Field label="Size"><NumberInput value={design.type.fontSize} min={7} max={14} step={0.5} suffix="pt" onChange={(v) => update((d) => { d.type.fontSize = v; })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Text colour"><ColorInput value={design.type.textColor} onChange={(v) => update((d) => { d.type.textColor = v; })} /></Field>
          <Field label="Accent colour"><ColorInput value={design.type.accentColor} onChange={(v) => update((d) => { d.type.accentColor = v; })} /></Field>
        </div>
        <Field label="Page background"><ColorInput value={design.type.pageBackground} onChange={(v) => update((d) => { d.type.pageBackground = v; })} /></Field>
      </Accordion>

      <Accordion title="Quotation defaults" subtitle={`GST ${template.gstMode} · valid ${template.validityDays} days`}>
        <Field label="GST calculation"><Segmented<GstMode> value={template.gstMode} onChange={(v) => patchTemplate({ gstMode: v })} options={[{ value: "exclusive", label: "GST extra" }, { value: "inclusive", label: "GST included" }]} /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Default GST %"><NumberInput value={template.defaultGstPct} min={0} max={100} step={0.01} suffix="%" onChange={(v) => patchTemplate({ defaultGstPct: v })} /></Field>
          <Field label="Validity"><NumberInput value={template.validityDays} min={1} max={365} step={1} suffix="days" onChange={(v) => patchTemplate({ validityDays: v })} /></Field>
        </div>
      </Accordion>

      <Accordion title="Watermark" subtitle={design.watermark.enabled ? design.watermark.text || "Enabled" : "Off"}>
        <ToggleRow label="Show watermark" description="Large, low-opacity text printed across the page." checked={design.watermark.enabled} onChange={(v) => update((d) => { d.watermark.enabled = v; })} />
        <Field label="Watermark text"><input value={design.watermark.text} maxLength={60} onChange={(e) => update((d) => { d.watermark.text = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Opacity"><NumberInput value={design.watermark.opacity} min={0.01} max={0.3} step={0.01} onChange={(v) => update((d) => { d.watermark.opacity = v; })} /></Field>
      </Accordion>
    </div>
  );
}