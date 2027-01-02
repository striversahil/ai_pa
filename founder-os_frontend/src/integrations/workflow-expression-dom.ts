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

export function placeCaret(root: HTMLElement, offset: number) {
  const range = document.createRange();
  let remaining = Math.max(0, offset);
  let placed = false;
  const walk = (node: Node): boolean => {
    if (node.nodeType === Node.TEXT_NODE) {
      const length = (node.textContent ?? '').length;
      if (remaining <= length) { range.setStart(node, remaining); range.collapse(true); placed = true; return true; }
      remaining -= length; return false;
    }
    const el = node as HTMLElement;
    if (el.dataset?.raw) {
      const length = el.dataset.raw.length;
      if (remaining <= length) { range.setStartAfter(el); range.collapse(true); placed = true; return true; }
      remaining -= length; return false;
    }
    if (el.tagName === 'BR') {
      if (remaining <= 0) { range.setStartBefore(el); range.collapse(true); placed = true; return true; }
      remaining -= 1; return false;
    }
    for (let i = 0; i < node.childNodes.length; i++) if (walk(node.childNodes[i])) return true;
    return false;
  };
  walk(root);
  if (!placed) { range.selectNodeContents(root); range.collapse(false); }
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

export function chipClasses(status: 'resolved' | 'invalid' | 'unavailable') {
  if (status === 'resolved') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-teal-500/45 bg-teal-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-teal-700 dark:text-teal-300';
  if (status === 'invalid') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-rose-500/50 bg-rose-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-rose-600 dark:text-rose-300';
  return 'inline-flex max-w-full items-center gap-1 rounded-md border border-slate-400/45 bg-slate-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-slate-500 dark:text-slate-300';
}
