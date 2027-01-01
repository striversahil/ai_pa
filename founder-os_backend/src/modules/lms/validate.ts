// modules/lms/validate.ts — strict, dependency-free LMS JSON validation.
// Pure: no I/O, no DB. Canonical schemaVersion 2 accepts N modules; v1 stays
// readable and V2 handoff packages are ingested via their nested `lms` object.
import type {
  LmsCardInput, LmsChapterInput, LmsConversationTurn, LmsCourseInput, LmsModuleInput,
  LmsQuestionInput, LmsResource, LmsSectionInput, LmsValidationError,
} from './types';
import {
  checkKeys, int, obj, readQuestions, text, type ValidateCtx,
} from './validate-parts';

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$/;
const ACCENTS = new Set(['indigo', 'violet', 'emerald', 'amber', 'rose', 'sky']);
const RESOURCE_KINDS = new Set(['video', 'link', 'pdf', 'image', 'audio', 'transcript', 'html', 'file']);
const MAX_SECTIONS = 100;
const MAX_MODULES = 500;
const MAX_MODULES_PER_SECTION = 500;
const MAX_CHAPTERS = 5000;
const MAX_CARDS = 5000;
const MAX_QUESTIONS = 10000;

const SECTION_KEYS = ['id', 'title', 'description', 'accent', 'estimatedMinutes', 'modules'];
const MODULE_KEYS = [
  'id', 'title', 'description', 'accent', 'estimatedMinutes', 'quiz', 'questions',
  'questionnaire', 'chapters', 'practice', 'assetIds', 'originalUnitId',
];
const CHAPTER_KEYS = ['id', 'title', 'description', 'cards', 'parts'];
const CARD_KEYS = [
  'id', 'title', 'eyebrow', 'description', 'conversation', 'output', 'textOutput',
  'text_output', 'expectedCapture', 'rule', 'resources', 'estimatedMinutes',
  'questions', 'questionnaire', 'sourceMarkdown', 'source', 'scriptVersion',
];
const TURN_KEYS = ['role', 'name', 'text', 'label'];
const RESOURCE_KEYS = ['kind', 'label', 'url', 'description', 'assetId'];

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
  const base: Record<string, unknown> = {
    type: q.type, prompt: q.prompt, options: q.options, correctOptionIds: q.correctOptionIds,
    acceptedAnswers: q.acceptedAnswers, explanation: q.explanation,
    requiredForCompletion: q.requiredForCompletion, points: q.points,
  };
  // Only include numeric keys for numeric questions so v1 hashes (and stored
  // learner answers) stay identical after the v2 upgrade.
  if (q.type === 'numeric' || q.correctValue !== null && q.correctValue !== undefined) {
    base.correctValue = q.correctValue;
    base.tolerance = q.tolerance;
    base.unit = q.unit;
  }
  return hashText(stableStringify(base));
}

export function cardHash(c: LmsCardInput): string {
  const base: Record<string, unknown> = {
    title: c.title, eyebrow: c.eyebrow, description: c.description, conversation: c.conversation,
    output: c.output, resources: c.resources, estimatedMinutes: c.estimatedMinutes,
    questions: c.questions.map((q) => [q.id, questionHash(q)]),
  };
  if (c.expectedCapture) base.expectedCapture = c.expectedCapture;
  if (c.rule) base.rule = c.rule;
  return hashText(stableStringify(base));
}

