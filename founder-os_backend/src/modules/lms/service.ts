// modules/lms/service.ts — LMS read/write orchestration over store + pure math.
import { isQuestionGradable, gradeQuestion } from './grading';
import {
  buildOutline, effectiveAnswer, effectiveCardStatus, answerByQuestionId,
  parseJson, progressByCardId, streakDays,
} from './layout';
import { cardRequiredQuestions, moduleQuizQuestions, sectionStats } from './layout';
import {
  getActiveVersion, getAnswerRow, getCardRow, getChapterRow, getModuleRow, getQuestionRow,
  getSectionRow, listAllAnswers, listAllProgress, listAnswers, listProgress, loadContent,
  upsertAnswer, upsertCardProgress,
} from './store';
import { recordCardProgress, recordQuestionAnswer } from './audit';
import type { LmsAnswerRow } from './types';

type Db = any;
export type LmsActor = { userId: string; name: string };

function fail(message: string, status: number): never {
  throw Object.assign(new Error(message), { status });
}

export function actorOf(me: any): LmsActor {
  return {
    userId: String(me?.user?.id ?? ''),
    name: String(me?.user?.displayName || me?.user?.name || me?.user?.email || 'User'),
  };
}

export function publicQuestion(q: any, answer: LmsAnswerRow | null) {
  const options = parseJson<any[]>(q.optionsJson, []);
  const key = parseJson<any>(q.answerKeyJson, {});
  const isNumeric = q.type === 'numeric';
  const base = {
    id: q.id, type: q.type, prompt: q.prompt, options,
    requiredForCompletion: Number(q.requiredForCompletion) === 1,
    points: Number(q.points) || 1,
    ...(isNumeric ? { unit: String(key.unit ?? '') } : {}),
  };
  if (!answer || String(answer.questionHash) !== String(q.contentHash)) return base;
  return {
    ...base,
    answer: parseJson<any>(answer.answerJson, null),
    feedback: {
      graded: isQuestionGradable(q.answerKeyJson),
      correct: Number(answer.isCorrect) === 1,
      score: Number(answer.score) || 0,
      maxScore: Number(q.points) || 1,
      explanation: q.explanation || '',
      correctOptionIds: Array.isArray(key.correctOptionIds) ? key.correctOptionIds : [],
      acceptedAnswers: Array.isArray(key.acceptedAnswers) ? key.acceptedAnswers : [],
      ...(isNumeric ? {
        correctValue: key.correctValue !== undefined && key.correctValue !== null ? Number(key.correctValue) : null,
        tolerance: Number(key.tolerance) || 0,
      } : {}),
      attempts: Number(answer.attempts) || 1,
    },
  };
}

export async function getOutline(db: Db, userId: string) {
  const version = await getActiveVersion(db);
  if (!version) return { version: null, sections: [], stats: null, nextCardId: '', resumeCardId: '' };
  const content = await loadContent(db, version);
  const [progress, answers] = await Promise.all([listProgress(db, userId), listAnswers(db, userId)]);
  return buildOutline(content, progress, answers);
}

export async function getProgressReport(db: Db, userId: string) {
  return getOutline(db, userId);
}

function orderedCards(content: any): any[] {
  return content.sections.flatMap((sec: any) => content.modules
    .filter((m: any) => m.sectionId === sec.id)
    .flatMap((mod: any) => content.chapters
      .filter((c: any) => c.moduleId === mod.id)
      .flatMap((ch: any) => content.cards.filter((k: any) => k.chapterId === ch.id).map((k: any) => ({ ...k, moduleId: mod.id, chapterId: ch.id, sectionId: sec.id })))));
}

