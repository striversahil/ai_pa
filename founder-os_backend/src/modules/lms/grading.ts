// modules/lms/grading.ts — pure answer normalisation and grading.
export interface LmsAnswerKey {
  correctOptionIds?: string[];
  acceptedAnswers?: string[];
  correctValue?: number;
  tolerance?: number;
  unit?: string;
}

export interface LmsQuestionForGrade {
  type: string;
  points: number;
  answerKeyJson: string;
}

export interface LmsGradeResult {
  answer: unknown;
  answerJson: string;
  graded: boolean;
  isCorrect: boolean;
  score: number;
  maxScore: number;
  correctOptionIds: string[];
  acceptedAnswers: string[];
  correctValue: number | null;
  tolerance: number;
  unit: string;
}

function keyOf(q: LmsQuestionForGrade): LmsAnswerKey {
  try {
    const v = JSON.parse(String(q.answerKeyJson || '{}'));
    return v && typeof v === 'object' ? v : {};
  } catch { return {}; }
}
function normText(v: unknown): string {
  return String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}
function finiteOrNull(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function normalizeAnswer(type: string, raw: unknown): unknown {
  if (type === 'multi_choice') {
    const list = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
    return [...new Set(list.map((x) => String(x)).filter(Boolean))].sort();
  }
  if (type === 'numeric') {
    const n = finiteOrNull(raw);
    return n === null ? String(raw ?? '').trim().slice(0, 80) : n;
  }
  if (type === 'short_text' || type === 'long_text') return String(raw ?? '').trim().slice(0, 8000);
  return String(raw ?? '').trim();
}

export function gradeQuestion(q: LmsQuestionForGrade, raw: unknown): LmsGradeResult {
  const key = keyOf(q);
  const correctOptionIds = Array.isArray(key.correctOptionIds) ? key.correctOptionIds.map(String) : [];
  const acceptedAnswers = Array.isArray(key.acceptedAnswers) ? key.acceptedAnswers.map(String) : [];
  const correctValue = finiteOrNull(key.correctValue);
  const tolerance = Math.max(0, Number(key.tolerance) || 0);
  const unit = String(key.unit ?? '');
  const answer = normalizeAnswer(q.type, raw);
  const maxScore = Math.max(0, Number(q.points) || 0);
  let graded = false;
  let isCorrect = true;

  if (q.type === 'numeric') {
    if (correctValue !== null) {
      graded = true;
      const value = finiteOrNull(answer);
      isCorrect = value !== null && Math.abs(value - correctValue) <= tolerance + 1e-9;
    } else {
      const text = String(answer ?? '').trim();
      isCorrect = text.length > 0;
    }
  } else if (q.type === 'multi_choice') {
    const chosen = Array.isArray(answer) ? answer as string[] : [];
    if (correctOptionIds.length) {
      graded = true;
      const want = [...new Set(correctOptionIds)].sort();
      isCorrect = want.length === chosen.length && want.every((id, i) => id === chosen[i]);
    } else if (chosen.length === 0) {
      isCorrect = false;
    }
  } else if (q.type === 'single_choice' || q.type === 'true_false') {
    if (correctOptionIds.length) {
      graded = true;
      isCorrect = correctOptionIds.includes(String(answer ?? ''));
    } else {
      isCorrect = String(answer ?? '').length > 0;
    }
  } else {
    const value = normText(answer);
    if (acceptedAnswers.length) {
      graded = true;
      isCorrect = value.length > 0 && acceptedAnswers.some((a) => normText(a) === value);
    } else {
      isCorrect = value.length > 0;
    }
  }

  if (!isCorrect) isCorrect = false;
  const score = graded && isCorrect ? maxScore : 0;
  return {
    answer, answerJson: JSON.stringify(answer), graded, isCorrect, score, maxScore,
    correctOptionIds, acceptedAnswers,
    correctValue: q.type === 'numeric' ? correctValue : null,
    tolerance: q.type === 'numeric' ? tolerance : 0,
    unit: q.type === 'numeric' ? unit : '',
  };
}

export function isQuestionGradable(answerKeyJson: string): boolean {
  try {
    const v = JSON.parse(String(answerKeyJson || '{}'));
    return (Array.isArray(v?.correctOptionIds) && v.correctOptionIds.length > 0)
      || (Array.isArray(v?.acceptedAnswers) && v.acceptedAnswers.length > 0)
      || (v?.correctValue !== undefined && v?.correctValue !== null && Number.isFinite(Number(v.correctValue)));
  } catch { return false; }
}