export function validateCourse(raw: unknown): { ok: true; course: LmsCourseInput } | { ok: false; errors: LmsValidationError[] } {
  const errors: LmsValidationError[] = [];
  const err = (path: string, message: string) => {
    if (errors.length < 100) errors.push({ path, message });
  };
  const rawRoot = obj(raw);
  if (!rawRoot) return { ok: false, errors: [{ path: '$', message: 'JSON root must be an object' }] };

  const handoff = Number(rawRoot.schemaVersion) === 2
    && !Array.isArray(rawRoot.sections) && obj(rawRoot.lms) !== null;
  const root = handoff ? obj(rawRoot.lms)! : rawRoot;
  const version = handoff ? 2 : Number(root.schemaVersion);
  const rootPath = handoff ? '$.lms' : '$';
  if (!handoff) checkKeys(rawRoot, ['$schema', 'schemaVersion', 'title', 'description', 'sections'], '$', err);
  if (version !== 1 && version !== 2) err(`${rootPath}.schemaVersion`, 'schemaVersion must be 1 or 2');

  const title = text(root.title, 240);
  if (!title) err(`${rootPath}.title`, 'title is required');
  const description = text(root.description, 8000);
  const rawSections = Array.isArray(root.sections) ? root.sections : [];
  if (!rawSections.length) err(`${rootPath}.sections`, 'at least one section is required');
  if (rawSections.length > MAX_SECTIONS) err(`${rootPath}.sections`, `at most ${MAX_SECTIONS} sections are allowed`);

  const ids = new Set<string>();
  const takeId = (v: unknown, path: string): string => {
    const id = typeof v === 'string' ? v.trim() : '';
    if (!ID_RE.test(id)) { err(path, 'id must be 1–80 letters/digits/._:- (no spaces)'); return ''; }
    if (ids.has(id)) { err(path, `duplicate id "${id}"`); return id; }
    ids.add(id);
    return id;
  };
  const ctx: ValidateCtx = { err, takeId, handoff };

  const sections: LmsSectionInput[] = [];
  let moduleCount = 0;
  let chapterCount = 0;
  let cardCount = 0;
  let questionCount = 0;

  rawSections.slice(0, MAX_SECTIONS).forEach((sRaw, si) => {
    const s = obj(sRaw);
    const sp = `${rootPath}.sections[${si}]`;
    if (!s) { err(sp, 'section must be an object'); return; }
    checkKeys(s, SECTION_KEYS, sp, err);
    const id = takeId(s.id, `${sp}.id`);
    const stitle = text(s.title, 200);
    if (!stitle) err(`${sp}.title`, 'title is required');
    const accent = ACCENTS.has(String(s.accent)) ? String(s.accent) : 'indigo';
    const rawModules = Array.isArray(s.modules) ? s.modules : [];
    if (!rawModules.length) err(`${sp}.modules`, 'at least one module is required');
    if (rawModules.length > MAX_MODULES_PER_SECTION) {
      err(`${sp}.modules`, `at most ${MAX_MODULES_PER_SECTION} modules per section are allowed`);
    }
    const modules: LmsModuleInput[] = [];
    rawModules.slice(0, MAX_MODULES_PER_SECTION).forEach((mRaw, mi) => {
      const m = obj(mRaw);
      const mp = `${sp}.modules[${mi}]`;
      if (!m) { err(mp, 'module must be an object'); return; }
      checkKeys(m, MODULE_KEYS, mp, err);
      moduleCount += 1;
      if (moduleCount > MAX_MODULES) { err(mp, `at most ${MAX_MODULES} modules are allowed per course`); return; }
      const mid = takeId(m.id, `${mp}.id`);
      const mtitle = text(m.title, 200);
      if (!mtitle) err(`${mp}.title`, 'title is required');
      const quizObj = obj(m.quiz ?? m.questionnaire);
      const quizSource = quizObj ? (quizObj.questions ?? quizObj.questionnaire) : (m.quiz ?? m.questions ?? m.questionnaire);
      const quiz = readQuestions(quizSource, `${mp}.quiz.questions`, 'module', ctx);
      questionCount += quiz.length;
      const quizRequired = (quizObj?.requiredForCompletion === true || quizObj?.required === true) && quiz.length > 0;
      const rawChapters = Array.isArray(m.chapters) ? m.chapters : [];
      if (!rawChapters.length) err(`${mp}.chapters`, 'at least one chapter is required');
      const chapters: LmsChapterInput[] = [];
      rawChapters.slice(0, 500).forEach((cRaw, ci) => {
        const c = obj(cRaw);
        const cp = `${mp}.chapters[${ci}]`;
        if (!c) { err(cp, 'chapter must be an object'); return; }
        checkKeys(c, CHAPTER_KEYS, cp, err);
        chapterCount += 1;
        if (chapterCount > MAX_CHAPTERS) { err(cp, `at most ${MAX_CHAPTERS} chapters are allowed`); return; }
        const cid = takeId(c.id, `${cp}.id`);
        const ctitle = text(c.title, 200);
        if (!ctitle) err(`${cp}.title`, 'title is required');
        const rawCards = Array.isArray(c.cards) ? c.cards : Array.isArray(c.parts) ? c.parts : [];
        if (!rawCards.length) err(`${cp}.cards`, 'at least one card is required');
        const cards: LmsCardInput[] = [];
        rawCards.slice(0, 1000).forEach((kRaw, ki) => {
          const k = obj(kRaw);
          const kp = `${cp}.cards[${ki}]`;
          if (!k) { err(kp, 'card must be an object'); return; }
          checkKeys(k, CARD_KEYS, kp, err);
          cardCount += 1;
          if (cardCount > MAX_CARDS) { err(kp, `at most ${MAX_CARDS} cards are allowed`); return; }
          const kid = takeId(k.id, `${kp}.id`);
          const ktitle = text(k.title, 240);
          if (!ktitle) err(`${kp}.title`, 'title is required');

          const conversation: LmsConversationTurn[] = [];
          if (Array.isArray(k.conversation)) {
            k.conversation.slice(0, 60).forEach((turnRaw: any, ti: number) => {
              const turn = obj(turnRaw);
              if (turn) checkKeys(turn, TURN_KEYS, `${kp}.conversation[${ti}]`, err);
              const t = text(turn?.text, 8000);
              if (!t) { err(`${kp}.conversation[${ti}].text`, 'turn text is required'); return; }
              conversation.push({
                role: text(turn?.role, 40).toLowerCase() || 'customer',
                name: text(turn?.name, 80), text: t, label: text(turn?.label, 80),
              });
            });
          }

          const resources: LmsResource[] = [];
          if (Array.isArray(k.resources)) {
            k.resources.slice(0, 40).forEach((rRaw: any, ri: number) => {
              const r = obj(rRaw);
              if (r) checkKeys(r, RESOURCE_KEYS, `${kp}.resources[${ri}]`, err);
              const url = text(r?.url, 1000);
              let valid = false;
              try {
                const u = new URL(url);
                valid = u.protocol === 'http:' || u.protocol === 'https:';
              } catch { valid = false; }
              // V2 handoff resources may reference private assets instead of URLs.
              if (!valid && handoff && typeof r?.assetId === 'string' && r.assetId.trim()) return;
              if (!valid) { err(`${kp}.resources[${ri}].url`, 'resource URL must be http(s)'); return; }
              const kind = RESOURCE_KINDS.has(String(r?.kind)) ? String(r?.kind) : 'link';
              resources.push({
                kind, url, label: text(r?.label, 200) || url,
                description: text(r?.description, 600),
              });
            });
          }

          const questions = readQuestions(k.questions ?? k.questionnaire, `${kp}.questions`, 'card', ctx);
          questionCount += questions.length;
          const cardOutput = k.output ?? k.textOutput ?? k.text_output;
          if (!text(k.description, 200000) && !conversation.length && !text(cardOutput, 200000) && !questions.length) {
            err(kp, 'card needs description, conversation, output or questions');
          }
          cards.push({
            id: kid, title: ktitle, eyebrow: text(k.eyebrow, 120),
            description: text(k.description, 200000),
            conversation,
            output: text(cardOutput, 200000),
            expectedCapture: text(k.expectedCapture, 4000),
            rule: text(k.rule, 4000),
            resources,
            estimatedMinutes: int(k.estimatedMinutes, 600),
            questions,
          });
        });
        chapters.push({ id: cid, title: ctitle, description: text(c.description, 4000), cards });
      });
      modules.push({
        id: mid, title: mtitle, description: text(m.description, 8000),
        accent: ACCENTS.has(String(m.accent)) ? String(m.accent) : '',
        estimatedMinutes: int(m.estimatedMinutes, 6000),
        quizRequiredForCompletion: quizRequired, quiz, chapters,
      });
    });
    sections.push({
      id, title: stitle, description: text(s.description, 8000),
      accent, estimatedMinutes: int(s.estimatedMinutes, 20000), modules,
    });
  });

  if (questionCount > MAX_QUESTIONS) err(`${rootPath}.sections`, `at most ${MAX_QUESTIONS} questions are allowed`);
  if (errors.length) return { ok: false, errors };
  return { ok: true, course: { schemaVersion: version, title, description, sections } };
}

