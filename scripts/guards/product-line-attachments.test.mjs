// product-line-attachments.test.mjs — Guard: Product Line media library.
//
// Locks the pure link parser (YouTube / Drive / direct media / generic links)
// on both FE and BE mirrors, plus the storage + route shape: R2 uploads with
// read-back, metadata rows, range streaming, type-spec scoping and confirm
// dialogs. Run with the rest of the guard suite.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BACKEND_DIR, FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const read = (...p) => readFileSync(join(...p), 'utf8');
const be = (...p) => read(BACKEND_DIR, ...p);
const fe = (...p) => read(FRONTEND_SRC, ...p);

const beLinks = await import(pathToFileURL(bundleToFile(join(BACKEND_DIR, 'src', 'automations', 'product-line', 'attachment-links.ts'))).href);
const feLinks = await import(pathToFileURL(bundleToFile(join(FRONTEND_SRC, 'product-line', 'attachment-links.ts'))).href);

const FIXTURES = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  'https://youtu.be/dQw4w9WgXcQ',
  'https://youtube.com/shorts/dQw4w9WgXcQ',
  'https://www.youtube.com/live/dQw4w9WgXcQ',
  'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view?usp=sharing',
  'https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz',
  'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz',
  'https://example.com/photo.png',
  'https://example.com/drawing.pdf?download=1',
  'https://example.com/demo.mp4',
  'https://example.com/page',
  'drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz/view',
];

describe('product-line attachment link parser', () => {
  it('recognises YouTube watch/shorts/live and youtu.be links', () => {
    for (const url of FIXTURES.slice(0, 4)) {
      const out = beLinks.parseAttachmentLink(url);
      assert.equal(out.provider, 'youtube', url);
      assert.equal(out.kind, 'video', url);
      assert.equal(out.embedUrl, 'https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0');
      assert.equal(out.downloadUrl, '');
      assert.match(out.previewUrl, /i\.ytimg\.com/);
    }
  });

  it('recognises Google Drive file/open/uc links and derives preview + download', () => {
    for (const url of FIXTURES.slice(4, 7)) {
      const out = beLinks.parseAttachmentLink(url);
      assert.equal(out.provider, 'drive', url);
      assert.equal(out.kind, 'file', url);
      assert.match(out.embedUrl, /\/file\/d\/1AbCdEfGhIjKlMnOpQrStUvWxYz\/preview/);
      assert.match(out.downloadUrl, /uc\?export=download&id=1AbCdEfGhIjKlMnOpQrStUvWxYz/);
    }
  });

  it('classifies direct image / PDF / video URLs and leaves other links generic', () => {
    assert.equal(beLinks.parseAttachmentLink('https://example.com/photo.png').kind, 'image');
    assert.equal(beLinks.parseAttachmentLink('https://example.com/drawing.pdf?download=1').kind, 'pdf');
    assert.equal(beLinks.parseAttachmentLink('https://example.com/demo.mp4').kind, 'video');
    const generic = beLinks.parseAttachmentLink('https://example.com/page');
    assert.equal(generic.provider, 'generic');
    assert.equal(generic.kind, 'link');
    assert.equal(generic.downloadUrl, '');
  });

  it('rejects unsafe protocols and accepts bare hosts', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,hi', '']) {
      assert.throws(() => beLinks.parseAttachmentLink(bad), /link|valid|http/i);
    }
    assert.equal(beLinks.parseAttachmentLink('youtu.be/dQw4w9WgXcQ').provider, 'youtube');
  });

  it('classifies uploaded files and keeps SVG as a safe download', () => {
    assert.equal(beLinks.classifyAttachmentFile('a.png', 'image/png'), 'image');
    assert.equal(beLinks.classifyAttachmentFile('a.pdf', 'application/pdf'), 'pdf');
    assert.equal(beLinks.classifyAttachmentFile('a.mp4', 'video/mp4'), 'video');
    assert.equal(beLinks.classifyAttachmentFile('a.svg', 'image/svg+xml'), 'file');
    assert.equal(beLinks.classifyAttachmentFile('a.dwg', ''), 'file');
  });

  it('FE and BE mirrors produce identical results', () => {
    for (const url of FIXTURES) {
      assert.deepEqual(feLinks.parseAttachmentLink(url), beLinks.parseAttachmentLink(url), url);
    }
    for (const [name, mime] of [['a.png', 'image/png'], ['a.pdf', ''], ['a.svg', 'image/svg+xml'], ['a.zip', 'application/zip']]) {
      assert.equal(feLinks.classifyAttachmentFile(name, mime), beLinks.classifyAttachmentFile(name, mime));
    }
  });
});

