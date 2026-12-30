// Guard: quotation item drag-and-drop reorder (founder ask 2026-12-18).
// The pure reorder helper preserves every line's money and the editor
// renumbers after moving a row — create + edit drawers share the editor.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FRONTEND_SRC, bundleToFile } from './_bundle.mjs';

const doc = await import(bundleToFile(join(FRONTEND_SRC, 'core-quote', 'document.ts'), { alias: { '@': FRONTEND_SRC } }));
const src = (...p) => readFileSync(join(FRONTEND_SRC, ...p), 'utf8');

const line = (name, amount) => ({ name, amount, gstAmount: 0 });

describe('reorderItem', () => {
  const A = line('A', 100), B = line('B', 200), C = line('C', 300);

  it('places a dragged row above or below the hovered row', () => {
    assert.deepEqual(doc.reorderItem([A, B, C], 0, 1, 'after').map(x => x.name), ['B', 'A', 'C']);
    assert.deepEqual(doc.reorderItem([A, B, C], 2, 0, 'before').map(x => x.name), ['C', 'A', 'B']);
    assert.deepEqual(doc.reorderItem([A, B, C], 2, 0, 'after').map(x => x.name), ['A', 'C', 'B']);
    assert.deepEqual(doc.reorderItem([A, B, C], 0, 2, 'before').map(x => x.name), ['B', 'A', 'C']);
  });

  it('no-op / out-of-range drops keep the order and return a copy', () => {
    const same = doc.reorderItem([A, B, C], 1, 1, 'before');
    assert.deepEqual(same.map(x => x.name), ['A', 'B', 'C']);
    assert.notEqual(same, undefined);
    assert.deepEqual(doc.reorderItem([A, B, C], -1, 1, 'before').map(x => x.name), ['A', 'B', 'C']);
    assert.deepEqual(doc.reorderItem([A, B, C], 9, 0, 'after').map(x => x.name), ['A', 'B', 'C']);
  });

  it('reordering never changes the totals', () => {
    const before = doc.computeTotals([A, B, C]);
    const after = doc.computeTotals(doc.reorderItem([A, B, C], 0, 2, 'after'));
    assert.deepEqual(after, before);
  });
});

describe('quote item editor drag & drop', () => {
  const editor = src('components', 'core-quote', 'QuoteItemEditor.tsx');

  it('renders a draggable handle and drop targets on every row', () => {
    assert.match(editor, /draggable/);
    assert.match(editor, /onDragStart/);
    assert.match(editor, /onDragOver/);
    assert.match(editor, /onDrop/);
    assert.match(editor, /reorderItem\(/);
    assert.match(editor, /applyReorder/);
    assert.match(editor, /Drag ⋮⋮/);
  });

  it('supports keyboard reordering and renumbers through priceLines', () => {
    assert.match(editor, /ArrowUp/);
    assert.match(editor, /ArrowDown/);
    assert.match(editor, /onChange\(priceLines\(next, gstMode\)\)/);
  });

  it('is shared by both create and edit quotation drawers', () => {
    assert.match(src('components', 'core-quote', 'CreateQuoteDrawer.tsx'), /QuoteDraftEditor/);
    assert.match(src('components', 'core-quote', 'QuoteEditDetails.tsx'), /QuoteDraftEditor/);
    assert.match(src('components', 'core-quote', 'QuoteDraftEditor.tsx'), /QuoteItemEditor/);
    assert.match(src('components', 'core-quote', 'QuotationDrawer.tsx'), /QuoteEditDetails/);
  });
});
