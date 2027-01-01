// invoice-qr/extract.ts — render PDF pages (PDFium WASM) and decode QR codes
// (zxing-wasm). Runs in the Worker without a DOM canvas.
import pdfiumWasm from '@embedpdf/pdfium/pdfium.wasm';
import zxingWasm from 'zxing-wasm/reader/zxing_reader.wasm';
import { init } from '@embedpdf/pdfium';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { InvoiceQrError } from './pure';

const MAX_PAGES = 20;
const MAX_PIXELS = 4_000_000;
const RENDER_SCALE = 2;

let pdfiumModule: any = null;
let zxingReady = false;

function wasmBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function arrayBufferOf(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function pdfium(): Promise<any> {
  if (pdfiumModule) return pdfiumModule;
  const p: any = await init({ wasmBinary: arrayBufferOf(wasmBytes(pdfiumWasm)) });
  p.PDFiumExt_Init();
  pdfiumModule = p;
  return p;
}

function ensureZxing(): void {
  if (zxingReady) return;
  prepareZXingModule({ overrides: { wasmBinary: arrayBufferOf(wasmBytes(zxingWasm)) } });
  zxingReady = true;
}

function pdfHeader(bytes: Uint8Array): boolean {
  return bytes.length >= 5 && new TextDecoder().decode(bytes.slice(0, 5)) === '%PDF-';
}

/**
 * Render every page (bounded) and return every QR text found. Non-e-invoice
 * QR codes are filtered later by the signature/parser step.
 */
export async function extractQrTexts(pdf: ArrayBuffer): Promise<string[]> {
  const bytes = new Uint8Array(pdf);
  if (!pdfHeader(bytes)) throw new InvoiceQrError('The uploaded file is not a valid PDF.', 'invoice_pdf_invalid', 400);
  const p = await pdfium();
  const wasm = p.pdfium as any;
  const mem = wasm.HEAPU8 as Uint8Array;
  const ptr = wasm.wasmExports.malloc(bytes.length);
  if (!ptr) throw new InvoiceQrError('Could not read the PDF (out of memory).', 'invoice_pdf_unreadable');
  let doc = 0;
  let page = 0;
  let bmp = 0;
  try {
    mem.set(bytes, ptr);
    doc = p.FPDF_LoadMemDocument(ptr, bytes.length, '');
    if (!doc) throw new InvoiceQrError('The PDF could not be opened — it may be corrupt or password-protected.', 'invoice_pdf_unreadable');
    const pages = Number(p.FPDF_GetPageCount(doc)) || 0;
    if (pages < 1) throw new InvoiceQrError('The PDF has no pages.', 'invoice_pdf_unreadable');
    if (pages > MAX_PAGES) throw new InvoiceQrError(`Invoice PDF has too many pages (max ${MAX_PAGES}).`, 'invoice_pdf_too_large');
    ensureZxing();
    const found: string[] = [];
    const seen = new Set<string>();
    for (let n = 0; n < pages; n++) {
      page = p.FPDF_LoadPage(doc, n);
      if (!page) continue;
      const pw = Number(p.FPDF_GetPageWidth(page)) || 0;
      const ph = Number(p.FPDF_GetPageHeight(page)) || 0;
      if (pw <= 0 || ph <= 0) { p.FPDF_ClosePage(page); page = 0; continue; }
      let scale = RENDER_SCALE;
      if (pw * scale * ph * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (pw * ph));
      const width = Math.max(1, Math.floor(pw * scale));
      const height = Math.max(1, Math.floor(ph * scale));
      bmp = p.FPDFBitmap_Create(width, height, 0);
      if (!bmp) { p.FPDF_ClosePage(page); page = 0; continue; }
      p.FPDFBitmap_FillRect(bmp, 0, 0, width, height, 0xffffffff);
      p.FPDF_RenderPageBitmap(bmp, page, 0, 0, width, height, 0, 0);
      const stride = Number(p.FPDFBitmap_GetStride(bmp));
      const bufPtr = Number(p.FPDFBitmap_GetBuffer(bmp));
      const rgba = new Uint8ClampedArray(width * height * 4);
      for (let y = 0; y < height; y++) {
        const src = mem.subarray(bufPtr + y * stride, bufPtr + y * stride + width * 4);
        rgba.set(src, y * width * 4);
      }
      p.FPDFBitmap_Destroy(bmp); bmp = 0;
      p.FPDF_ClosePage(page); page = 0;
      const results = await readBarcodes(
        { data: rgba, width, height, colorSpace: 'srgb' } as ImageData,
        { tryHarder: true, formats: ['QRCode'], maxNumberOfSymbols: 20 },
      );
      for (const r of results) {
        const text = String(r?.text ?? '').trim();
        if (text && !seen.has(text)) { seen.add(text); found.push(text); }
      }
    }
    return found;
  } catch (e) {
    if (e instanceof InvoiceQrError) throw e;
    throw new InvoiceQrError('The PDF could not be read. Upload a clear invoice PDF with its GST QR code.', 'invoice_pdf_unreadable');
  } finally {
    try { if (bmp) p.FPDFBitmap_Destroy(bmp); } catch { /* best effort */ }
    try { if (page) p.FPDF_ClosePage(page); } catch { /* best effort */ }
    try { if (doc) p.FPDF_CloseDocument(doc); } catch { /* best effort */ }
    try { wasm.wasmExports.free(ptr); } catch { /* best effort */ }
  }
}
