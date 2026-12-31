// modules/lms/validate.ts — strict, dependency-free LMS JSON validation.
// Pure: no I/O, no DB. The whole file is rejected on any error.
import type {
  LmsCardInput, LmsChapterInput, LmsConversationTurn, LmsCourseInput, LmsModuleInput,
  LmsOption, LmsQuestionInput, LmsQuestionType, LmsResource, LmsSectionInput, LmsValidationError,
} from './types';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const QUESTION_TYPES = new Set<LmsQuestionType>(['single_choice', 'multi_choice', 'true_false', 'short_text', 'long_text']);
const ACCENTS = new Set(['indigo', 'violet', 'emerald', 'amber', 'rose', 'sky']);
const RESOURCE_KINDS = new Set(['video', 'link', 'pdf', 'image']);
const MAX_CARDS = 2000;
const MAX_QUESTIONS = 5000;

export function hashText(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c; h1 = Math.imul(h1, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}${input.length.toString(16)}`;
}

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(',')}}`;
}

export function questionHash(q: LmsQuestionInput): string {
  return hashText(stableStringify({
    type: q.type, prompt: q.prompt, options: q.options, correctOptionIds: q.correctOptionIds,
    acceptedAnswers: q.acceptedAnswers, explanation: q.explanation,
    requiredForCompletion: q.requiredForCompletion, points: q.points,
  }));
}

export function cardHash(c: LmsCardInput): string {
  return hashText(stableStringify({
    title: c.title, eyebrow: c.eyebrow, description: c.description, conversation: c.conversation,
    output: c.output, resources: c.resources, estimatedMinutes: c.estimatedMinutes,
    questions: c.questions.map((q) => [q.id, questionHash(q)]),
  }));
}

function obj(v: unknown): Record<string, any> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : null;
}
function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
function int(v: unknown, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.min(max, Math.round(n)) : 0;
}

