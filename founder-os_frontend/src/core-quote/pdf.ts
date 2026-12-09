// core-quote/pdf.ts — the client PDF of a quotation (jsPDF, lazy-loaded).
// Renders ONLY a QuoteDocument from ./document (same input as the on-screen
// QuotationDocument) — no math or labels of its own.
import type { jsPDF as JsPdf } from "jspdf";
import { money, type QuoteDocument } from "./document";

type Rgb = readonly [number, number, number];
const INK: Rgb = [15, 23, 42];
const MUTED: Rgb = [100, 116, 139];
const LINE: Rgb = [219, 227, 236];
const HEAD: Rgb = [241, 245, 249];
const BRAND: Rgb = [15, 52, 86];

const color = (doc: JsPdf, c: Rgb) => doc.setTextColor(c[0], c[1], c[2]);

async function loadImage(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { cache: "force-cache" });
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(typeof r.result === "string" ? r.result : null);
      r.onerror = () => resolve(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

const L = 14;
const R = 196;
// Column x-positions: No · Item · Rate · Qty · GST · Amount (right-aligned numbers).
const COL = { no: L + 2, name: L + 12, rate: 122, qty: 142, gst: 164, amount: R - 2 };

function header(doc: JsPdf, d: QuoteDocument, logo: string | null): number {
  let y = 16;
  if (logo) { try { doc.addImage(logo, "PNG", L, 10, 22, 22); } catch { /* skip a bad logo */ } }
  const x = logo ? L + 26 : L;
  doc.setFont("helvetica", "bold").setFontSize(15);
  color(doc, BRAND);
  doc.text(d.companyName, x, y);
  doc.setFont("helvetica", "normal").setFontSize(8.5);
  color(doc, MUTED);
  const block = [...d.companyBlock.split("\n"), d.gstin ? `GSTIN: ${d.gstin}` : ""].map((s) => s.trim()).filter(Boolean);
  block.forEach((line, i) => doc.text(line, x, y + 5 + i * 4));
  doc.setFont("helvetica", "bold").setFontSize(13);
  color(doc, INK);
  doc.text(d.title, R, y, { align: "right" });
  doc.setFont("helvetica", "normal").setFontSize(8.5);
  d.meta.forEach((m, i) => {
    color(doc, MUTED); doc.text(`${m.label}:`, R - 44, y + 6 + i * 4.5);
    color(doc, INK); doc.text(m.value, R, y + 6 + i * 4.5, { align: "right" });
  });
  y = Math.max(36, y + 8 + Math.max(block.length * 4, d.meta.length * 4.5));
  doc.setDrawColor(LINE[0], LINE[1], LINE[2]).line(L, y, R, y);
  y += 6;
  doc.setFont("helvetica", "bold").setFontSize(8);
  color(doc, MUTED);
  doc.text("TO", L, y);
  doc.setFont("helvetica", "normal").setFontSize(9.5);
  color(doc, INK);
  d.billTo.forEach((line, i) => doc.text(doc.splitTextToSize(line, 120)[0] ?? line, L, y + 5 + i * 4.5));
  return y + 8 + d.billTo.length * 4.5;
}

function tableHead(doc: JsPdf, d: QuoteDocument, y: number): number {
  doc.setFillColor(HEAD[0], HEAD[1], HEAD[2]).rect(L, y - 4.5, R - L, 7, "F");
  doc.setFont("helvetica", "bold").setFontSize(8.5);
  color(doc, INK);
  doc.text(d.columns.no, COL.no, y);
  doc.text(d.columns.name, COL.name, y);
  doc.text(`${d.columns.rate} (INR)`, COL.rate, y, { align: "right" });
  doc.text(d.columns.qty, COL.qty, y, { align: "right" });
  doc.text(d.columns.gst, COL.gst, y, { align: "right" });
  doc.text(`${d.columns.amount} (INR)`, COL.amount, y, { align: "right" });
  return y + 6;
}

export async function buildQuotePdf(d: QuoteDocument): Promise<JsPdf> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = tableHead(doc, d, header(doc, d, await loadImage(d.logoUrl)));
  for (const r of d.rows) {
    const nameLines: string[] = doc.splitTextToSize(r.name, COL.rate - COL.name - 22);
    const descLines: string[] = r.description ? doc.splitTextToSize(r.description, COL.rate - COL.name - 22) : [];
    const h = nameLines.length * 4 + descLines.length * 3.6 + 2.5;
    if (y + h > 270) { doc.addPage(); y = tableHead(doc, d, 18); }
    doc.setFont("helvetica", "normal").setFontSize(9);
    color(doc, INK);
    doc.text(String(r.no), COL.no, y);
    doc.text(nameLines, COL.name, y);
    doc.text(money(r.rate), COL.rate, y, { align: "right" });
    doc.text(`${r.qty}${r.unit ? ` ${r.unit}` : ""}`, COL.qty, y, { align: "right" });
    doc.text(`${r.gstPct}%`, COL.gst, y, { align: "right" });
    doc.text(money(r.amount), COL.amount, y, { align: "right" });
    if (descLines.length) {
      doc.setFontSize(7.5); color(doc, MUTED);
      doc.text(descLines, COL.name, y + nameLines.length * 4);
    }
    y += h;
    doc.setDrawColor(LINE[0], LINE[1], LINE[2]).line(L, y - 3, R, y - 3);
  }
  if (y > 230) { doc.addPage(); y = 20; }
  doc.setFontSize(9);
  const totals: Array<[string, string, boolean]> = [
    [d.gstMode === "inclusive" ? "Taxable value" : "Sub total", money(d.subTotal), false],
    ...d.slabs.map((s): [string, string, boolean] => [`GST @ ${s.pct}% on ${money(s.taxable)}`, money(s.gst), false]),
    ["Total (INR)", money(d.total), true],
  ];
  totals.forEach(([label, value, bold], i) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    color(doc, bold ? INK : MUTED);
    doc.text(label, COL.qty, y + 2 + i * 5, { align: "right" });
    color(doc, INK);
    doc.text(value, COL.amount, y + 2 + i * 5, { align: "right" });
  });
  y += 8 + totals.length * 5;
  const blocks: Array<[string, string[]]> = [["Terms", d.terms], ["Bank details", d.bankDetails.split("\n").filter(Boolean)]];
  for (const [title, lines] of blocks) {
    if (!lines.length) continue;
    if (y > 260) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold").setFontSize(8.5); color(doc, INK);
    doc.text(title, L, y);
    doc.setFont("helvetica", "normal").setFontSize(8); color(doc, MUTED);
    const wrapped: string[] = lines.flatMap((l) => doc.splitTextToSize(l, R - L));
    doc.text(wrapped, L, y + 4.5);
    y += 8 + wrapped.length * 3.6;
  }
  if (d.footer) {
    doc.setFontSize(8); color(doc, MUTED);
    doc.text(d.footer, (L + R) / 2, 287, { align: "center" });
  }
  return doc;
}

export async function downloadQuotePdf(d: QuoteDocument): Promise<void> {
  (await buildQuotePdf(d)).save(d.fileName);
}

/** Blob URL for the in-app PdfViewer (caller revokes it on close). */
export async function quotePdfUrl(d: QuoteDocument): Promise<string> {
  const blob = (await buildQuotePdf(d)).output("blob");
  return URL.createObjectURL(blob);
}
