// html-print.ts — shared HTML → PDF helper for printable HTML documents
// (Product Order Sheets; same html2canvas + jsPDF stack as core-quote print).
// Renders the exact HTML in a hidden iframe and saves an A4 PDF.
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
  await new Promise((resolve) => setTimeout(resolve, 60));
}

export async function downloadRenderedHtmlPdf(html: string, fileName: string): Promise<void> {
  if (typeof document === "undefined") throw new Error("PDF download is only available in the browser");
  const { jsPDF } = await import("jspdf");
  const html2canvas = (await import("html2canvas")).default;
  const widthMm = 210;
  const heightMm = 297;
  const pageW = Math.ceil(widthMm * PX_PER_MM);

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;left:-10000px;top:0;border:0;pointer-events:none;width:${pageW + 24}px;height:600px;`;
  frame.srcdoc = html;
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
    const targets = sheets.length ? sheets : [frameDoc.body];
    const pdf = new jsPDF({ unit: "mm", format: [widthMm, heightMm], orientation: "portrait", compress: true });
    for (let i = 0; i < targets.length; i += 1) {
      const canvas = await html2canvas(targets[i], {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
        windowWidth: pageW,
      });
      const image = canvas.toDataURL("image/png");
      if (i > 0) pdf.addPage([widthMm, heightMm], "portrait");
      const ratio = canvas.height / Math.max(1, canvas.width);
      const imgH = Math.min(heightMm, widthMm * ratio);
      pdf.addImage(image, "PNG", 0, 0, widthMm, imgH, undefined, "FAST");
    }
    pdf.save(fileName.replace(/[\\/:*?"<>|]+/g, "-"));
  } finally {
    frame.remove();
  }
}