export function validateCourse(raw: unknown): { ok: true; course: LmsCourseInput } | { ok: false; errors: LmsValidationError[] } {
  const errors: LmsValidationError[] = [];
  const err = (path: string, message: string) => {
    if (errors.length < 80) errors.push({ path, message });
  };
  const root = obj(raw);
  if (!root) return { ok: false, errors: [{ path: '$', message: 'JSON root must be an object' }] };
  if (Number(root.schemaVersion) !== 1) err('$.schemaVersion', 'schemaVersion must be 1');
  const title = text(root.title, 240);
  if (!title) err('$.title', 'title is required');
  const description = text(root.description, 8000);
  const rawSections = Array.isArray(root.sections) ? root.sections : [];
  if (!rawSections.length) err('$.sections', 'at least one section is required');
  if (rawSections.length > 100) err('$.sections', 'at most 100 sections are allowed');

  const ids = new Set<string>();
  const takeId = (v: unknown, path: string): string => {
    const id = typeof v === 'string' ? v.trim() : '';
    if (!ID_RE.test(id)) { err(path, 'id must be 1–80 letters/digits/._:- (no spaces)'); return ''; }
    if (ids.has(id)) { err(path, `duplicate id "${id}"`); return id; }
    ids.add(id);
    return id;
  };
  const readOptions = (v: unknown, path: string): LmsOption[] => {
    if (!Array.isArray(v)) return [];
    if (v.length > 24) err(path, 'at most 24 options are allowed');
    const out: LmsOption[] = [];
    const seen = new Set<string>();
    v.slice(0, 24).forEach((r, i) => {
      if (typeof r === 'string') {
        const value = text(r, 300);
        if (!value) { err(`${path}[${i}]`, 'option needs a label'); return; }
        if (seen.has(value)) { err(`${path}[${i}]`, `duplicate option "${value}"`); return; }
        seen.add(value);
        out.push({ id: value, label: value });
        return;
      }
      const o = obj(r);
      const id = text(o?.id, 80);
      const label = text(o?.label, 300);
      if (!id || !label) { err(`${path}[${i}]`, 'option needs id and label'); return; }
      if (seen.has(id)) { err(`${path}[${i}].id`, `duplicate option id "${id}"`); return; }
      seen.add(id);
      out.push({ id, label });
    });
    return out;
  };
  const readQuestions = (v: unknown, path: string, scope: 'card' | 'module'): LmsQuestionInput[] => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) { err(path, 'questions must be an array'); return []; }
    if (v.length > 50) err(path, 'at most 50 questions per assessment are allowed');
    const out: LmsQuestionInput[] = [];
    v.slice(0, 50).forEach((r, i) => {
      const q = obj(r);
      const p = `${path}[${i}]`;
      if (!q) { err(p, 'question must be an object'); return; }
      const id = takeId(q.id, `${p}.id`);
      const rawType = String(q.type ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
      const TYPE_ALIAS: Record<string, LmsQuestionType> = {
        single: 'single_choice', single_choice: 'single_choice', choice: 'single_choice',
        multiple_choice: 'multi_choice', multi: 'multi_choice', multi_choice: 'multi_choice', multiple: 'multi_choice',
        boolean: 'true_false', true_false: 'true_false', truefalse: 'true_false',
        short: 'short_text', short_text: 'short_text', input: 'short_text',
        long: 'long_text', long_text: 'long_text', text: 'long_text', paragraph: 'long_text',
      };
      const type = (TYPE_ALIAS[rawType] ?? rawType) as LmsQuestionType;
      if (!QUESTION_TYPES.has(type)) err(`${p}.type`, `type must be one of ${[...QUESTION_TYPES].join(', ')}`);
      const prompt = text(q.prompt ?? q.question ?? q.text, 4000);
      if (!prompt) err(`${p}.prompt`, 'prompt is required');
      let options = readOptions(q.options, `${p}.options`);
      if (type === 'true_false' && !options.length) options = [{ id: 'true', label: 'True' }, { id: 'false', label: 'False' }];
      const isChoice = type === 'single_choice' || type === 'multi_choice' || type === 'true_false';
      if (isChoice && options.length < 2) err(`${p}.options`, 'choice questions need at least two options');
      const optionIds = new Set(options.map((o) => o.id));
      let correctRaw: unknown[] = [];
      if (Array.isArray(q.correctOptionIds)) correctRaw = q.correctOptionIds;
      else if (typeof q.correctAnswer === 'string' || typeof q.correctAnswer === 'boolean') correctRaw = [String(q.correctAnswer)];
      let correctOptionIds = correctRaw.map((x) => String(x)).filter(Boolean);
      if (type === 'single_choice' || type === 'true_false') {
        if (correctOptionIds.length > 1) err(`${p}.correctOptionIds`, 'single choice accepts one correct option');
        correctOptionIds = correctOptionIds.slice(0, 1);
      }
      for (const cid of correctOptionIds) {
        if (isChoice && !optionIds.has(cid)) err(`${p}.correctOptionIds`, `unknown option id "${cid}"`);
      }
      const acceptedRaw = Array.isArray(q.acceptedAnswers) ? q.acceptedAnswers
        : Array.isArray(q.correctAnswers) ? q.correctAnswers
          : (typeof q.correctAnswer === 'string' && isChoice === false) ? [q.correctAnswer] : [];
      const acceptedAnswers = acceptedRaw.map((x) => String(x).trim()).filter(Boolean).slice(0, 20);
      const points = Number.isFinite(Number(q.points)) && Number(q.points) > 0 ? Math.min(100, Number(q.points)) : 1;
      const requiredDefault = scope === 'module' ? false : false;
      out.push({
        id, type, prompt, options,
        correctOptionIds: isChoice ? correctOptionIds : [],
        acceptedAnswers: isChoice ? [] : acceptedAnswers,
        explanation: text(q.explanation, 4000),
        requiredForCompletion: typeof q.requiredForCompletion === 'boolean' ? q.requiredForCompletion : typeof q.required === 'boolean' ? q.required : requiredDefault,
        points,
      });
    });
    return out;
  };

  const sections: LmsSectionInput[] = [];
  rawSections.slice(0, 100).forEach((sRaw, si) => {
    const s = obj(sRaw);
    const sp = `$.sections[${si}]`;
    if (!s) { err(sp, 'section must be an object'); return; }
    const id = takeId(s.id, `${sp}.id`);
    const stitle = text(s.title, 200);
    if (!stitle) err(`${sp}.title`, 'title is required');
    const accent = ACCENTS.has(String(s.accent)) ? String(s.accent) : 'indigo';
    const rawModules = Array.isArray(s.modules) ? s.modules : [];
    if (!rawModules.length) err(`${sp}.modules`, 'at least one module is required');
    const modules: LmsModuleInput[] = [];
    rawModules.slice(0, 100).forEach((mRaw, mi) => {
      const m = obj(mRaw);
      const mp = `${sp}.modules[${mi}]`;
      if (!m) { err(mp, 'module must be an object'); return; }
      const mid = takeId(m.id, `${mp}.id`);
      const mtitle = text(m.title, 200);
      if (!mtitle) err(`${mp}.title`, 'title is required');
      const quizObj = obj(m.quiz ?? m.questionnaire);
      const quizSource = quizObj ? (quizObj.questions ?? quizObj.questionnaire) : (m.quiz ?? m.questions ?? m.questionnaire);
      const quiz = readQuestions(quizSource, `${mp}.quiz.questions`, 'module');
      const quizRequired = (quizObj?.requiredForCompletion === true || quizObj?.required === true) && quiz.length > 0;
      const rawChapters = Array.isArray(m.chapters) ? m.chapters : [];
      if (!rawChapters.length) err(`${mp}.chapters`, 'at least one chapter is required');
      const chapters: LmsChapterInput[] = [];
      rawChapters.slice(0, 100).forEach((cRaw, ci) => {
        const c = obj(cRaw);
        const cp = `${mp}.chapters[${ci}]`;
        if (!c) { err(cp, 'chapter must be an object'); return; }
        const cid = takeId(c.id, `${cp}.id`);
        const ctitle = text(c.title, 200);
        if (!ctitle) err(`${cp}.title`, 'title is required');
        const rawCards = Array.isArray(c.cards) ? c.cards : Array.isArray(c.parts) ? c.parts : [];
        if (!rawCards.length) err(`${cp}.cards`, 'at least one card is required');
        const cards: LmsCardInput[] = [];
        rawCards.slice(0, 100).forEach((kRaw, ki) => {
          const k = obj(kRaw);
          const kp = `${cp}.cards[${ki}]`;
          if (!k) { err(kp, 'card must be an object'); return; }
          const kid = takeId(k.id, `${kp}.id`);
          const ktitle = text(k.title, 240);
          if (!ktitle) err(`${kp}.title`, 'title is required');
          const conversation: LmsConversationTurn[] = [];
          if (Array.isArray(k.conversation)) {
            k.conversation.slice(0, 60).forEach((turnRaw: any, ti: number) => {
              const turn = obj(turnRaw);
              const t = text(turn?.text, 8000);
              if (!t) { err(`${kp}.conversation[${ti}].text`, 'turn text is required'); return; }
              conversation.push({
                role: text(turn?.role, 40).toLowerCase() || 'customer',
                name: text(turn?.name, 80),
                text: t,
                label: text(turn?.label, 80),
              });
            });
          }
          const resources: LmsResource[] = [];
          if (Array.isArray(k.resources)) {
            k.resources.slice(0, 20).forEach((rRaw: any, ri: number) => {
              const r = obj(rRaw);
              const url = text(r?.url, 1000);
              let valid = false;
              try {
                const u = new URL(url);
                valid = u.protocol === 'http:' || u.protocol === 'https:';
              } catch { valid = false; }
              if (!valid) { err(`${kp}.resources[${ri}].url`, 'resource URL must be http(s)'); return; }
              const kind = RESOURCE_KINDS.has(String(r?.kind)) ? String(r?.kind) : 'link';
              resources.push({
                kind, url,
                label: text(r?.label, 200) || url,
                description: text(r?.description, 600),
              });
            });
          }
          const questions = readQuestions(k.questions ?? k.questionnaire, `${kp}.questions`, 'card');
          const cardOutput = k.output ?? k.textOutput ?? k.text_output;
          if (!text(k.description, 200000) && !conversation.length && !text(cardOutput, 200000) && !questions.length) {
            err(kp, 'card needs description, conversation, output or questions');
          }
          cards.push({
            id: kid, title: ktitle,
            eyebrow: text(k.eyebrow, 120),
            description: text(k.description, 200000),
            conversation,
            output: text(cardOutput, 200000),
            resources,
            estimatedMinutes: int(k.estimatedMinutes, 600),
            questions,
          });
        });
        chapters.push({
          id: cid, title: ctitle, description: text(c.description, 4000), cards,
        });
      });
      modules.push({
        id: mid, title: mtitle,
        description: text(m.description, 8000),
        accent: ACCENTS.has(String(m.accent)) ? String(m.accent) : '',
        estimatedMinutes: int(m.estimatedMinutes, 6000),
        quizRequiredForCompletion: quizRequired,
        quiz,
        chapters,
      });
    });
    sections.push({
      id, title: stitle, description: text(s.description, 8000),
      accent, estimatedMinutes: int(s.estimatedMinutes, 20000), modules,
    });
  });

  let cardCount = 0;
  let questionCount = 0;
  for (const s of sections) for (const m of s.modules) {
    questionCount += m.quiz.length;
    for (const c of m.chapters) for (const k of c.cards) {
      cardCount += 1;
      questionCount += k.questions.length;
    }
  }
  if (cardCount > MAX_CARDS) err('$.sections', `at most ${MAX_CARDS} cards are allowed`);
  if (questionCount > MAX_QUESTIONS) err('$.sections', `at most ${MAX_QUESTIONS} questions are allowed`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, course: { schemaVersion: 1, title, description, sections } };
}

