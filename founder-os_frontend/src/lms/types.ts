// src/lms/types.ts — frontend mirrors of backend modules/lms shapes.
// mirror: founder-os_backend/src/modules/lms/service.ts + layout.ts
export type LmsCardStatus = 'not_started' | 'in_progress' | 'completed';

export interface LmsQuestionOption { id: string; label: string }
export interface LmsQuestionFeedback {
  graded: boolean;
  correct: boolean;
  score: number;
  maxScore: number;
  explanation: string;
  correctOptionIds: string[];
  acceptedAnswers: string[];
  correctValue?: number | null;
  tolerance?: number;
  unit?: string;
  attempts: number;
}
export interface LmsQuestion {
  id: string;
  type: 'single_choice' | 'multi_choice' | 'true_false' | 'short_text' | 'long_text' | 'numeric';
  prompt: string;
  options: LmsQuestionOption[];
  requiredForCompletion: boolean;
  points: number;
  unit?: string;
  answer?: unknown;
  feedback?: LmsQuestionFeedback;
}
export interface LmsOutlineCard {
  id: string; title: string; eyebrow: string; estimatedMinutes: number;
  status: LmsCardStatus; questionCount: number;
  requiredQuestionCount: number; answeredRequiredCount: number;
}
export interface LmsOutlineChapter {
  id: string; title: string; description: string;
  cards: LmsOutlineCard[];
  totals: { cards: number; completedCards: number };
}
export interface LmsOutlineModule {
  id: string; title: string; description: string; accent: string; estimatedMinutes: number;
  quiz: { requiredForCompletion: boolean; questionCount: number; answeredCount: number; completed: boolean };
  chapters: LmsOutlineChapter[];
  totals: { cards: number; completedCards: number; totalUnits: number; doneUnits: number; percent: number };
}
export interface LmsOutlineSection {
  id: string; title: string; description: string; accent: string; estimatedMinutes: number;
  modules: LmsOutlineModule[];
  totals: { cards: number; completedCards: number; totalUnits: number; doneUnits: number; percent: number };
}
export interface LmsStats {
  totalCards: number; completedCards: number; totalUnits: number; doneUnits: number;
  percent: number; totalQuestions: number; answeredQuestions: number;
  gradableQuestions: number; gradableAnswered: number; correctAnswers: number;
  quizAccuracy: number; streakDays: number;
}
export interface LmsOutline {
  version: null | {
    id: string; schemaVersion: number; title: string; description: string; activatedAt: string;
    counts: { sections: number; modules: number; chapters: number; cards: number; questions: number };
  };
  sections: LmsOutlineSection[];
  stats: LmsStats | null;
  nextCardId: string;
  resumeCardId: string;
}

export interface LmsConversationTurn { role: string; name: string; text: string; label: string }
export interface LmsResource { kind: string; label: string; url: string; description: string }
export interface LmsCardPayload {
  version: { id: string; title: string };
  section: null | { id: string; title: string; accent: string };
  module: null | {
    id: string; title: string;
    quiz: { questionCount: number; answeredCount: number; requiredForCompletion: boolean; completed: boolean };
  };
  chapter: null | { id: string; title: string; description: string };
  card: {
    id: string; title: string; eyebrow: string; description: string;
    conversation: LmsConversationTurn[]; output: string;
    expectedCapture: string; rule: string;
    resources: LmsResource[];
    estimatedMinutes: number; contentHash: string; status: LmsCardStatus;
  };
  questions: LmsQuestion[];
  prevCardId: string; nextCardId: string;
}

export interface LmsModuleQuizPayload {
  version: { id: string; title: string };
  section: null | { id: string; title: string; accent: string };
  module: { id: string; title: string; description: string; accent: string };
  quiz: { requiredForCompletion: boolean; questionCount: number; answeredCount: number; completed: boolean; scorePct: number };
  questions: LmsQuestion[];
  lastCardId: string;
}

export interface LmsLeaderboardRow {
  userId: string; name: string; rank: number; isYou: boolean;
  percent: number; doneUnits: number; totalUnits: number;
  completedCards: number; totalCards: number; quizAccuracy: number;
  streakDays: number; weeklyCompleted: number; lastActivityAt: string;
}
export interface LmsLeaderboard {
  version: null | { id: string; title: string };
  sections: { id: string; title: string }[];
  activeSection: string;
  rows: LmsLeaderboardRow[];
  you: LmsLeaderboardRow | null;
  total: number;
}

export interface LmsModuleSource {
  sectionId: string; sectionTitle: string; module: Record<string, unknown>;
}

export interface LmsVersionRow {
  id: string; schemaVersion: number; title: string; description: string; status: string;
  sectionCount: number; moduleCount: number; chapterCount: number; cardCount: number; questionCount: number;
  importedByName: string; createdAt: string; activatedAt: string;
}
export interface LmsImportError { path: string; message: string }
export interface LmsImportDiffPart { added: number; updated: number; unchanged: number; removed: number }
export interface LmsImportPreview {
  valid: true;
  counts: { sections: number; modules: number; chapters: number; cards: number; questions: number };
  preview: {
    title: string; description: string;
    sections: { id: string; title: string; accent: string; modules: { id: string; title: string; chapters: number; cards: number; questions: number }[] }[];
  };
  diff: {
    previousVersion: null | { id: string; title: string; activatedAt: string };
    sections: LmsImportDiffPart; modules: LmsImportDiffPart; chapters: LmsImportDiffPart;
    cards: LmsImportDiffPart; questions: LmsImportDiffPart;
  };
}