/** Validate one module, an array of modules, or { modules: [...] } without
 *  requiring a full course wrapper. Reuses the exact course validator so the
 *  bulk-add/edit paths can never drift from full JSON import. */
export function validateModulesInput(raw: unknown): { ok: true; modules: LmsModuleInput[] } | { ok: false; errors: LmsValidationError[] } {
  let listRaw: unknown;
  if (Array.isArray(raw)) listRaw = raw;
  else {
    const o = obj(raw);
    if (o && Array.isArray(o.modules)) listRaw = o.modules;
    else if (o && ('id' in o || 'title' in o || 'chapters' in o || 'parts' in o)) listRaw = [o];
    else return { ok: false, errors: [{ path: '$.modules', message: 'Expected a module, an array of modules, or { "modules": [...] }' }] };
  }
  if (!Array.isArray(listRaw) || !listRaw.length) {
    return { ok: false, errors: [{ path: '$.modules', message: 'At least one module is required' }] };
  }
  if (listRaw.length > MAX_MODULES) {
    return { ok: false, errors: [{ path: '$.modules', message: `At most ${MAX_MODULES} modules per batch are allowed` }] };
  }
  const synthetic = {
    schemaVersion: 2,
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

/** Validate a single module, for module edit/export paths. */
export function validateModuleInput(raw: unknown): { ok: true; module: LmsModuleInput } | { ok: false; errors: LmsValidationError[] } {
  const checked = validateModulesInput(raw);
  if (!checked.ok) return checked;
  if (checked.modules.length !== 1) {
    return { ok: false, errors: [{ path: '$.modules', message: 'Exactly one module is required' }] };
  }
  return { ok: true, module: checked.modules[0] };
}
