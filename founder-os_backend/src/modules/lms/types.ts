// modules/lms/types.ts — shared LMS content and API shapes.
export type LmsQuestionType =
  | 'single_choice' | 'multi_choice' | 'true_false'
  | 'short_text' | 'long_text' | 'numeric';

export interface LmsOption { id: string; label: string }
export interface LmsConversationTurn { role: string; name: string; text: string; label: string }
export interface LmsResource { kind: string; label: string; url: string; description: string }

export interface LmsQuestionInput {
  id: string;
  type: LmsQuestionType;
  prompt: string;
  options: LmsOption[];
  correctOptionIds: string[];
  acceptedAnswers: string[];
  correctValue: number | null;
  tolerance: number;
  unit: string;
  explanation: string;
  requiredForCompletion: boolean;
  points: number;
}

export interface LmsCardInput {
  id: string;
  title: string;
  eyebrow: string;
  description: string;
  conversation: LmsConversationTurn[];
  output: string;
  expectedCapture: string;
  rule: string;
  resources: LmsResource[];
  estimatedMinutes: number;
  questions: LmsQuestionInput[];
}

export interface LmsChapterInput {
  id: string;
  title: string;
  description: string;
  cards: LmsCardInput[];
}

export interface LmsModuleInput {
  id: string;
  title: string;
  description: string;
  accent: string;
  estimatedMinutes: number;
  quizRequiredForCompletion: boolean;
  quiz: LmsQuestionInput[];
  chapters: LmsChapterInput[];
}

export interface LmsSectionInput {
  id: string;
  title: string;
  description: string;
  accent: string;
  estimatedMinutes: number;
  modules: LmsModuleInput[];
}

export interface LmsCourseInput {
  schemaVersion: number;
  title: string;
  description: string;
  sections: LmsSectionInput[];
}

export interface LmsValidationError { path: string; message: string }

export interface LmsProgressRow {
  userId: string;
  cardId: string;
  status: string;
  startedAt: string;
  completedAt: string;
  lastViewedAt: string;
  updatedAt: string;
}

export interface LmsAnswerRow {
  userId: string;
  questionId: string;
  answerJson: string;
  isCorrect: number;
  score: number;
  attempts: number;
  bestScore: number;
  questionHash: string;
  answeredAt: string;
  updatedAt: string;
}
