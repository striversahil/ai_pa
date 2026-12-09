// core-quote/print.ts — browser-native Print / Save PDF for the SAME HTML the
// preview renders. No jsPDF, no server renderer, no second layout.
import type { QuoteTemplate } from "./types";
import type { QuoteDocument } from "./document";
import { renderQuoteHtml } from "./render";

const baseHref = (): string => (typeof window !== "undefined" ? window.location.origin : "");

export function printQuote(doc: QuoteDocument, tpl: QuoteTemplate): boolean {
  const win = window.open("", "_blank", "width=920,height=1040");
  if (!win) return false;
  try { win.opener = null; } catch { /* cross-origin opener already detached */ }
  const rendered = renderQuoteHtml(doc, tpl, { baseHref: baseHref(), print: true });
  win.document.open();
  win.document.write(rendered.html);
  win.document.close();
  const fire = () => {
    try { win.focus(); win.print(); } catch { /* the window was closed before print */ }
  };
  const images = Array.from(win.document.images || []);
  const pending = images.filter((img) => !img.complete);
  if (!pending.length) { setTimeout(fire, 120); return true; }
  let left = pending.length;
  const done = () => { left -= 1; if (left <= 0) setTimeout(fire, 80); };
  pending.forEach((img) => { img.addEventListener("load", done, { once: true }); img.addEventListener("error", done, { once: true }); });
  setTimeout(fire, 1600);
  return true;
}