// modules/lms/layout.ts — pure outline / completion / progress math shared by
// outline, card, progress and leaderboard reads.
import type { LmsAnswerRow, LmsProgressRow } from './types';

export interface LmsContentRows {
  version: any;
  sections: any[];
  modules: any[];
  chapters: any[];
  cards: any[];
  questions: any[];
}

export function parseJson<T>(raw: unknown, fallback: T): T {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return v === undefined || v === null ? fallback : v as T;
  } catch { return fallback; }
}

export function answerByQuestionId(answers: LmsAnswerRow[]): Map<string, LmsAnswerRow> {
  const map = new Map<string, LmsAnswerRow>();
  for (const a of answers) map.set(a.questionId, a);
  return map;
}

export function effectiveAnswer(question: any, answers: Map<string, LmsAnswerRow>): LmsAnswerRow | null {
  const a = answers.get(String(question.id));
  if (!a) return null;
  return String(a.questionHash ?? '') === String(question.contentHash ?? '') ? a : null;
}

export function progressByCardId(rows: LmsProgressRow[]): Map<string, LmsProgressRow> {
  const map = new Map<string, LmsProgressRow>();
  for (const p of rows) map.set(p.cardId, p);
  return map;
}

export function cardRequiredQuestions(questions: any[], cardId: string): any[] {
  return questions.filter((q) => q.scope === 'card' && q.scopeId === cardId && Number(q.requiredForCompletion) === 1);
}

export function moduleQuizQuestions(questions: any[], moduleId: string): any[] {
  return questions.filter((q) => q.scope === 'module' && q.scopeId === moduleId);
}

export function effectiveCardStatus(
  card: any, questions: any[], progress: Map<string, LmsProgressRow>, answers: Map<string, LmsAnswerRow>,
): 'not_started' | 'in_progress' | 'completed' {
  const p = progress.get(String(card.id));
  if (!p) return 'not_started';
  const req = cardRequiredQuestions(questions, String(card.id));
  const missing = req.some((q) => !effectiveAnswer(q, answers));
  if (p.status === 'completed' && !missing) return 'completed';
  return 'in_progress';
}