export async function getCardForUser(db: Db, cardId: string, userId: string) {
  const version = await getActiveVersion(db);
  if (!version) fail('No LMS curriculum has been published yet', 404);
  const content = await loadContent(db, version);
  const card = content.cards.find((k: any) => k.id === cardId);
  if (!card) fail('Card not found', 404);
  const chapter = content.chapters.find((c: any) => c.id === card.chapterId);
  const module = content.modules.find((m: any) => m.id === chapter?.moduleId);
  const section = content.sections.find((s: any) => s.id === module?.sectionId);
  const [progressRows, answerRows] = await Promise.all([listProgress(db, userId), listAnswers(db, userId)]);
  const progress = progressByCardId(progressRows);
  const answers = answerByQuestionId(answerRows);
  const qs = content.questions.filter((q: any) => q.scope === 'card' && q.scopeId === card.id);
  const status = effectiveCardStatus(card, content.questions, progress, answers);
  const ordered = orderedCards(content);
  const idx = ordered.findIndex((k: any) => k.id === card.id);
  const modQuizQs = moduleQuizQuestions(content.questions, String(module?.id ?? ''));
  const quizAnswered = modQuizQs.filter((q: any) => effectiveAnswer(q, answers)).length;
  return {
    version: { id: version.id, title: version.title },
    section: section ? { id: section.id, title: section.title, accent: section.accent || 'indigo' } : null,
    module: module ? {
      id: module.id, title: module.title,
      quiz: {
        questionCount: modQuizQs.length, answeredCount: quizAnswered,
        requiredForCompletion: Number(module.quizRequiredForCompletion) === 1,
        completed: modQuizQs.length > 0 && quizAnswered === modQuizQs.length,
      },
    } : null,
    chapter: chapter ? { id: chapter.id, title: chapter.title, description: chapter.description || '' } : null,
    card: {
      id: card.id, title: card.title, eyebrow: card.eyebrow || '',
      description: card.description || '',
      conversation: parseJson<any[]>(card.conversationJson, []),
      output: card.output || '',
      expectedCapture: card.expectedCapture || '',
      rule: card.ruleNote || '',
      resources: parseJson<any[]>(card.resourcesJson, []),
      estimatedMinutes: Number(card.estimatedMinutes) || 0,
      contentHash: card.contentHash || '', status,
    },
    questions: qs.map((q: any) => publicQuestion(q, effectiveAnswer(q, answers))),
    prevCardId: idx > 0 ? ordered[idx - 1].id : '',
    nextCardId: idx >= 0 && idx < ordered.length - 1 ? ordered[idx + 1].id : '',
  };
}

export async function getModuleQuizForUser(db: Db, moduleId: string, userId: string) {
  const version = await getActiveVersion(db);
  if (!version) fail('No LMS curriculum has been published yet', 404);
  const content = await loadContent(db, version);
  const module = content.modules.find((m: any) => m.id === moduleId);
  if (!module) fail('Module not found', 404);
  const section = content.sections.find((s: any) => s.id === module.sectionId);
  const [progressRows, answerRows] = await Promise.all([listProgress(db, userId), listAnswers(db, userId)]);
  const progress = progressByCardId(progressRows);
  const answers = answerByQuestionId(answerRows);
  const quizQs = moduleQuizQuestions(content.questions, moduleId);
  const answered = quizQs.filter((q: any) => effectiveAnswer(q, answers)).length;
  let earned = 0, possible = 0;
  for (const q of quizQs) {
    if (!isQuestionGradable(q.answerKeyJson)) continue;
    possible += Math.max(0, Number(q.points) || 0);
    const a = effectiveAnswer(q, answers);
    if (a) earned += Math.min(Number(q.points) || 0, Number(a.bestScore) || Number(a.score) || 0);
  }
  const ordered = orderedCards(content);
  const chapterCards = content.cards.filter((k: any) => content.chapters.some((c: any) => c.id === k.chapterId && c.moduleId === module.id));
  const lastCardId = chapterCards.length ? ordered.find((k: any) => k.id === chapterCards[chapterCards.length - 1].id)?.id ?? '' : '';
  return {
    version: { id: version.id, title: version.title },
    section: section ? { id: section.id, title: section.title, accent: section.accent || 'indigo' } : null,
    module: {
      id: module.id, title: module.title, description: module.description || '',
      accent: module.accent || '',
    },
    quiz: {
      requiredForCompletion: Number(module.quizRequiredForCompletion) === 1,
      questionCount: quizQs.length, answeredCount: answered,
      completed: quizQs.length > 0 && answered === quizQs.length,
      scorePct: possible > 0 ? Math.round((earned / possible) * 100) : 0,
    },
    questions: quizQs.map((q: any) => publicQuestion(q, effectiveAnswer(q, answers))),
    lastCardId,
  };
}

