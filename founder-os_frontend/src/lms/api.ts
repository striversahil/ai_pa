// src/lms/api.ts — LMS HTTP surface (no component calls fetch directly).
import { api } from '@/api/client';
import type {
  LmsCardPayload, LmsImportPreview, LmsLeaderboard, LmsModuleQuizPayload,
  LmsOutline, LmsVersionRow,
} from './types';

export const fetchLmsOutline = () => api.get<LmsOutline>('/lms/outline');
export const fetchLmsProgress = () => api.get<LmsOutline>('/lms/progress');
export const fetchLmsCard = (cardId: string) => api.get<LmsCardPayload>(`/lms/cards/${encodeURIComponent(cardId)}`);
export const fetchLmsModuleQuiz = (moduleId: string) => api.get<LmsModuleQuizPayload>(`/lms/modules/${encodeURIComponent(moduleId)}/quiz`);

export const markLmsCardProgress = (cardId: string, status: 'in_progress' | 'completed') =>
  api.post<{ cardId: string; status: string }>(`/lms/cards/${encodeURIComponent(cardId)}/progress`, { status });

export const submitLmsAnswer = (questionId: string, answer: unknown) =>
  api.post<{ questionId: string; feedback: LmsQuestionFeedbackResponse }>(
    `/lms/questions/${encodeURIComponent(questionId)}/answer`, { answer },
  );

export interface LmsQuestionFeedbackResponse {
  graded: boolean; correct: boolean; score: number; maxScore: number;
  explanation: string; correctOptionIds: string[]; acceptedAnswers: string[];
  correctValue?: number | null; tolerance?: number; unit?: string;
  attempts: number;
}

export const fetchLmsLeaderboard = (section = '') =>
  api.get<LmsLeaderboard>(`/lms/leaderboard${section ? `?section=${encodeURIComponent(section)}` : ''}`);

export const fetchLmsVersions = () =>
  api.get<{ versions: LmsVersionRow[]; activeId: string }>('/lms/versions');

export const validateLmsImport = (course: unknown) =>
  api.post<LmsImportPreview>('/lms/import?dryRun=1', { course });

export const publishLmsImport = (course: unknown) =>
  api.post<{ ok: boolean; id: string; counts: LmsImportPreview['counts']; activatedAt: string }>('/lms/import', { course });

export const activateLmsVersion = (versionId: string) =>
  api.post<{ ok: boolean; id: string; title: string; activatedAt: string; unchanged: boolean }>(
    `/lms/versions/${encodeURIComponent(versionId)}/activate`, {},
  );

export const bulkAddLmsModules = (sectionId: string, modules: unknown) =>
  api.post<{
    ok: boolean; id: string; addedCounts: { modules: number; chapters: number; cards: number; questions: number };
    addedModuleIds: string[];
  }>('/lms/modules/bulk-add', { sectionId, modules });

export const bulkDeleteLmsModules = (moduleIds: string[]) =>
  api.post<{ ok: boolean; id: string; deletedModuleIds: string[] }>('/lms/modules/bulk-delete', { moduleIds });

export const fetchLmsCourseSource = () =>
  api.get<{ course: Record<string, unknown> | null; versionId: string }>('/lms/export');

export const fetchLmsModuleSource = (moduleId: string) =>
  api.get<import('./types').LmsModuleSource>(`/lms/modules/${encodeURIComponent(moduleId)}/source`);

export const updateLmsModule = (moduleId: string, module: unknown, sectionId?: string) =>
  api.post<{ ok: boolean; id: string; moduleId: string; sectionId: string }>(
    `/lms/modules/${encodeURIComponent(moduleId)}/update`, { module, sectionId },
  );
