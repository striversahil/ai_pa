// modules/lms/validate-parts.ts — pure field parsers shared by course/module validation.
import type { LmsOption, LmsQuestionInput, LmsQuestionType } from './types';

export const MAX_OPTIONS = 24;
export const MAX_QUESTIONS_PER_ASSESSMENT = 200;

const TYPE_ALIAS: Record<string, LmsQuestionType> = {
  single: 'single_choice', single_choice: 'single_choice', choice: 'single_choice',
  multiple_choice: 'multi_choice', multi: 'multi_choice', multi_choice: 'multi_choice', multiple: 'multi_choice',
  boolean: 'true_false', true_false: 'true_false', truefalse: 'true_false',
  short: 'short_text', short_text: 'short_text', input: 'short_text',
  long: 'long_text', long_text: 'long_text', text: 'long_text', paragraph: 'long_text',
  numeric: 'numeric', number: 'numeric', integer: 'numeric',
};
const QUESTION_TYPES = new Set<LmsQuestionType>([
  'single_choice', 'multi_choice', 'true_false', 'short_text', 'long_text', 'numeric',
]);
const QUESTION_KEYS = [
  'id', 'type', 'prompt', 'question', 'text', 'options', 'correctOptionIds', 'correctAnswer',
  'correctAnswers', 'acceptedAnswers', 'correctValue', 'tolerance', 'unit', 'explanation',
  'requiredForCompletion', 'required', 'points', 'correct',
];

export interface ValidateCtx {
  err(path: string, message: string): void;
  takeId(v: unknown, path: string): string;
  handoff?: boolean;
}

export function obj(v: unknown): Record<string, any> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : null;
}
export function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
export function int(v: unknown, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n)) : 0;
}
export function checkKeys(o: Record<string, any>, allowed: Iterable<string>, path: string, err: ValidateCtx['err']) {
  const set = allowed instanceof Set ? allowed : new Set(allowed);
  for (const key of Object.keys(o)) {
    if (!set.has(key)) err(`${path}.${key}`, `unknown field "${key}"`);
  }
}

function readOptions(v: unknown, path: string, ctx: ValidateCtx): LmsOption[] {
  if (!Array.isArray(v)) return [];
  if (v.length > MAX_OPTIONS) ctx.err(path, `at most ${MAX_OPTIONS} options are allowed`);
  const out: LmsOption[] = [];
  const seen = new Set<string>();
  v.slice(0, MAX_OPTIONS).forEach((r, i) => {
    if (typeof r === 'string') {
      const value = text(r, 300);
      if (!value) { ctx.err(`${path}[${i}]`, 'option needs a label'); return; }
      if (seen.has(value)) { ctx.err(`${path}[${i}]`, `duplicate option "${value}"`); return; }
      seen.add(value);
      out.push({ id: value, label: value });
      return;
    }
    const o = obj(r);
    if (o) checkKeys(o, ['id', 'label'], `${path}[${i}]`, ctx.err);
    const id = text(o?.id, 80);
    const label = text(o?.label, 300);
    if (!id || !label) { ctx.err(`${path}[${i}]`, 'option needs id and label'); return; }
    if (seen.has(id)) { ctx.err(`${path}[${i}].id`, `duplicate option id "${id}"`); return; }
    seen.add(id);
    out.push({ id, label });
  });
  return out;
}

function finiteNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function readQuestions(
  v: unknown, path: string, scope: 'card' | 'module', ctx: ValidateCtx,
): LmsQuestionInput[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) { ctx.err(path, 'questions must be an array'); return []; }
  if (v.length > MAX_QUESTIONS_PER_ASSESSMENT) {
    ctx.err(path, `at most ${MAX_QUESTIONS_PER_ASSESSMENT} questions per assessment are allowed`);
  }
  const out: LmsQuestionInput[] = [];
  v.slice(0, MAX_QUESTIONS_PER_ASSESSMENT).forEach((r, i) => {
    const q = obj(r);
    const p = `${path}[${i}]`;
    if (!q) { ctx.err(p, 'question must be an object'); return; }
    checkKeys(q, QUESTION_KEYS, p, ctx.err);
    const id = ctx.takeId(q.id, `${p}.id`);
    const rawType = String(q.type ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    const type = (TYPE_ALIAS[rawType] ?? rawType) as LmsQuestionType;
    if (!QUESTION_TYPES.has(type)) ctx.err(`${p}.type`, `type must be one of ${[...QUESTION_TYPES].join(', ')}`);
    const prompt = text(q.prompt ?? q.question ?? q.text, 4000);
    if (!prompt) ctx.err(`${p}.prompt`, 'prompt is required');

    let options = readOptions(q.options, `${p}.options`, ctx);
    if (type === 'true_false' && !options.length) {
      options = [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }];
    }
    const isChoice = type === 'single_choice' || type === 'multi_choice' || type === 'true_false';
    if (isChoice && options.length < 2) ctx.err(`${p}.options`, 'choice questions need at least two options');
    const optionIds = new Set(options.map((o) => o.id));

    let correctRaw: unknown[] = [];
    if (Array.isArray(q.correctOptionIds)) correctRaw = q.correctOptionIds;
    else if (typeof q.correctAnswer === 'string' || typeof q.correctAnswer === 'boolean') {
      correctRaw = [String(q.correctAnswer)];
    }
    let correctOptionIds = correctRaw.map((x) => String(x)).filter(Boolean);
    if (type === 'single_choice' || type === 'true_false') {
      if (correctOptionIds.length > 1) ctx.err(`${p}.correctOptionIds`, 'single choice accepts one correct option');
      correctOptionIds = correctOptionIds.slice(0, 1);
    }
    for (const cid of correctOptionIds) {
      if (isChoice && !optionIds.has(cid)) ctx.err(`${p}.correctOptionIds`, `unknown option id "${cid}"`);
    }

    const acceptedRaw = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers
      : Array.isArray(q.correctAnswers) ? q.correctAnswers
        : (typeof q.correctAnswer === 'string' && !isChoice) ? [q.correctAnswer] : [];
    const acceptedAnswers = type === 'short_text' || type === 'long_text'
      ? acceptedRaw.map((x) => String(x).trim()).filter(Boolean).slice(0, 20) : [];

    let correctValue: number | null = null;
    let tolerance = 0;
    let unit = '';
    if (type === 'numeric') {
      const found = finiteNumber(q.correctValue ?? q.correctAnswer ?? q.correct);
      if (found === null) ctx.err(`${p}.correctValue`, 'numeric questions need a finite correctValue');
      correctValue = found;
      if (q.tolerance !== undefined && q.tolerance !== null) {
        const t = Number(q.tolerance);
        if (!Number.isFinite(t) || t < 0) ctx.err(`${p}.tolerance`, 'tolerance must be a non-negative number');
        else tolerance = t;
      }
      unit = text(q.unit, 40);
    }

    const points = Number.isFinite(Number(q.points)) && Number(q.points) > 0 ? Math.min(100, Number(q.points)) : 1;
    out.push({
      id, type, prompt, options,
      correctOptionIds: isChoice ? correctOptionIds : [],
      acceptedAnswers,
      correctValue: type === 'numeric' ? correctValue : null,
      tolerance: type === 'numeric' ? tolerance : 0,
      unit: type === 'numeric' ? unit : '',
      explanation: text(q.explanation, 4000),
      requiredForCompletion: typeof q.requiredForCompletion === 'boolean' ? q.requiredForCompletion
        : typeof q.required === 'boolean' ? q.required : false,
      points,
    });
  });
  return out;
}
