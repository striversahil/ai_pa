// Maps between the chip editor on screen and the saved `{{field}}` template.
export function serializeEditor(root: HTMLElement): string {
  let out = '';
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) { out += node.textContent ?? ''; return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.dataset.raw) { out += el.dataset.raw; return; }
    if (el.tagName === 'BR') { out += '\n'; return; }
    const block = el.tagName === 'DIV' || el.tagName === 'P';
    if (block && out && !out.endsWith('\n')) out += '\n';
    el.childNodes.forEach(visit);
  };
  root.childNodes.forEach(visit);
  return out.replace(/\n$/, '');
}

function nodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? '').length;
  const el = node as HTMLElement;
  if (el.dataset?.raw) return el.dataset.raw.length;
  if (el.tagName === 'BR') return 1;
  let total = 0;
  node.childNodes.forEach((child) => { total += nodeLength(child); });
  return total;
}

export function sourceOffset(root: HTMLElement, container: Node, offset: number): number {
  let total = 0;
  const visit = (node: Node): boolean => {
    if (node === container) {
      if (node.nodeType === Node.TEXT_NODE) { total += offset; return true; }
      for (let i = 0; i < offset && i < node.childNodes.length; i++) total += nodeLength(node.childNodes[i]);
      return true;
    }
    if (node.nodeType === Node.TEXT_NODE) { total += (node.textContent ?? '').length; return false; }
    const el = node as HTMLElement;
    if (el.dataset?.raw) { total += el.dataset.raw.length; return false; }
    if (el.tagName === 'BR') { total += 1; return false; }
    for (let i = 0; i < node.childNodes.length; i++) if (visit(node.childNodes[i])) return true;
    return false;
  };
  visit(root);
  return total;
}

function rangeAt(root: HTMLElement, offset: number): Range {
  const range = document.createRange();
  let remaining = Math.max(0, offset);
  const walk = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = (node.textContent ?? '').length;
      if (remaining <= length) { range.setStart(node, remaining); return true; }
      remaining -= length; return false;
    }
    const el = node as HTMLElement;
    const length = el.dataset?.raw ? el.dataset.raw.length : el.tagName === 'BR' ? 1 : 0;
    if (length) {
      if (remaining <= 0) { range.setStartBefore(el); return true; }
      if (remaining <= length && el.dataset?.raw) { range.setStartAfter(el); return true; }
      remaining -= length; return false;
    }
    for (let i = 0; i < node.childNodes.length; i++) if (walk(node.childNodes[i])) return true;
    return false;
  };
  if (walk(root)) range.collapse(true);
  else { range.selectNodeContents(root); range.collapse(false); }
  return range;
}

export function placeCaret(root: HTMLElement, offset: number) {
  const selection = window.getSelection();
  const range = rangeAt(root, offset);
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Template offset for a point the browser resolved to `node`/`offset`. A chip is never split. */
export function pointOffset(root: HTMLElement, node: Node, offset: number, x: number): number {
  for (let at: Node | null = node; at && at !== root; at = at.parentNode) {
    const chip = at as HTMLElement;
    if (!chip.dataset?.raw) continue;
    const box = chip.getBoundingClientRect(), index = Array.prototype.indexOf.call(chip.parentNode!.childNodes, chip);
    return sourceOffset(root, chip.parentNode!, x < box.left + box.width / 2 ? index : index + 1);
  }
  return sourceOffset(root, node, offset);
}

/** Where a field dropped at this screen position goes; points outside use the nearest edge. */
export function dropOffset(root: HTMLElement, clientX: number, clientY: number): number {
  const box = root.getBoundingClientRect();
  const x = Math.min(Math.max(clientX, box.left + 3), box.right - 3), y = Math.min(Math.max(clientY, box.top + 3), box.bottom - 3);
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  const range = doc.caretRangeFromPoint?.(x, y), position = range ? null : doc.caretPositionFromPoint?.(x, y);
  const node = range?.startContainer ?? position?.offsetNode;
  if (!node || !root.contains(node)) return nodeLength(root);
  return pointOffset(root, node, range?.startOffset ?? position!.offset, x);
}

/** Screen box of the insertion point, also beside chips where a range has no box of its own. */
export function caretBox(root: HTMLElement, offset: number): { left: number; top: number; height: number } {
  const range = rangeAt(root, offset), own = range.getClientRects()[0];
  if (own?.height) return { left: own.left, top: own.top, height: own.height };
  const edge = (node: Node | undefined, end: boolean) => {
    if (!node) return undefined;
    const around = document.createRange();
    around.selectNode(node);
    const boxes = around.getClientRects(), box = boxes[end ? boxes.length - 1 : 0];
    return box?.height ? { left: end ? box.right + 1 : box.left - 2, top: box.top, height: box.height } : undefined;
  };
  const children = range.startContainer.childNodes;
  const beside = edge(children[range.startOffset - 1], true) ?? edge(children[range.startOffset], false);
  if (beside) return beside;
  const box = root.getBoundingClientRect(), style = getComputedStyle(root), height = parseFloat(style.lineHeight) || 18;
  return { left: box.left + parseFloat(style.paddingLeft) + 1, top: box.top + parseFloat(style.paddingTop), height };
}

export function chipClasses(status: 'resolved' | 'invalid' | 'unavailable') {
  if (status === 'resolved') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-teal-500/45 bg-teal-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-teal-700 dark:text-teal-300';
  if (status === 'invalid') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-rose-500/50 bg-rose-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-rose-600 dark:text-rose-300';
  return 'inline-flex max-w-full items-center gap-1 rounded-md border border-slate-400/45 bg-slate-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-slate-500 dark:text-slate-300';
}
