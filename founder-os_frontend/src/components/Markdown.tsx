"use client";

import React, { useMemo } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";

/** Tiny zero-dep markdown renderer for AI replies: headings, bold, italic,
 *  inline code, fences, bullets, numbered lists, links, paragraphs.
 *  HTML in source is escaped (no dangerouslySetInnerHTML on raw input). */
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function renderLatex(latex: string, display: boolean): string {
  try {
    return katex.renderToString(latex, { displayMode: display, throwOnError: false, strict: false });
  } catch {
    return `<span class="md-formula-error">${escapeHtml(latex)}</span>`;
  }
}

function inline(s: string): string {
  let out = escapeHtml(s);
  // LaTeX: $$...$$ display, $...$ inline, \[...\] display, \(...\) inline
  out = out.replace(/\\\[(.+?)\\\]/g, (_, p1) => renderLatex(p1, true));
  out = out.replace(/\\\((.+?)\\\)/g, (_, p1) => renderLatex(p1, false));
  out = out.replace(/\$\$([\s\S]+?)\$\$/g, (_, p1) => renderLatex(p1, true));
  out = out.replace(/(^|[^$])\$([^$\n]+?)\$(?=[^$])/g, (_, p1, p2) => `${p1}${renderLatex(p2, false)}`);
  // strikethrough + underline
  out = out.replace(/~~([^~]+)~~/g, "<s>$1</s>");
  out = out.replace(/__([^_]+)__/g, "<u>$1</u>");
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  out = out.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>');
  // bare URLs (after [t](url) above: href="…" values are preceded by a quote,
  // never by whitespace/paren, so they are never double-linked)
  out = out.replace(/(^|[\s(])(https?:\/\/[^\s<>"']+)/g, '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>');
  return out;
}

/** Native rate highlight: the enquiry copilot emits ```rate-card {json} fences
 *  inside its own prose when it states a most-likely price (no tool call).
 *  Strict schema — {product?, price:number, unit?, specs?, note?} — anything
 *  malformed returns null and the fence renders as a plain code block. */
function renderRateCard(body: string): string | null {
  let d: any;
  try {
    d = JSON.parse(String(body ?? ""));
  } catch {
    return null;
  }
  if (!d || typeof d !== "object" || Array.isArray(d)) return null;
  const price = Number((d as any).price);
  if (!Number.isFinite(price)) return null;
  const str = (v: unknown, max = 140): string => escapeHtml(String(v ?? "").slice(0, max)).trim();
  const product = str((d as any).product);
  const unit = str((d as any).unit, 24);
  const note = str((d as any).note, 280);
  const rawSpecsIn = (d as any).specs;
  // Tolerant shapes: [{question,value}] | [{spec,value}|{label,value}|...] |
  // ["Length: 52 inch", ...] | {"Length": "52 inch", ...} | "single spec".
  const rawSpecs: unknown[] = Array.isArray(rawSpecsIn)
    ? rawSpecsIn.slice(0, 8)
    : (rawSpecsIn && typeof rawSpecsIn === "object"
      ? Object.entries(rawSpecsIn).slice(0, 8).map(([k, v]) => ({ question: k, value: v }))
      : (typeof rawSpecsIn === "string" && rawSpecsIn.trim() ? [rawSpecsIn] : []));
  const chips: string[] = [];
  for (const s of rawSpecs) {
    if (typeof s === "string" && s.trim()) {
      chips.push(`<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[var(--surface-sunken)] text-[var(--text-secondary)] border border-[var(--border-card)]">${str(s, 80)}</span>`);
    } else if (s && typeof s === "object") {
      const o = s as any;
      const q = str(o.question ?? o.spec ?? o.label ?? o.name ?? o.key ?? "", 60);
      const v = str(o.value ?? o.val ?? "", 80);
      if (q || v) chips.push(`<span class="px-2 py-0.5 rounded-md text-[11px] font-bold bg-[var(--surface-sunken)] text-[var(--text-secondary)] border border-[var(--border-card)]">${q ? `${q}: ` : ""}${v}</span>`);
    }
  }
  const inr = price.toLocaleString("en-IN");
  return `<div class="rounded-xl border border-[var(--border-card)] bg-[var(--surface-sunken)] px-4 py-3">`
    + (product ? `<p class="font-bold text-[13px] text-[var(--text-primary)]">${product}</p>` : "")
    + `<p class="mt-1 text-[30px] leading-none font-extrabold text-[var(--text-primary)] tabular-nums tracking-tight">₹${inr}`
    + (unit ? `<span class="text-[14px] font-bold text-[var(--text-secondary)]">/${unit}</span>` : "") + `</p>`
    + (chips.length ? `<div class="mt-2 flex flex-wrap gap-1.5">${chips.join("")}</div>` : "")
    + (note ? `<p class="mt-2 text-[12px] leading-relaxed text-[var(--text-secondary)]">${note}</p>` : "")
    + `</div>`;
}

function render(src: string): string {
  const lines = String(src ?? "").split("\n");
  const html: string[] = [];
  let i = 0;
  let inList: string | null = null;
  const closeList = () => {
    if (inList) {
      html.push(`</${inList}>`);
      inList = null;
    }
  };
  const isTableSep = (s: string) => /^\s*\|?(\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(s);
  const splitRow = (s: string) => {
    let t = s.trim();
    if (t.startsWith("|")) t = t.slice(1);
    if (t.endsWith("|")) t = t.slice(0, -1);
    return t.split("|").map((c) => c.trim());
  };
  while (i < lines.length) {
    const line = lines[i];
    // hr: --- or *** or ___
    if (/^\s*([-*_]\s*){3,}\s*$/.test(line) && line.trim().length >= 3) {
      closeList();
      html.push('<hr />');
      i++;
      continue;
    }
    // blockquote: > ...
    if (/^\s*>/.test(line)) {
      closeList();
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ""));
        i++;
      }
      // render inner as markdown (recursive lite: join and inline)
      const inner = buf.join("\n");
      // allow inner tables/lists to be re-parsed by pushing as blockquote wrapper
      html.push(`<blockquote>${inline(inner).replace(/\n/g, "<br />")}</blockquote>`);
      continue;
    }
    // formula block: $$ on its own line
    if (line.trim() === "$$") {
      closeList();
      const buf: string[] = [];
      i++;
      while (i < lines.length && lines[i].trim() !== "$$") {
        buf.push(lines[i]);
        i++;
      }
      i++; // skip closing $$
      html.push(`<div class="md-formula-display">${renderLatex(buf.join("\n"), true)}</div>`);
      continue;
    }
    // table: header | sep | rows
    if (line.trim().includes("|") && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      closeList();
      const header = splitRow(line);
      const alignRaw = splitRow(lines[i + 1]);
      const aligns = header.map((_, idx) => {
        const c = (alignRaw[idx] ?? "").trim();
        if (c.startsWith(":") && c.endsWith(":")) return "center";
        if (c.endsWith(":")) return "right";
        return "left";
      });
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes("|") && lines[i].trim() !== "") {
        // stop if not table-like (no pipe)
        if (!lines[i].includes("|")) break;
        rows.push(splitRow(lines[i]));
        i++;
      }
      html.push('<div class="md-table-wrap"><table><thead><tr>');
      header.forEach((c, idx) => html.push(`<th style="text-align:${aligns[idx]}">${inline(c)}</th>`));
      html.push("</tr></thead><tbody>");
      rows.forEach((r) => {
        html.push("<tr>");
        header.forEach((_, idx) => html.push(`<td style="text-align:${aligns[idx]}">${inline(r[idx] ?? "")}</td>`));
        html.push("</tr>");
      });
      html.push("</tbody></table></div>");
      continue;
    }
    const fence = line.trim().startsWith("```");
    if (fence) {
      closeList();
      const lang = line.trim().slice(3).trim().toLowerCase();
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      const card = lang === "rate-card" ? renderRateCard(buf.join("\n")) : null;
      html.push(card ?? `<pre><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) {
      closeList();
      const level = h[1].length;
      html.push(`<h${level}>${inline(h[2])}</h${level}>`);
      i++;
      continue;
    }
    const bullet = line.match(/^\s*[-*]\s+(.*)$/);
    if (bullet) {
      if (inList !== "ul") {
        closeList();
        html.push("<ul>");
        inList = "ul";
      }
      html.push(`<li>${inline(bullet[1])}</li>`);
      i++;
      continue;
    }
    const num = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (num) {
      if (inList !== "ol") {
        closeList();
        html.push("<ol>");
        inList = "ol";
      }
      html.push(`<li>${inline(num[1])}</li>`);
      i++;
      continue;
    }
    if (line.trim() === "") {
      closeList();
      i++;
      continue;
    }
    closeList();
    html.push(`<p>${inline(line)}</p>`);
    i++;
  }
  closeList();
  return html.join("");
}

export default function Markdown({ text, className }: { text: string; className?: string }) {
  const html = useMemo(() => render(text), [text]);
  return (
    <div
      className={className ?? "md-text"}
      // Safe: render() escapes all source HTML before adding its own tags.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
