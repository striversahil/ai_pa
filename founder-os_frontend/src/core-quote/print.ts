// core-quote/print.ts — automatic PDF download for the SAME HTML the preview
// renders (one renderer, exact page plan). Uses html2canvas + jsPDF; no print
// dialog, no popup window, no server renderer.
import type { QuoteTemplate } from "./types";
import type { QuoteDocument } from "./document";
import { renderQuoteHtml } from "./render";

const baseHref = (): string => (typeof window !== "undefined" ? window.location.origin : "");
const PX_PER_MM = 96 / 25.4;

async function waitForAssets(frameDoc: Document): Promise<void> {
  try {
    const fonts = (frameDoc as any).fonts;
    if (fonts?.ready) await fonts.ready;
  } catch { /* fonts API unavailable */ }
  const images = Array.from(frameDoc.images ?? []);
  await Promise.all(images.map((img) => (img.complete
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
      img.addEventListener("load", () => resolve(), { once: true });
      img.addEventListener("error", () => resolve(), { once: true });
    }))));
  // Small settle so layout/paint of the hidden frame is complete.
  await new Promise((resolve) => setTimeout(resolve, 60));
}

/**
 * Render the quote/SO with the shared HTML renderer, rasterize each `.sheet`
 * page and save a single PDF with the exact paper size. The browser downloads
 * it automatically via jsPDF.save(fileName).
 */
export async function quotePdfBytes(doc: QuoteDocument, tpl: QuoteTemplate): Promise<ArrayBuffer> {
  if (typeof document === "undefined") throw new Error("PDF download is only available in the browser");
  const rendered = renderQuoteHtml(doc, tpl, { baseHref: baseHref() });
  const { widthMm, heightMm, pageCount } = rendered;
  const pageW = Math.ceil(widthMm * PX_PER_MM);
  const pageH = Math.ceil(heightMm * PX_PER_MM);

  const { jsPDF } = await import("jspdf");
  const html2canvas = (await import("html2canvas")).default;

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;border:0;pointer-events:none;width:${pageW + 24}px;height:${pageH * Math.max(1, pageCount) + 24}px;`;
  frame.srcdoc = rendered.html;

  const loaded = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error("Timed out preparing the PDF")), 15000);
    frame.addEventListener("load", () => { window.clearTimeout(timer); resolve(); }, { once: true });
    frame.addEventListener("error", () => { window.clearTimeout(timer); reject(new Error("Could not load the document for PDF")); }, { once: true });
  });
  document.body.appendChild(frame);
  try {
    await loaded;
    const frameDoc = frame.contentDocument;
    if (!frameDoc) throw new Error("Could not prepare the document for PDF");
    await waitForAssets(frameDoc);
    const sheets = Array.from(frameDoc.querySelectorAll<HTMLElement>(".sheet"));
    if (!sheets.length) throw new Error("No document pages to export");

    const landscape = widthMm > heightMm;
    const orientation = landscape ? "landscape" : "portrait";
    const pdf = new jsPDF({ unit: "mm", format: [widthMm, heightMm], orientation, compress: true });
    for (let i = 0; i < sheets.length; i += 1) {
      const canvas = await html2canvas(sheets[i], {
        scale: 2,
        useCORS: true,
        backgroundColor: tpl.design.type.pageBackground || "#ffffff",
        logging: false,
        windowWidth: pageW,
        windowHeight: pageH,
      });
      const image = canvas.toDataURL("image/png");
      if (i > 0) pdf.addPage([widthMm, heightMm], orientation);
      pdf.addImage(image, "PNG", 0, 0, widthMm, heightMm, undefined, "FAST");
    }
    return pdf.output("arraybuffer") as ArrayBuffer;
  } finally {
    frame.remove();
  }
}

export async function downloadQuotePdf(doc: QuoteDocument, tpl: QuoteTemplate): Promise<void> {
  const bytes = await quotePdfBytes(doc, tpl);
  const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = doc.fileName || `${doc.quoteNo || "Quotation"}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
