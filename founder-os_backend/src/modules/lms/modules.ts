// modules/lms/modules.ts — bulk add/delete modules on the active curriculum.
// Every mutation is published as a new version cloned from the active content;
// learner progress keyed by stable IDs is preserved and archived versions stay
// restorable from Import Studio.
import { validateModulesInput } from './validate';
import { publishCourse } from './import';
import { getActiveVersion, loadContent } from './store';
import type {
  LmsCardInput, LmsCourseInput, LmsModuleInput, LmsQuestionInput, LmsValidationError,
} from './types';

type Db = any;
const fail = (message: string, status: number): never => { throw Object.assign(new Error(message), { status }); };
const parse = <T>(raw: unknown, fallback: T): T => {
  try { return typeof raw === 'string' ? JSON.parse(raw) : (raw as T) ?? fallback; } catch { return fallback; }
};

function questionFromRow(q: any): LmsQuestionInput {
  const key = parse<any>(q.answerKeyJson, {});
  return {
    id: String(q.id), type: String(q.type) as LmsQuestionInput['type'], prompt: String(q.prompt ?? ''),
    options: parse<any[]>(q.optionsJson, []).map((o) => ({ id: String(o.id), label: String(o.label) })),
    correctOptionIds: Array.isArray(key.correctOptionIds) ? key.correctOptionIds.map(String) : [],
    acceptedAnswers: Array.isArray(key.acceptedAnswers) ? key.acceptedAnswers.map(String) : [],
    explanation: String(q.explanation ?? ''),
    requiredForCompletion: Number(q.requiredForCompletion) === 1,
    points: Number(q.points) || 1,
  };
}

export function contentToCourseInput(content: any): LmsCourseInput {
  const { version, sections, modules, chapters, cards, questions } = content;
  const questionRows = (scope: 'card' | 'module', scopeId: string) =>
    questions.filter((q: any) => q.scope === scope && q.scopeId === scopeId).map(questionFromRow);
  return {
    schemaVersion: Number(version.schemaVersion) || 1,
    title: String(version.title ?? ''),
    description: String(version.description ?? ''),
    sections: sections.map((sec: any) => ({
      id: String(sec.id), title: String(sec.title), description: String(sec.description ?? ''),
      accent: String(sec.accent || 'indigo'), estimatedMinutes: Number(sec.estimatedMinutes) || 0,
      modules: modules.filter((m: any) => m.sectionId === sec.id).map((mod: any) => ({
        id: String(mod.id), title: String(mod.title), description: String(mod.description ?? ''),
        accent: String(mod.accent || ''), estimatedMinutes: Number(mod.estimatedMinutes) || 0,
        quizRequiredForCompletion: Number(mod.quizRequiredForCompletion) === 1,
        quiz: questionRows('module', String(mod.id)),
        chapters: chapters.filter((c: any) => c.moduleId === mod.id).map((ch: any) => ({
          id: String(ch.id), title: String(ch.title), description: String(ch.description ?? ''),
          cards: cards.filter((k: any) => k.chapterId === ch.id).map((card: any): LmsCardInput => ({
            id: String(card.id), title: String(card.title), eyebrow: String(card.eyebrow ?? ''),
            description: String(card.description ?? ''),
            conversation: parse<any[]>(card.conversationJson, []).map((t: any) => ({
              role: String(t.role ?? 'customer'), name: String(t.name ?? ''),
              text: String(t.text ?? ''), label: String(t.label ?? ''),
            })),
            output: String(card.output ?? ''),
            resources: parse<any[]>(card.resourcesJson, []).map((r: any) => ({
              kind: String(r.kind ?? 'link'), label: String(r.label ?? ''),
              url: String(r.url ?? ''), description: String(r.description ?? ''),
            })),
            estimatedMinutes: Number(card.estimatedMinutes) || 0,
            questions: questionRows('card', String(card.id)),
          })),
        })),
      })),
    })),
  };
}

function activeIdList(course: LmsCourseInput): Array<{ id: string; label: string }> {
  const out: Array<{ id: string; label: string }> = [];
  for (const s of course.sections) {
    out.push({ id: s.id, label: 'section' });
    for (const m of s.modules) {
      out.push({ id: m.id, label: 'module' });
      for (const q of m.quiz) out.push({ id: q.id, label: 'module question' });
      for (const c of m.chapters) {
        out.push({ id: c.id, label: 'chapter' });
        for (const k of c.cards) {
          out.push({ id: k.id, label: 'card' });
          for (const q of k.questions) out.push({ id: q.id, label: 'card question' });
        }
      }
    }
  }
  return out;
}

