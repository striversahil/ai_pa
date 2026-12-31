// Guard: Print PDF auto-downloads the shared rendered document (no browser
// print dialog / popup). Uses renderQuoteHtml + html2canvas + jsPDF.save().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC } from './_bundle.mjs';

const fe = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');

describe('Print PDF auto-download', () => {
  it('print helper renders shared HTML, rasterizes pages, and saves via jsPDF', () => {
    const pdf = fe('core-quote', 'print.ts');
    assert.match(pdf, /export async function downloadQuotePdf/);
    assert.match(pdf, /renderQuoteHtml\(doc, tpl/);
    assert.match(pdf, /await import\("jspdf"\)/);
    assert.match(pdf, /await import\("html2canvas"\)/);
    assert.match(pdf, /querySelectorAll<HTMLElement>\("\.sheet"\)/);
    assert.match(pdf, /format: \[widthMm, heightMm\]/);
    assert.match(pdf, /export async function quotePdfBytes/);
    assert.match(pdf, /pdf\.output\("arraybuffer"\)/);
    assert.match(pdf, /link\.download = doc\.fileName/);
    assert.doesNotMatch(pdf, /window\.open\(/);
    assert.doesNotMatch(pdf, /\.print\(\)/);
    assert.doesNotMatch(pdf, /printQuote/);
  });

  it('quote drawer and SO drawer expose Print PDF and auto-download', () => {
    const drawer = fe('components', 'core-quote', 'QuotationDrawer.tsx');
    assert.match(drawer, /downloadQuotePdf/);
    assert.match(drawer, /"Print PDF"/);
    assert.match(drawer, /Preparing PDF/);
    assert.doesNotMatch(drawer, /Print \/ Save PDF|Allow pop-ups/);
    const so = fe('crm', 'order-panel', 'SoDocumentButton.tsx');
    assert.match(so, /downloadQuotePdf/);
    assert.match(so, /"Print PDF"/);
    assert.doesNotMatch(so, /Print \/ Save PDF/);
    // No stale print helper or old label remains in the quote UI.
    assert.doesNotMatch(drawer, /printQuote/);
    assert.doesNotMatch(so, /printQuote/);
  });

  it('html2canvas is an explicit frontend dependency (jsPDF is already declared)', () => {
    const pkg = JSON.parse(readFileSync(join(FRONTEND_SRC, '..', 'package.json'), 'utf8'));
    assert.match(pkg.dependencies.html2canvas, /^\^?1\.4\.1$/);
    assert.match(pkg.dependencies.jspdf, /^\^?4\./);
  });
});