describe('product-line attachments persistence + routes', () => {
  it('migration and schema add the table + optional type spec key', () => {
    const mig = be('migrations', '0281_product_attachments.sql');
    assert.match(mig, /ALTER TABLE "ProductItem" ADD COLUMN "typeSpecKey"/);
    assert.match(mig, /CREATE TABLE IF NOT EXISTS "ProductAttachment"/);
    const schema = be('prisma', 'schema.prisma');
    assert.match(schema, /model ProductAttachment/);
    assert.match(schema, /typeSpecKey String/);
    const shim = be('src', 'shared', 'd1-prisma.ts');
    assert.match(shim, /get productAttachment\(\)/);
    assert.match(shim, /ProductAttachment: \['createdAt', 'updatedAt'\]/);
    assert.match(shim, /ProductAttachment: 'id'/);
    assert.match(shim, /attachments: \{ model: 'ProductAttachment'/);
  });

  it('upload route stores bytes in R2 with read-back, link route validates, file route streams ranges', () => {
    const route = be('src', 'worker', 'routes', 'product-line-attachments.ts');
    assert.match(route, /registerProductLineAttachmentRoutes/);
    assert.match(route, /requireAttachmentRead/);
    assert.match(route, /requireAttachmentWrite/);
    assert.match(route, /ENQUIRY_FILES\.put\(/);
    assert.match(route, /ENQUIRY_FILES\.head\(/);
    assert.match(route, /PREFIX = 'product-line\/'/);
    assert.match(route, /safePid\(productId\)/);
    assert.match(route, /Accept-Ranges/);
    assert.match(route, /Content-Range/);
    assert.match(route, /X-Content-Type-Options/);
    assert.match(route, /inlineSafe/);
    const productRoutes = be('src', 'worker', 'routes', 'product-line.ts');
    assert.match(productRoutes, /registerProductLineAttachmentRoutes\(app\)/);
    assert.match(productRoutes, /deleteProduct\(c\.req\.param\('id'\) \?\? '', async \(keys\)/);
  });

  it('attachment writes validate type scope and block unsafe deletes', () => {
    const domain = be('src', 'automations', 'product-line', 'attachments.ts');
    assert.match(domain, /assertAttachmentScope/);
    assert.match(domain, /typeSpecKey/);
    assert.match(domain, /must match the product type spec/);
    assert.match(domain, /remove type-scoped attachments before changing the type spec/);
    assert.match(domain, /remove them before deleting this spec/);
    const update = be('src', 'automations', 'product-line', 'update.ts');
    assert.match(update, /resolveTypeSpecKey/);
    assert.match(update, /assertSpecAttachmentsRemovable/);
    assert.match(update, /removeProductAttachmentRows/);
  });

  it('Product Editor exposes the media library and confirms deletes', () => {
    const library = fe('components', 'attachments', 'AttachmentLibrary.tsx');
    assert.match(library, /ConfirmDialog/);
    assert.match(library, /Delete this attachment\?/);
    assert.match(library, /Upload files/);
    assert.match(library, /Add link/);
    const panel = fe('components', 'product-line', 'ProductAttachments.tsx');
    assert.match(panel, /AttachmentLibrary/);
    assert.match(panel, /useProductAttachments/);
    assert.doesNotMatch(panel, /\bfetch\(/);
    const editor = fe('components', 'product-line', 'ProductEditor.tsx');
    assert.match(editor, /<ProductAttachments/);
    const products = fe('components', 'product-line', 'ProductsTab.tsx');
    assert.match(products, /canEditAttachments=\{canEdit\}/);
    assert.match(products, /attachmentCount/);
  });
});