function moduleIdEntries(modules: LmsModuleInput[]): Array<{ id: string; path: string; label: string }> {
  const out: Array<{ id: string; path: string; label: string }> = [];
  modules.forEach((m, mi) => {
    const base = `$.modules[${mi}]`;
    out.push({ id: m.id, path: `${base}.id`, label: 'module' });
    m.quiz.forEach((q, qi) => out.push({ id: q.id, path: `${base}.quiz.questions[${qi}].id`, label: 'module question' }));
    m.chapters.forEach((c, ci) => {
      out.push({ id: c.id, path: `${base}.chapters[${ci}].id`, label: 'chapter' });
      c.cards.forEach((k, ki) => {
        out.push({ id: k.id, path: `${base}.chapters[${ci}].cards[${ki}].id`, label: 'card' });
        k.questions.forEach((q, qi) => out.push({
          id: q.id, path: `${base}.chapters[${ci}].cards[${ki}].questions[${qi}].id`, label: 'card question',
        }));
      });
    });
  });
  return out;
}

function countModules(modules: LmsModuleInput[]) {
  let chapters = 0, cards = 0, questions = 0;
  for (const m of modules) {
    questions += m.quiz.length;
    for (const c of m.chapters) {
      chapters += 1;
      for (const k of c.cards) { cards += 1; questions += k.questions.length; }
    }
  }
  return { modules: modules.length, chapters, cards, questions };
}

export async function bulkAddModules(db: Db, sectionId: string, rawModules: unknown, actor: { userId: string; name: string }) {
  const active = await getActiveVersion(db);
  if (!active) fail('Publish a curriculum first', 404);
  const content = await loadContent(db, active);
  if (!content.sections.some((s: any) => s.id === sectionId)) fail('Target section not found', 404);
  const checked = validateModulesInput(rawModules);
  if (!checked.ok) {
    throw Object.assign(new Error('Invalid module JSON'), { status: 400, errors: checked.errors });
  }
  const course = contentToCourseInput(content);
  const existing = new Set(activeIdList(course).map((x) => x.id));
  const errors: LmsValidationError[] = [];
  for (const entry of moduleIdEntries(checked.modules)) {
    if (existing.has(entry.id)) errors.push({ path: entry.path, message: `id "${entry.id}" already exists in the live curriculum (${entry.label})` });
  }
  if (errors.length) throw Object.assign(new Error('Module IDs conflict with the live curriculum'), { status: 409, errors });
  const target = course.sections.find((s) => s.id === sectionId);
  if (!target) return fail('Target section not found', 404);
  target.modules.push(...checked.modules);
  const added = checked.modules.map((m) => m.id);
  const published = await publishCourse(db, course, actor, {
    action: 'modules-added',
    extra: { sectionId, moduleIds: added, ...countModules(checked.modules) },
  });
  return { ...published, addedModuleIds: added, addedCounts: countModules(checked.modules) };
}

export async function bulkDeleteModules(db: Db, rawModuleIds: unknown, actor: { userId: string; name: string }) {
  const active = await getActiveVersion(db);
  if (!active) fail('Publish a curriculum first', 404);
  if (!Array.isArray(rawModuleIds)) fail('moduleIds must be an array', 400);
  const list = rawModuleIds as unknown[];
  const moduleIds = [...new Set(list.map((x) => String(x ?? '').trim()).filter(Boolean))];
  if (!moduleIds.length) fail('Select at least one module to delete', 400);
  const content = await loadContent(db, active);
  const liveIds = new Set(content.modules.map((m: any) => String(m.id)));
  const unknown = moduleIds.filter((id) => !liveIds.has(id));
  if (unknown.length) fail(`Unknown module IDs: ${unknown.join(', ')}`, 404);
  if (moduleIds.length >= liveIds.size) fail('At least one module must remain in the curriculum', 409);
  const course = contentToCourseInput(content);
  for (const sec of course.sections) {
    sec.modules = sec.modules.filter((m) => !moduleIds.includes(m.id));
  }
  course.sections = course.sections.filter((s) => s.modules.length > 0);
  const published = await publishCourse(db, course, actor, {
    action: 'modules-deleted',
    extra: { moduleIds },
  });
  return { ...published, deletedModuleIds: moduleIds };
}
