"use client";

import React from "react";
import type { TemplateSection } from "@/core-quote/types";
import { Accordion, Field, NumberInput, SectionIntro, ToggleRow } from "./controls";
import TemplateAssetField from "./TemplateAssetField";
import TextStyleControl from "./TextStyleControl";
import type { SectionProps } from "./builder-types";

type TextKey = "notes" | "bank" | "terms";
const META: Array<{ key: TextKey; label: string; hint: string; rows: number }> = [
  { key: "notes", label: "Notes", hint: "Free text printed above the bank block.", rows: 3 },
  { key: "bank", label: "Bank details", hint: "Account name, number, IFSC, branch.", rows: 4 },
  { key: "terms", label: "Terms & conditions", hint: "One term per line.", rows: 5 },
];

function TextBlock({ blockKey, label, hint, rows, section, update }: { blockKey: TextKey; label: string; hint: string; rows: number; section: TemplateSection; update: SectionProps["update"] }) {
  return (
    <Accordion title={label} subtitle={section.enabled ? section.text || "No text yet" : "Hidden"} defaultOpen={blockKey === "terms"}>
      <ToggleRow label={`Show ${label.toLowerCase()}`} checked={section.enabled} onChange={(v) => update((d) => { d.other[blockKey].enabled = v; })} />
      <Field label="Heading"><input value={section.label} maxLength={60} onChange={(e) => update((d) => { d.other[blockKey].label = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
      <Field label="Text" hint={`${hint} Up to 3,000 characters.`}>
        <textarea value={section.text} maxLength={3000} rows={rows} onChange={(e) => update((d) => { d.other[blockKey].text = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs leading-relaxed" />
      </Field>
      <Field label="Font size"><NumberInput value={section.fontSize} min={6} max={12} step={0.5} suffix="pt" onChange={(v) => update((d) => { d.other[blockKey].fontSize = v; })} /></Field>
    </Accordion>
  );
}

export default function OtherSection({ design, update }: SectionProps) {
  const o = design.other;
  return (
    <div className="space-y-3">
      <SectionIntro title="Other details" text="Closing blocks under the totals: notes, payment details, a scan-to-pay QR, terms and the authorised signature." />
      {META.map((m) => <TextBlock key={m.key} blockKey={m.key} label={m.label} hint={m.hint} rows={m.rows} section={o[m.key]} update={update} />)}

      <Accordion title="Section headings" subtitle={`${design.textStyles.section.size}pt`}>
        <TextStyleControl value={design.textStyles.section} onChange={(p) => update((d) => { Object.assign(d.textStyles.section, p); })} />
        <p className="text-[10px] leading-snug text-[var(--text-tertiary)]">Applies to the Notes, Bank details, Terms and signature headings. Each block keeps its own body size.</p>
      </Accordion>

      <Accordion title="Payment QR code" subtitle={design.paymentQr.enabled ? (design.paymentQr.imageUrl ? "Printed beside bank details" : "Upload a QR image") : "Hidden"}>
        <ToggleRow label="Print a scan-to-pay QR" description="Sits beside the bank details (or above the signature when there are none), so a client can pay online instead of typing account numbers." checked={design.paymentQr.enabled} onChange={(v) => update((d) => { d.paymentQr.enabled = v; })} />
        <TemplateAssetField label="QR image" value={design.paymentQr.imageUrl} onChange={(url) => update((d) => { d.paymentQr.imageUrl = url; })} compact hint="A UPI/bank QR as PNG or JPEG · max 1 MB" />
        <Field label="Caption under the QR" hint="One line per row. The quotation total prints underneath automatically.">
          <textarea value={design.paymentQr.caption} maxLength={160} rows={2} placeholder={"Scan to pay via UPI\nUPI ID: business@bank"} onChange={(e) => update((d) => { d.paymentQr.caption = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs leading-relaxed" />
        </Field>
        <Field label="QR size"><NumberInput value={design.paymentQr.size} min={12} max={50} step={1} suffix="mm" onChange={(v) => update((d) => { d.paymentQr.size = v; })} /></Field>
      </Accordion>

      <Accordion title="Signature" subtitle={o.signature.enabled ? (o.signature.imageUrl ? "Image + name" : "Blank line") : "Hidden"}>
        <ToggleRow label="Show signature block" checked={o.signature.enabled} onChange={(v) => update((d) => { d.other.signature.enabled = v; })} />
        <Field label="Intro line"><input value={o.signature.label} maxLength={40} onChange={(e) => update((d) => { d.other.signature.label = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <TemplateAssetField label="Signature image" value={o.signature.imageUrl} onChange={(url) => update((d) => { d.other.signature.imageUrl = url; })} compact hint="Transparent PNG works best · max 1 MB" />
        <ToggleRow label="Print signatory name" checked={o.signature.showName} onChange={(v) => update((d) => { d.other.signature.showName = v; })} />
        <Field label="Signatory name"><input value={o.signature.name} maxLength={80} onChange={(e) => update((d) => { d.other.signature.name = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Image scale"><NumberInput value={o.signature.imageScale} min={0.5} max={2.5} step={0.1} suffix="×" onChange={(v) => update((d) => { d.other.signature.imageScale = v; })} /></Field>
      </Accordion>
    </div>
  );
}