export function buildOutline(content: LmsContentRows, progressRows: LmsProgressRow[], answerRows: LmsAnswerRow[]) {
  const progress = progressByCardId(progressRows);
  const answers = answerByQuestionId(answerRows);
  const sections = content.sections.map((sec: any) => {
    const modules = content.modules
      .filter((m: any) => m.sectionId === sec.id)
      .map((mod: any) => {
        const quizQs = moduleQuizQuestions(content.questions, String(mod.id));
        const quizAnswered = quizQs.filter((q) => effectiveAnswer(q, answers)).length;
        const quizComplete = quizQs.length > 0 && quizAnswered === quizQs.length;
        const quizRequired = Number(mod.quizRequiredForCompletion) === 1 && quizQs.length > 0;
        let modCards = 0;
        let modDone = 0;
        const chapters = content.chapters
          .filter((c: any) => c.moduleId === mod.id)
          .map((ch: any) => {
            const cards = content.cards
              .filter((k: any) => k.chapterId === ch.id)
              .map((card: any) => {
                const qs = content.questions.filter((q: any) => q.scope === 'card' && q.scopeId === card.id);
                const req = qs.filter((q: any) => Number(q.requiredForCompletion) === 1);
                const reqAnswered = req.filter((q: any) => effectiveAnswer(q, answers)).length;
                const status = effectiveCardStatus(card, content.questions, progress, answers);
                modCards += 1;
                if (status === 'completed') modDone += 1;
                return {
                  id: card.id, title: card.title, eyebrow: card.eyebrow || '',
                  estimatedMinutes: Number(card.estimatedMinutes) || 0,
                  status, questionCount: qs.length,
                  requiredQuestionCount: req.length, answeredRequiredCount: reqAnswered,
                };
              });
            return {
              id: ch.id, title: ch.title, description: ch.description || '',
              cards,
              totals: { cards: cards.length, completedCards: cards.filter((k) => k.status === 'completed').length },
            };
          });
        const totalUnits = modCards + (quizRequired ? 1 : 0);
        const doneUnits = modDone + (quizRequired && quizComplete ? 1 : 0);
        return {
          id: mod.id, title: mod.title, description: mod.description || '',
          accent: mod.accent || '', estimatedMinutes: Number(mod.estimatedMinutes) || 0,
          quiz: {
            requiredForCompletion: quizRequired,
            questionCount: quizQs.length, answeredCount: quizAnswered,
            completed: quizComplete,
          },
          chapters,
          totals: {
            cards: modCards, completedCards: modDone,
            totalUnits, doneUnits,
            percent: totalUnits ? Math.round((doneUnits / totalUnits) * 100) : 0,
          },
        };
      });
    const modTotals = modules.reduce((a, m) => ({
      cards: a.cards + m.totals.cards, completedCards: a.completedCards + m.totals.completedCards,
      totalUnits: a.totalUnits + m.totals.totalUnits, doneUnits: a.doneUnits + m.totals.doneUnits,
    }), { cards: 0, completedCards: 0, totalUnits: 0, doneUnits: 0 });
    return {
      id: sec.id, title: sec.title, description: sec.description || '',
      accent: sec.accent || 'indigo', estimatedMinutes: Number(sec.estimatedMinutes) || 0,
      modules,
      totals: {
        ...modTotals,
        percent: modTotals.totalUnits ? Math.round((modTotals.doneUnits / modTotals.totalUnits) * 100) : 0,
      },
    };
  });

  const allCards = sections.flatMap((s: any) => s.modules.flatMap((m: any) => m.chapters.flatMap((c: any) => c.cards)));
  const allMods = sections.flatMap((s: any) => s.modules);
  const base = allMods.reduce((a: any, m: any) => ({
    cards: a.cards + m.totals.cards, completedCards: a.completedCards + m.totals.completedCards,
    totalUnits: a.totalUnits + m.totals.totalUnits, doneUnits: a.doneUnits + m.totals.doneUnits,
  }), { cards: 0, completedCards: 0, totalUnits: 0, doneUnits: 0 });
  const activeQuestions = content.questions;
  const answeredQuestions = activeQuestions.filter((q: any) => effectiveAnswer(q, answers)).length;
  const correct = activeQuestions.filter((q: any) => {
    const a = effectiveAnswer(q, answers);
    return a && Number(a.isCorrect) === 1 && String(a.questionHash) === String(q.contentHash);
  }).length;
  const gradable = activeQuestions.filter((q: any) => {
    const key = parseJson<any>(q.answerKeyJson, {});
    return (Array.isArray(key.correctOptionIds) && key.correctOptionIds.length > 0)
      || (Array.isArray(key.acceptedAnswers) && key.acceptedAnswers.length > 0)
      || (key.correctValue !== undefined && key.correctValue !== null && Number.isFinite(Number(key.correctValue)));
  });
  const gradableAnswered = gradable.filter((q: any) => effectiveAnswer(q, answers)).length;
  const nextCard = allCards.find((k: any) => k.status !== 'completed') || null;
  let resume = '';
  let latest = '';
  for (const p of progressRows) {
    if (!p.lastViewedAt || p.lastViewedAt <= latest) continue;
    const card = allCards.find((k: any) => k.id === p.cardId);
    if (card && card.status !== 'completed') { latest = p.lastViewedAt; resume = p.cardId; }
  }
  return {
    version: content.version ? {
      id: content.version.id, schemaVersion: Number(content.version.schemaVersion) || 1,
      title: content.version.title, description: content.version.description || '',
      activatedAt: content.version.activatedAt || '', counts: {
        sections: content.sections.length, modules: content.modules.length,
        chapters: content.chapters.length, cards: content.cards.length, questions: content.questions.length,
      },
    } : null,
    sections,
    stats: {
      totalCards: base.cards, completedCards: base.completedCards,
      totalUnits: base.totalUnits, doneUnits: base.doneUnits,
      percent: base.totalUnits ? Math.round((base.doneUnits / base.totalUnits) * 100) : 0,
      totalQuestions: activeQuestions.length, answeredQuestions,
      gradableQuestions: gradable.length, gradableAnswered,
      correctAnswers: correct,
      quizAccuracy: gradableAnswered ? Math.round((correct / gradableAnswered) * 100) : 0,
      streakDays: streakDays(progressRows),
    },
    nextCardId: nextCard?.id ?? '',
    resumeCardId: resume || nextCard?.id || '',
  };
}

export function istDate(ts: string): string {
  const t = Date.parse(ts);
  if (!Number.isFinite(t)) return '';
  return new Date(t + 330 * 60_000).toISOString().slice(0, 10);
}

export function streakDays(progressRows: LmsProgressRow[], now = Date.now()): number {
  const days = new Set(progressRows.filter((p) => p.status === 'completed' && p.completedAt).map((p) => istDate(p.completedAt)).filter(Boolean));
  if (!days.size) return 0;
  const today = istDate(new Date(now).toISOString());
  const yesterday = istDate(new Date(now - 86_400_000).toISOString());
  let cursor = days.has(today) ? today : days.has(yesterday) ? yesterday : '';
  if (!cursor) return 0;
  let count = 0;
  while (days.has(cursor)) {
    count += 1;
    const d = new Date(`${cursor}T00:00:00.000Z`);
    d.setUTCDate(d.getUTCDate() - 1);
    cursor = d.toISOString().slice(0, 10);
  }
  return count;
}

export function sectionStats(outline: any, sectionId?: string) {
  if (!sectionId) return outline.stats;
  const sec = outline.sections.find((s: any) => s.id === sectionId);
  if (!sec) return { ...outline.stats, totalUnits: 0, doneUnits: 0, percent: 0, totalCards: 0, completedCards: 0 };
  let totalQuestions = 0;
  let answered = 0;
  let correct = 0;
  let gradableAnswered = 0;
  // Per-section quiz accuracy is derived from the section's module summaries
  // only for completion; detailed accuracy uses the course-level value.
  for (const m of sec.modules) {
    totalQuestions += m.quiz.questionCount;
    answered += m.quiz.answeredCount;
  }
  return {
    ...outline.stats,
    totalCards: sec.totals.cards, completedCards: sec.totals.completedCards,
    totalUnits: sec.totals.totalUnits, doneUnits: sec.totals.doneUnits,
    percent: sec.totals.percent,
    totalQuestions, answeredQuestions: answered, gradableAnswered, correctAnswers: correct,
  };
}
