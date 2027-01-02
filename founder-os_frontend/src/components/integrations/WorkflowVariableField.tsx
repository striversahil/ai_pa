"use client";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Braces } from 'lucide-react';
import { inputClass, textareaClass } from './gateway-ui';
import { VisualFieldContext } from './WorkflowVisualContext';
import { useFieldDrag, useFieldDrop } from './WorkflowFieldDrag';
import { WorkflowVariablePicker } from './WorkflowVariablePicker';
import { WorkflowVariableTransform } from './WorkflowVariableTransform';
import { useSuggest } from './WorkflowSuggest';
import { closeOpen, openAt, unfinished } from '@/integrations/workflow-suggest';
import {
  formatVariable, insertVariableAt, parseExpression, plainFromTemplate, removeVariableAt,
  type ExpressionVariable,
} from '@/integrations/workflow-expression';
import { isCallText } from '@/integrations/workflow-methods';
import { caretBox, chipClasses, dropOffset, placeCaret, serializeEditor, sourceOffset } from '@/integrations/workflow-expression-dom';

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
  const dragging = !!useFieldDrag().field && !readOnly;
  const [hover, setHover] = useState<{ x: number; y: number; height: number } | null>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  // A fixed number has no sensible middle: a dropped field replaces it.
  const replaces = mode === 'fixed' && kind !== 'text';
  // Under a dragged field, fixed text shows as the chip editor so both modes
  // share one insertion point.
  const showEditor = mode === 'variable' || (!!hover && !replaces);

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
  // Put text and caret in place together; the chips are redrawn from the value.
  function place(next: string, caret: number) {
    lastCaret.current = caret;
    focusAfter.current = true;
    changeRef.current(next);
  }
  const assist = useSuggest(fields, (item, from, to) => place(valueRef.current.slice(0, from) + item.insert + valueRef.current.slice(to), from + item.caret));
  function offer(text: string) {
    const caret = lastCaret.current, start = caret === null ? null : openAt(text, caret);
    assist.update(start === null ? null : text.slice(start, caret!), start ?? 0);
  }
  function finishTyping() {
    const done = closeOpen(valueRef.current, lastCaret.current ?? 0);
    if (done) { assist.close(); place(done.text, done.caret); }
    return !!done;
  }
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
    if (!showEditor) return;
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
    // A hand-typed {{field}} becomes a chip as soon as it is closed.
    const typed = [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && /{{[^{}]*}}/.test(node.textContent || ''));
    if (serializeEditor(el) === value && el.childNodes.length && !typed) { refresh(); return; }
    if (typed && document.activeElement === el) focusAfter.current = true;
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
      const calls = part.operations.filter(isCallText).join('');
      text.textContent = shortLabel(part.path) + calls + (part.operations.length && !calls ? ' · fx' : '');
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
  }, [value, mode, showEditor, parsed, resolution, visual.fields]);

  // After the chips are drawn, show where a drop would land.
  useEffect(() => {
    const el = editorRef.current, bar = caretRef.current;
    if (!hover || !el || !bar) return;
    const box = caretBox(el, dropOffset(el, hover.x, hover.y)), frame = bar.offsetParent!.getBoundingClientRect();
    Object.assign(bar.style, { left: `${box.left - frame.left}px`, top: `${box.top - frame.top}px`, height: `${box.height}px` });
  }, [hover, value]);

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

  function typeFixed(next: string, caret: number | null) {
    fixedDirty.current = true;
    setFixedText(next);
    if (!next.includes('{{')) { emit(next); return; }
    savedVariable.current = next; // typing {{ starts an expression
    setMode('variable');
    place(next, caret ?? next.length);
  }

  const rootRef = useRef<HTMLDivElement | null>(null);
  const { ref: dropRef, ...dropProps } = useFieldDrop(readOnly ? null : {
    over: (x, y) => setHover((old) => old && old.x === x && old.y === y ? old
      : { x, y, height: old?.height ?? rootRef.current?.querySelector<HTMLElement>('input,textarea')?.offsetHeight ?? 0 }),
    leave: () => setHover(null),
    drop: ({ path }, x, y) => {
      const current = replaces ? '' : valueRef.current;
      const offset = !replaces && editorRef.current ? dropOffset(editorRef.current, x, y) : current.length;
      const next = insertVariableAt(current, path, offset);
      lastCaret.current = offset + formatVariable(path).length;
      focusAfter.current = true;
      setEditIndex(null);
      if (mode === 'fixed') { savedVariable.current = next; setMode('variable'); }
      changeRef.current(next);
    },
  });
  const attachRoot = useCallback((element: HTMLDivElement | null) => {
    rootRef.current = element;
    return dropRef(element);
  }, [dropRef]);
  // Inset, so a scrolling pane never clips it.
  const glow = hover ? 'ring-2 ring-inset ring-teal-500' : dragging ? 'ring-1 ring-inset ring-teal-500/70' : '';
  // Keyed apart: React must never reuse the hand-drawn chip editor as another row.
  const editor = <div key="chips" className="relative">
    <div ref={editorRef} role="textbox" aria-label={label} aria-multiline={multiline} aria-readonly={readOnly} tabIndex={readOnly ? -1 : 0}
      contentEditable={!readOnly} suppressContentEditableWarning style={mode === 'fixed' ? { minHeight: hover?.height } : undefined}
      className={`${multiline ? textareaClass : inputClass} ${glow} min-h-9 cursor-text overflow-auto whitespace-pre-wrap break-words`}
      onInput={(event) => {
        const next = serializeEditor(event.currentTarget);
        rememberCaret();
        if (next !== valueRef.current) changeRef.current(next);
        offer(next);
      }}
      onBlur={() => { assist.close(); if (unfinished(valueRef.current)) { finishTyping(); focusAfter.current = false; } }}
      onFocus={() => { if (lastCaret.current === null) lastCaret.current = valueRef.current.length; }}
      onKeyUp={(event) => { rememberCaret(); if (/^(Arrow(Left|Right)|Home|End)$/.test(event.key)) offer(valueRef.current); }}
      onMouseUp={() => { rememberCaret(); offer(valueRef.current); }}
      onKeyDown={(event) => {
        if (assist.onKeyDown(event)) return;
        if (event.key === 'Enter' && finishTyping()) { event.preventDefault(); return; }
        if (event.key === 'Enter' && !multiline) event.preventDefault();
        if (event.key === 'Backspace' || event.key === 'Delete') requestAnimationFrame(rememberCaret);
      }} />
    {assist.list}
    {hover && <div ref={caretRef} aria-hidden="true" data-testid="workflow-drop-caret" className="pointer-events-none absolute w-0.5 rounded-full bg-teal-500 shadow-[0_0_0_2px_rgba(20,184,166,.25)]" />}
  </div>;

  return <div ref={attachRoot} {...dropProps} className="space-y-1.5">
    <div className="flex items-center justify-between gap-2">
      <span className="font-medium">{label}</span>
      <div className="inline-flex rounded-md border border-[var(--border-card)] p-0.5 text-[10px]" role="group" aria-label={`${label} mode`}>
        <button type="button" disabled={readOnly} aria-pressed={mode === 'fixed'} className={`rounded px-1.5 py-0.5 ${mode === 'fixed' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
          onClick={() => { if (mode !== 'fixed') toFixed(); }}>Fixed</button>
        <button type="button" disabled={readOnly} aria-pressed={mode === 'variable'} className={`rounded px-1.5 py-0.5 ${mode === 'variable' ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-300' : 'opacity-65'}`}
          onClick={() => { if (mode !== 'variable') toVariable(); }}>Variable</button>
      </div>
    </div>
    {mode === 'fixed' ? showEditor ? editor : (
      kind !== 'text'
        ? <input aria-label={label} disabled={readOnly} type="number" step="any" className={`${inputClass} ${glow}`} value={fixedText} onChange={(event) => {
          fixedDirty.current = true;
          const raw = event.target.value;
          const next = raw === '' ? 0 : Number(raw);
          setFixedText(raw === '' ? '0' : raw);
          emit(Number.isFinite(next) ? String(next) : raw);
        }} />
        : multiline
          ? <textarea aria-label={label} disabled={readOnly} rows={4} className={`${textareaClass} ${glow}`} value={fixedText} onChange={(event) => typeFixed(event.target.value, event.target.selectionStart)} />
          : <input aria-label={label} disabled={readOnly} className={`${inputClass} ${glow}`} value={fixedText} onChange={(event) => typeFixed(event.target.value, event.target.selectionStart)} />
    ) : (
      <div key="variable" className="space-y-1.5">
        <div className="flex items-center justify-between gap-1">
          <span className="text-[10px] opacity-60">Drag a field here, or type {'{{'} then a dot for actions such as .toUpperCase()</span>
          <button type="button" disabled={readOnly} aria-expanded={pickerOpen} className="inline-flex shrink-0 items-center gap-1 text-indigo-500 disabled:opacity-50" onClick={() => { picker(!pickerOpen); setEditIndex(null); }}>
            <Braces size={13} /> Insert variable
          </button>
        </div>
        {editor}
        {pickerOpen && !readOnly && <WorkflowVariablePicker fields={fields} onPick={insertAtCaret} onClose={() => picker(false)} />}
      </div>
    )}
    {hover && replaces && <p className="text-[10px] text-teal-700 dark:text-teal-300">Drop to replace this value</p>}
    {mode === 'variable' && editIndex !== null && variables[editIndex] && !readOnly && <WorkflowVariableTransform source={value} index={editIndex} fields={fields} result={resolution?.variables?.[editIndex]} change={emit} onClose={() => setEditIndex(null)} />}
    {mode === 'variable' && unfinished(value) ? <p className="rounded-lg bg-[var(--bg-input)] p-2 text-[11px] opacity-70">Pick a field, then type a dot to change it. Press Enter or type {'}}'} to finish.</p>
      : mode === 'variable' && hasVariables && <div aria-live="polite" className={`rounded-lg p-2 whitespace-pre-wrap break-words ${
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