/** Validate one module, an array of modules, or { modules: [...] } without
 *  requiring a full course wrapper. Reuses the exact course validator so the
 *  bulk-add path can never drift from full JSON import. Error paths are
 *  rewritten to $.modules[...] for the module manager. */
export function validateModulesInput(raw: unknown): { ok: true; modules: LmsModuleInput[] } | { ok: false; errors: LmsValidationError[] } {
  let listRaw: unknown;
  if (Array.isArray(raw)) listRaw = raw;
  else {
    const o = obj(raw);
    if (o && Array.isArray(o.modules)) listRaw = o.modules;
    else if (o && ('id' in o || 'title' in o || 'chapters' in o || 'parts' in o)) listRaw = [o];
    else return { ok: false, errors: [{ path: '$.modules', message: 'Expected a module, an array of modules, or { "modules": [...] }' }] };
  }
  if (!Array.isArray(listRaw) || !listRaw.length) return { ok: false, errors: [{ path: '$.modules', message: 'At least one module is required' }] };
  const synthetic = {
    schemaVersion: 1,
    title: 'Module batch',
    sections: [{ id: 'lms-batch-section-temp', title: 'Batch', modules: listRaw }],
  };
  const res = validateCourse(synthetic);
  if (!res.ok) {
    return {
      ok: false,
      errors: res.errors.map((e) => ({
        path: e.path.replace(/^\$\.sections\[0\]\.modules/, '$.modules'),
        message: e.message,
      })),
    };
  }
  return { ok: true, modules: res.course.sections[0].modules };
}