export async function markCardProgress(db: Db, cardId: string, userId: string, status: string, actor: LmsActor) {
  if (status !== 'in_progress' && status !== 'completed') fail('status must be in_progress or completed', 400);
  const version = await getActiveVersion(db);
  if (!version) fail('No LMS curriculum has been published yet', 404);
  const card = await getCardRow(db, version.id, cardId);
  if (!card) fail('Card not found', 404);
  const now = new Date().toISOString();
  if (status === 'completed') {
    const content = await loadContent(db, version);
    const required = cardRequiredQuestions(content.questions, cardId);
    if (required.length) {
      const answers = answerByQuestionId(await listAnswers(db, userId));
      const missing = required.filter((q: any) => !effectiveAnswer(q, answers));
      if (missing.length) fail('Answer the required questions before completing this card', 409);
    }
  }
  await upsertCardProgress(db, userId, cardId, status, now);
  await recordCardProgress(db, actor, cardId, status);
  return { cardId, status };
}

export async function submitAnswer(db: Db, questionId: string, userId: string, rawAnswer: unknown, actor: LmsActor) {
  const version = await getActiveVersion(db);
  if (!version) fail('No LMS curriculum has been published yet', 404);
  const q = await getQuestionRow(db, version.id, questionId);
  if (!q) fail('Question not found', 404);
  const normalizedEmpty = rawAnswer === undefined || rawAnswer === null
    || (typeof rawAnswer === 'string' && !rawAnswer.trim())
    || (Array.isArray(rawAnswer) && rawAnswer.length === 0);
  if (normalizedEmpty) fail('An answer is required', 400);
  const result = gradeQuestion(q, rawAnswer);
  const now = new Date().toISOString();
  await upsertAnswer(db, userId, questionId, result.answerJson, result.isCorrect, result.score, q.contentHash, now);
  await recordQuestionAnswer(db, actor, questionId, result.isCorrect, result.graded);
  const row = await getAnswerRow(db, userId, questionId);
  return {
    questionId,
    feedback: {
      graded: result.graded, correct: result.isCorrect, score: result.score,
      maxScore: result.maxScore, explanation: q.explanation || '',
      correctOptionIds: result.correctOptionIds, acceptedAnswers: result.acceptedAnswers,
      ...(q.type === 'numeric' ? {
        correctValue: result.correctValue, tolerance: result.tolerance, unit: result.unit,
      } : {}),
      attempts: Number(row?.attempts) || 1,
    },
  };
}

