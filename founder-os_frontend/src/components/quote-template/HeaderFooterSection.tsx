"use client";

import React, { useState } from "react";
import { Settings2 } from "lucide-react";
import { FONT_FAMILIES, GALLERY, safeImageUrl } from "@/core-quote/template";
import { BRAND_FIELDS } from "@/core-quote/types";
import type { BrandField, LogoPlacement, TemplateBand } from "@/core-quote/types";
import { LOGO_PLACEMENTS } from "@/core-quote/types";
import { Accordion, ColorInput, Field, NumberInput, SectionIntro, Segmented, Select, ToggleRow } from "./controls";
import TemplateAssetField from "./TemplateAssetField";
import AddressFormatModal from "./AddressFormatModal";
import RichContentModal from "./RichContentModal";
import type { SectionProps } from "./builder-types";

type Side = "header" | "footer";
const BRAND_LABELS: Record<BrandField, string> = { name: "Company name", address: "Address", gstin: "GSTIN", phone: "Phone", email: "Email", website: "Website" };
const LOGO_LABELS: Record<LogoPlacement, string> = { left: "Left of name", right: "Right of name", top: "Above name", bottom: "Below name" };

export default function HeaderFooterSection({ design, update }: SectionProps) {
  const [side, setSide] = useState<Side>("header");
  const [addressOpen, setAddressOpen] = useState(false);
  const [richOpen, setRichOpen] = useState(false);
  const band = side === "header" ? design.header : design.footer;
  const applyBand = (fn: (b: TemplateBand) => void) => update((d) => fn(side === "header" ? d.header : d.footer));
  const b = design.brand;
  return (
    <div className="space-y-3">
      <SectionIntro title="Header & footer" text="Letterhead bands, the organisation logo and the company block printed above the items." />
      <Segmented<Side> value={side} onChange={setSide} options={[{ value: "header", label: "Header" }, { value: "footer", label: "Footer" }]} />

      <Accordion title={`${side === "header" ? "Header" : "Footer"} band`} subtitle={band.imageUrl ? "Image set" : band.enabled ? "Enabled" : "Off"} defaultOpen>
        <ToggleRow label={`Show ${side}`} checked={band.enabled} onChange={(v) => applyBand((x) => { x.enabled = v; })} />
        <TemplateAssetField label={`${side} background`} value={band.imageUrl} onChange={(url) => applyBand((x) => { x.imageUrl = url; })} hint="PNG, JPEG or BMP · max 1 MB · shown behind your custom content" />
        <div>
          <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-[var(--text-tertiary)]">Built-in gallery</div>
          <div className="grid grid-cols-4 gap-1.5">
            {GALLERY.map((g) => (
              <button key={g.id} type="button" title={g.label} onClick={() => applyBand((x) => { x.imageUrl = g.url; })} className={`overflow-hidden rounded-md border bg-white p-0.5 ${band.imageUrl === g.url ? "border-[var(--color-brand-indigo)] ring-1 ring-[var(--color-brand-indigo)]" : "border-[var(--border-card)]"}`}>
                <img src={g.url} alt={g.label} className="h-8 w-full object-cover" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Image fit"><Select value={band.fit} onChange={(v) => applyBand((x) => { x.fit = v as TemplateBand["fit"]; })}><option value="contain">Contain</option><option value="cover">Cover</option><option value="fill">Stretch</option><option value="repeat">Tile</option></Select></Field>
          <Field label="Placement"><Select value={band.placement} onChange={(v) => applyBand((x) => { x.placement = v as TemplateBand["placement"]; })}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option><option value="top">Top</option></Select></Field>
          <Field label="Band height"><NumberInput value={band.height} min={6} max={60} step={1} suffix="mm" onChange={(v) => applyBand((x) => { x.height = v; })} /></Field>
          <Field label="Background colour"><ColorInput value={band.backgroundColor} onChange={(v) => applyBand((x) => { x.backgroundColor = v; })} /></Field>
        </div>
        <button type="button" onClick={() => setRichOpen(true)} className="flex w-full items-center justify-between rounded-lg border border-dashed border-[var(--border-card)] px-3 py-2 text-left text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--color-brand-indigo)]">
          <span>{band.html ? "Edit custom content" : "Add custom content"}</span><Settings2 size={13} />
        </button>
        {band.html ? <div className="line-clamp-2 rounded-md bg-[var(--bg-input)] px-2 py-1.5 text-[10px] text-[var(--text-tertiary)]" dangerouslySetInnerHTML={{ __html: band.html }} /> : null}
        <ToggleRow label="First page only" description="Hide this band on continuation pages." checked={band.firstPageOnly} onChange={(v) => applyBand((x) => { x.firstPageOnly = v; })} />
        {side === "footer" ? <ToggleRow label="Page numbers" description="Print “Page X of Y” at the bottom right." checked={band.pageNumbers} onChange={(v) => applyBand((x) => { x.pageNumbers = v; })} /> : null}
      </Accordion>

      <Accordion title="Organisation logo" subtitle={b.showLogo ? (b.logoUrl ? "Shown" : "No logo image") : "Hidden"}>
        <ToggleRow label="Show logo" checked={b.showLogo} onChange={(v) => update((d) => { d.brand.showLogo = v; })} />
        <TemplateAssetField label="Logo image" value={b.logoUrl} onChange={(url) => update((d) => { d.brand.logoUrl = url; })} compact />
        <Field label="Logo scale"><NumberInput value={b.logoScale} min={0.4} max={3} step={0.1} suffix="×" onChange={(v) => update((d) => { d.brand.logoScale = v; })} /></Field>
        <Field label="Company name position" hint="Where the company name sits relative to the logo. The name keeps its own style wherever it lands.">
          <Segmented<LogoPlacement> value={b.logoPlacement} onChange={(v) => update((d) => { d.brand.logoPlacement = v; })} options={LOGO_PLACEMENTS.map((p) => ({ value: p, label: LOGO_LABELS[p] }))} size="xs" />
        </Field>
        <p className="rounded-md bg-[var(--bg-input)] px-2 py-1.5 text-[10px] leading-snug text-[var(--text-tertiary)]">Beside the logo the name wraps under it instead of squeezing, so a bigger logo can never squash or stretch the company name.</p>
      </Accordion>

      <Accordion title="Company information" subtitle={`${BRAND_FIELDS.filter((f) => b.fields[f]).length} fields shown`} defaultOpen>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {BRAND_FIELDS.map((f) => <label key={f} className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]"><input type="checkbox" checked={b.fields[f]} onChange={(e) => update((d) => { d.brand.fields[f] = e.target.checked; })} />{BRAND_LABELS[f]}</label>)}
        </div>
        <Field label="Company name"><input value={b.companyName} maxLength={120} onChange={(e) => update((d) => { d.brand.companyName = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <Field label="Address"><textarea value={b.address} rows={3} maxLength={600} onChange={(e) => update((d) => { d.brand.address = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="GSTIN"><input value={b.gstin} maxLength={40} onChange={(e) => update((d) => { d.brand.gstin = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
          <Field label="Phone"><input value={b.phone} maxLength={40} onChange={(e) => update((d) => { d.brand.phone = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
          <Field label="Email"><input value={b.email} maxLength={80} onChange={(e) => update((d) => { d.brand.email = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
          <Field label="Website"><input value={b.website} maxLength={80} onChange={(e) => update((d) => { d.brand.website = e.target.value; })} className="w-full rounded-lg border border-[var(--border-card)] bg-[var(--bg-input)] px-2.5 py-1.5 text-xs" /></Field>
        </div>
        <div className="rounded-lg border border-[var(--border-card)] p-2.5">
          <div className="mb-1.5 text-[11px] font-bold text-[var(--text-primary)]">Company name style</div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Font"><Select value={b.nameFamily} onChange={(v) => update((d) => { d.brand.nameFamily = v; })}><option value="">Document font</option>{FONT_FAMILIES.map((x) => <option key={x} value={x}>{x}</option>)}</Select></Field>
            <Field label="Size"><NumberInput value={b.nameSize} min={9} max={36} step={0.5} suffix="pt" onChange={(v) => update((d) => { d.brand.nameSize = v; })} /></Field>
          </div>
          <Field label="Alignment">
            <Segmented<"left" | "center" | "right"> value={b.nameAlign} onChange={(v) => update((d) => { d.brand.nameAlign = v; })} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} />
          </Field>
          <Field label="Colour"><ColorInput value={b.nameColor} onChange={(v) => update((d) => { d.brand.nameColor = v; })} /></Field>
          <p className="mt-1 text-[10px] leading-snug text-[var(--text-tertiary)]">Alignment moves the whole company block (name, address and contacts) together; the logo keeps its own side.</p>
        </div>
        <div className="rounded-lg border border-[var(--border-card)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div><div className="text-[11px] font-bold text-[var(--text-primary)]">Address format</div><div className="text-[10px] text-[var(--text-tertiary)]">Line order + tokens</div></div>
            <button type="button" onClick={() => setAddressOpen(true)} className="rounded-md border border-[var(--border-card)] px-2 py-1 text-[10px] font-semibold text-[var(--text-secondary)] hover:border-[var(--color-brand-indigo)]">Edit</button>
          </div>
          <pre className="mt-2 whitespace-pre-wrap break-words font-sans text-[10px] leading-relaxed text-[var(--text-tertiary)]">{b.addressFormat || "{address}"}</pre>
        </div>
      </Accordion>

      {addressOpen ? <AddressFormatModal value={b.addressFormat} onClose={() => setAddressOpen(false)} onSave={(v) => { update((d) => { d.brand.addressFormat = v; }); setAddressOpen(false); }} /> : null}
      {richOpen ? <RichContentModal title={`${side === "header" ? "Header" : "Footer"} custom content`} value={band.html} onClose={() => setRichOpen(false)} onSave={(v) => { applyBand((x) => { x.html = v; }); setRichOpen(false); }} /> : null}
    </div>
  );
}