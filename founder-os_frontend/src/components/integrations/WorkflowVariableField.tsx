"use client";
import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Braces } from 'lucide-react';
import { inputClass, textareaClass } from './gateway-ui';
import { VisualFieldContext } from './WorkflowVisualContext';
import { WorkflowVariablePicker } from './WorkflowVariablePicker';
import { WorkflowVariableTransform } from './WorkflowVariableTransform';
import {
  formatVariable, insertVariableAt, parseExpression, plainFromTemplate, removeVariableAt,
  type ExpressionVariable,
} from '@/integrations/workflow-expression';

function serializeEditor(root: HTMLElement): string {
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

function sourceOffset(root: HTMLElement, container: Node, offset: number): number {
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

function placeCaret(root: HTMLElement, offset: number) {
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

function chipClasses(status: 'resolved' | 'invalid' | 'unavailable') {
  if (status === 'resolved') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-teal-500/45 bg-teal-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-teal-700 dark:text-teal-300';
  if (status === 'invalid') return 'inline-flex max-w-full items-center gap-1 rounded-md border border-rose-500/50 bg-rose-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-rose-600 dark:text-rose-300';
  return 'inline-flex max-w-full items-center gap-1 rounded-md border border-slate-400/45 bg-slate-500/10 px-1.5 py-0.5 align-baseline text-[11px] font-medium text-slate-500 dark:text-slate-300';
}

type EditorKind = 'text' | 'number' | 'integer';
function VisualValueEditor({ label, value: rawValue, change, multiline = false, kind = 'text' }: {
  label: string; value: string | number; change: (value: string | number) => void; multiline?: boolean; kind?: EditorKind;
}) {
  const visual = useContext(VisualFieldContext)!;
  const readOnly = !!visual.readOnly;
  const value = typeof rawValue === 'number' ? String(rawValue) : String(rawValue ?? '');
  const lastEmit = useRef<string | null>(null);
  function emit(next: string) {
    lastEmit.current = next;
    if (kind === 'text' || /{{|}}/.test(next)) { change(next); return; }
    const numeric = Number(next);
    change(next.trim() !== '' && Number.isFinite(numeric) ? numeric : next);
  }
  const [mode, setMode] = useState<'fixed' | 'variable'>(() => /{{|}}/.test(value) ? 'variable' : 'fixed');
  const [fixedText, setFixedText] = useState(() => /{{|}}/.test(value) ? plainFromTemplate(value, (v) => v.path) : value);
  const fixedDirty = useRef(false);
  const savedVariable = useRef(value);
  const savedPlain = useRef(fixedText);
  const editorRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const changeRef = useRef(emit);
  valueRef.current = value;
  changeRef.current = emit;
  const lastCaret = useRef<number | null>(null);
  const focusAfter = useRef(false);
  const [pickerOpen, picker] = useState(false);
  const [editIndex, setEditIndex] = useState<number | null>(null);

  useEffect(() => {
    if (mode === 'fixed' && fixedText !== value && !/{{|}}/.test(value) && value !== lastEmit.current) {
      setFixedText(value);
    }
  }, [mode, value, fixedText]);

  const resolution = visual.preview?.rendered.find((item) => item.text === value);
  const parsed = useMemo(() => parseExpression(value), [value]);
  const variables = parsed.parts.filter((part) => part.type === 'variable');
  const hasVariables = variables.length > 0;
  useEffect(() => { if (editIndex !== null && editIndex >= variables.length) setEditIndex(null); }, [editIndex, variables.length]);
  const fields = visual.fields;
  const pathLabel = (path: string) => fields.find((field) => field.path === path);
  const shortLabel = (path: string) => {
    const match = pathLabel(path);
    const raw = match?.label ? match.label.split('›').pop()!.trim() : path.split('.').pop() || path;
    return raw.replace(/^\[(\d+)\]$/, 'Item $1');
  };
  const statusFor = (index: number) => {
    if (!resolution) return 'unavailable' as const;
    return resolution.variables?.[index]?.state || 'unavailable';
  };

  function rememberCaret() {
    const el = editorRef.current;
    const selection = window.getSelection();
    if (!el || !selection?.rangeCount) return;
    const range = selection.getRangeAt(0);
    if (!el.contains(range.startContainer)) return;
    lastCaret.current = sourceOffset(el, range.startContainer, range.startOffset);
  }

  useEffect(() => {
    if (mode !== 'variable') return;
    const el = editorRef.current;
    if (!el) return;
    const refresh = () => {
      el.querySelectorAll<HTMLElement>('[data-variable-index]').forEach((chip) => {
        const index = Number(chip.dataset.variableIndex);
        const status = statusFor(index);
        chip.className = chipClasses(status);
        const variableResolution = resolution?.variables?.[index];
        chip.title = `${parsed.parts.filter((part) => part.type === 'variable')[index]?.raw || ''}${variableResolution?.reason ? ` — ${variableResolution.reason}` : ''}`;
      });
    };
    if (serializeEditor(el) === value && el.childNodes.length) { refresh(); return; }
    el.replaceChildren();
    let variableIndex = 0;
    for (const part of parsed.parts) {
      if (part.type === 'text') {
        el.appendChild(document.createTextNode(part.text));
        continue;
      }
      const index = variableIndex++;
      const status = statusFor(index);
      const chip = document.createElement('span');
      chip.dataset.raw = part.raw;
      chip.dataset.variableIndex = String(index);
      chip.contentEditable = 'false';
      chip.className = chipClasses(status);
      const variableResolution = resolution?.variables?.[index];
      chip.title = `${part.raw}${variableResolution?.reason ? ` — ${variableResolution.reason}` : ''}`;
      const text = document.createElement('span');
      text.className = 'max-w-[220px] truncate';
      text.textContent = shortLabel(part.path) + (part.operations.length ? ' · fx' : '');
      chip.appendChild(text);
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.index = String(index);
      remove.setAttribute('aria-label', `Remove ${shortLabel(part.path)}`);
      remove.className = 'rounded p-0.5 opacity-70 hover:bg-black/10 hover:opacity-100';
      remove.innerHTML = '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M18 6 6 18M6 6l12 12"/></svg>';
      chip.appendChild(remove);
      el.appendChild(chip);
    }
    if (focusAfter.current) {
      focusAfter.current = false;
      el.focus();
      placeCaret(el, lastCaret.current ?? value.length);
    }
  }, [value, mode, parsed, resolution, visual.fields]);

  useEffect(() => {
    function click(event: Event) {
      const target = event.target as HTMLElement | null;
      const el = editorRef.current;
      if (!el || !target || !el.contains(target)) return;
      const button = target.closest?.('[data-index]') as HTMLElement | null;
      if (button) {
        event.preventDefault();
        event.stopImmediatePropagation();
        focusAfter.current = true;
        changeRef.current(removeVariableAt(valueRef.current, Number(button.dataset.index)));
        requestAnimationFrame(() => editorRef.current?.focus());
        return;
      }
      const chip = target.closest?.('[data-variable-index]') as HTMLElement | null;
      if (chip) {
        event.preventDefault();
        setEditIndex(Number(chip.dataset.variableIndex));
      }
    }
    const el = editorRef.current;
    el?.addEventListener('click', click);
    return () => el?.removeEventListener('click', click);
  }, [mode]);

  function insertAtCaret(path: string) {
    const offset = lastCaret.current ?? valueRef.current.length;
    lastCaret.current = offset + formatVariable(path).length;
    focusAfter.current = true;
    changeRef.current(insertVariableAt(valueRef.current, path, offset));
    picker(false);
    requestAnimationFrame(() => editorRef.current?.focus());
  }

  function toFixed() {
    savedVariable.current = value;
    const plain = plainFromTemplate(value, (variable: ExpressionVariable) => {
      const index = parsed.parts.filter((p) => p.type === 'variable').indexOf(variable);
      const resolved = resolution?.variables?.[index];
      if (resolution?.status === 'resolved' && resolved) return resolved.value;
      return variable.path;
    });
    savedPlain.current = plain;
    fixedDirty.current = false;
    setFixedText(plain);
    setEditIndex(null);
    setMode('fixed');
    emit(plain);
  }

  function toVariable() {
    setMode('variable');
    if (!fixedDirty.current && fixedText === savedPlain.current && savedVariable.current !== value) emit(savedVariable.current);
    else emit(fixedText);
  }

  return <div className="space-y-1.5" onDragOver={(event) => { if (!readOnly && event.dataTransfer.types.includes('application/workflow-field')) event.preventDefault(); }}
    onDrop={(event) => {
      if (readOnly) return;
      const path = event.dataTransfer.getData('application/workflow-field');
      if (!path) return;
      event.preventDefault();
      if (mode === 'fixed') {
        const next = insertVariableAt(valueRef.current, path, valueRef.current.length);
        savedVariable.current = next;
        lastCaret.current = next.length;
        focusAfter.current = true;
        setEditIndex(null);
        setMode('variable');
        changeRef.current(next);
        return;
      }
      let offset = lastCaret.current ?? valueRef.current.length;
      try {
        const doc = document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range; caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } };
        const range = doc.caretRangeFromPoint?.(event.clientX, event.clientY);
        const point = !range ? doc.caretPositionFromPoint?.(event.clientX, event.clientY) : undefined;
        if (range && editorRef.current?.contains(range.startContainer)) offset = sourceOffset(editorRef.current, range.startContainer, range.startOffset);
        else if (point && editorRef.current?.contains(point.offsetNode)) offset = sourceOffset(editorRef.current, point.offsetNode, point.offset);
      } catch { /* fall back to last caret */ }
      lastCaret.current = offset;
      insertAtCaret(path);
    }}>
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium">{label}</span>
      <div className="inline-flex rounded-md border border-[var(--border-card)] p-0.5 text-[10px]" role="group" aria-label={`${label} mode`}>
        <button type="button" disabled={readOnly} aria-pressed={mode === 'fixed'} className={`rounded px-1.5 py-0.5 ${mode === 'fixed' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
          onClick={() => { if (mode !== 'fixed') toFixed(); }}>Fixed</button>
        <button type="button" disabled={readOnly} aria-pressed={mode === 'variable'} className={`rounded px-1.5 py-0.5 ${mode === 'variable' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
          onClick={() => { if (mode !== 'variable') toVariable(); }}>Variable</button>
      </div>
    </div>
    {mode === 'fixed' ? (
      kind !== 'text'
        ? <input aria-label={label} disabled={readOnly} type="number" step="any" className={inputClass} value={fixedText} onChange={(event) => {
          fixedDirty.current = true;
          const raw = event.target.value;
          const next = raw === '' ? 0 : Number(raw);
          setFixedText(raw === '' ? '0' : raw);
          emit(Number.isFinite(next) ? String(next) : raw);
        }} />
        : multiline
          ? <textarea aria-label={label} disabled={readOnly} rows={4} className={textareaClass} value={fixedText} onChange={(event) => { fixedDirty.current = true; setFixedText(event.target.value); emit(event.target.value); }} />
          : <input aria-label={label} disabled={readOnly} className={inputClass} value={fixedText} onChange={(event) => { fixedDirty.current = true; setFixedText(event.target.value); emit(event.target.value); }} />
    ) : (
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] opacity-60">Mix text and variables; drag a field from Input or use the picker.</span>
          <button type="button" disabled={readOnly} aria-expanded={pickerOpen} className="inline-flex shrink-0 items-center gap-1 text-indigo-500 disabled:opacity-50" onClick={() => { picker(!pickerOpen); setEditIndex(null); }}>
            <Braces size={13} /> Insert variable
          </button>
        </div>
        <div ref={editorRef} role="textbox" aria-label={label} aria-multiline={multiline} aria-readonly={readOnly} tabIndex={readOnly ? -1 : 0}
          contentEditable={!readOnly} suppressContentEditableWarning
          className={`${multiline ? textareaClass : inputClass} min-h-9 cursor-text overflow-auto whitespace-pre-wrap break-words`}
          onInput={(event) => {
            const next = serializeEditor(event.currentTarget);
            rememberCaret();
            if (next !== valueRef.current) changeRef.current(next);
          }}
          onFocus={() => { if (lastCaret.current === null) lastCaret.current = valueRef.current.length; }}
          onKeyUp={rememberCaret}
          onMouseUp={rememberCaret}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !multiline) event.preventDefault();
            if (event.key === 'Backspace' || event.key === 'Delete') requestAnimationFrame(rememberCaret);
          }} />
        {pickerOpen && !readOnly && <WorkflowVariablePicker fields={fields} onPick={insertAtCaret} onClose={() => picker(false)} />}
      </div>
    )}
    {mode === 'variable' && editIndex !== null && variables[editIndex] && !readOnly && <WorkflowVariableTransform source={value} index={editIndex} change={emit} onClose={() => setEditIndex(null)} />}
    {mode === 'variable' && hasVariables && <div aria-live="polite" className={`rounded-lg p-2 whitespace-pre-wrap break-words ${
      resolution?.status === 'invalid' ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300'
        : resolution?.status === 'resolved' ? 'bg-teal-500/10 text-teal-700 dark:text-teal-300'
          : 'bg-amber-500/10 text-amber-700 dark:text-amber-200'}`}>
      {!resolution ? 'Preview will appear after the earlier steps are tested.'
        : resolution.status === 'resolved' ? `Preview · ${resolution.value}`
          : resolution.status === 'unavailable' ? `Waiting · ${resolution.error || 'earlier node has not run yet'}`
            : `Invalid · ${resolution.error || 'reference does not resolve'}`}
    </div>}
  </div>;
}

export function VisualExpressionField(props: { label: string; value: string; change: (value: string) => void; multiline?: boolean }) {
  return <VisualValueEditor {...props} change={(next) => props.change(String(next))} />;
}

export function VisualNumberField({ label, value, change }: {
  label: string; value: number | string | undefined; change: (value: number | string) => void;
}) {
  const visual = useContext(VisualFieldContext);
  const text = typeof value === 'number' ? String(value) : String(value ?? '');
  if (!visual) return <label>{label}<input aria-label={label} className={inputClass} type="number" step="any" value={text}
    onChange={(event) => change(event.target.value === '' ? 0 : Number(event.target.value))} /></label>;
  return <VisualValueEditor label={label} value={text} change={change} kind="number" />;
}