export async function getLeaderboard(db: Db, viewerId: string, sectionId = '') {
  const version = await getActiveVersion(db);
  if (!version) return { version: null, sections: [], rows: [], you: null, total: 0 };
  const content = await loadContent(db, version);
  const [users, directScopes, userRoles, roleScopes, progressRows, answerRows] = await Promise.all([
    db.prepare(`SELECT id, name, displayName, isRoot FROM auth_user`).all().then((r: any) => r.results ?? []),
    db.prepare(`SELECT userId, scopeKey FROM auth_user_scope`).all().then((r: any) => r.results ?? []),
    db.prepare(`SELECT userId, roleKey FROM auth_user_role`).all().then((r: any) => r.results ?? []),
    db.prepare(`SELECT roleKey, scopeKey FROM auth_role_scope`).all().then((r: any) => r.results ?? []),
    listAllProgress(db), listAllAnswers(db),
  ]);
  const scopesByUser = new Map<string, Set<string>>();
  const addScope = (uid: string, s: string) => {
    if (!uid || !s) return;
    if (!scopesByUser.has(uid)) scopesByUser.set(uid, new Set());
    scopesByUser.get(uid)!.add(String(s).toLowerCase());
  };
  for (const r of directScopes) addScope(r.userId, r.scopeKey);
  const scopesByRole = new Map<string, string[]>();
  for (const r of roleScopes) {
    if (!scopesByRole.has(r.roleKey)) scopesByRole.set(r.roleKey, []);
    scopesByRole.get(r.roleKey)!.push(String(r.scopeKey).toLowerCase());
  }
  for (const r of userRoles) for (const s of scopesByRole.get(r.roleKey) ?? []) addScope(r.userId, s);

  const progressByUser = new Map<string, any[]>();
  for (const p of progressRows) {
    if (!progressByUser.has(p.userId)) progressByUser.set(p.userId, []);
    progressByUser.get(p.userId)!.push(p);
  }
  const answersByUser = new Map<string, any[]>();
  for (const a of answerRows) {
    if (!answersByUser.has(a.userId)) answersByUser.set(a.userId, []);
    answersByUser.get(a.userId)!.push(a);
  }
  const validSection = content.sections.some((s: any) => s.id === sectionId) ? sectionId : '';
  const sectionModuleIds = new Set(content.modules.filter((m: any) => m.sectionId === validSection).map((m: any) => m.id));
  const sectionCardIds = new Set(content.cards.filter((k: any) => {
    const ch = content.chapters.find((c: any) => c.id === k.chapterId);
    return ch && sectionModuleIds.has(ch.moduleId);
  }).map((k: any) => k.id));
  const sectionQuestionIds = new Set(content.questions.filter((q: any) =>
    (q.scope === 'module' && sectionModuleIds.has(q.scopeId)) || (q.scope === 'card' && sectionCardIds.has(q.scopeId)),
  ).map((q: any) => q.id));

  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const rows: any[] = [];
  for (const u of users) {
    if (u.isRoot) continue;
    const scopes = scopesByUser.get(u.id) ?? new Set<string>();
    if (scopes.has('admin')) continue;
    if (!['telecalling', 'sales', 'sales-head'].some((s) => scopes.has(s))) continue;
    const pRows = progressByUser.get(u.id) ?? [];
    const aRows = answersByUser.get(u.id) ?? [];
    const outline = buildOutline(content, pRows, aRows);
    let stats: any;
    if (!validSection) stats = outline.stats;
    else {
      const base = sectionStats(outline, validSection);
      const map = answerByQuestionId(aRows);
      let answered = 0, correct = 0, gradableAnswered = 0;
      for (const q of content.questions) {
        if (!sectionQuestionIds.has(q.id)) continue;
        const a = effectiveAnswer(q, map);
        if (!a) continue;
        answered += 1;
        if (isQuestionGradable(q.answerKeyJson)) {
          gradableAnswered += 1;
          if (Number(a.isCorrect) === 1) correct += 1;
        }
      }
      const gradable = content.questions.filter((q: any) => sectionQuestionIds.has(q.id) && isQuestionGradable(q.answerKeyJson)).length;
      stats = {
        ...base, totalQuestions: content.questions.filter((q: any) => sectionQuestionIds.has(q.id)).length,
        answeredQuestions: answered, gradableQuestions: gradable, gradableAnswered,
        correctAnswers: correct, quizAccuracy: gradableAnswered ? Math.round((correct / gradableAnswered) * 100) : 0,
      };
    }
    const weeklyCompleted = pRows.filter((p) => p.status === 'completed' && p.completedAt && p.completedAt >= weekAgo).length;
    const lastActivityAt = pRows.reduce((m, p) => {
      const t = [p.lastViewedAt, p.completedAt, p.updatedAt].filter(Boolean).sort().pop() || '';
      return t > m ? t : m;
    }, '');
    rows.push({
      userId: u.id,
      name: u.displayName || u.name || 'Learner',
      percent: stats.percent, doneUnits: stats.doneUnits, totalUnits: stats.totalUnits,
      completedCards: stats.completedCards, totalCards: stats.totalCards,
      quizAccuracy: stats.quizAccuracy,
      streakDays: streakDays(pRows),
      weeklyCompleted, lastActivityAt,
    });
  }
  rows.sort((a, b) => b.percent - a.percent || b.completedCards - a.completedCards
    || b.quizAccuracy - a.quizAccuracy || b.weeklyCompleted - a.weeklyCompleted
    || a.name.localeCompare(b.name));
  rows.forEach((r, i) => { r.rank = i + 1; r.isYou = r.userId === viewerId; });
  return {
    version: { id: version.id, title: version.title },
    sections: content.sections.map((s: any) => ({ id: s.id, title: s.title })),
    activeSection: validSection,
    rows,
    you: rows.find((r) => r.isYou) ?? null,
    total: rows.length,
  };
}

export async function getModuleSummary(db: Db, sectionId: string, moduleId: string) {
  const version = await getActiveVersion(db);
  if (!version) return null;
  const [sec, mod] = await Promise.all([getSectionRow(db, version.id, sectionId), getModuleRow(db, version.id, moduleId)]);
  return { section: sec, module: mod };
}
export { getSectionRow, getChapterRow };
