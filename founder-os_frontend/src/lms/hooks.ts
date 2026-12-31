// src/lms/hooks.ts — live LMS queries (specific `lms` event, no polling storm).
import { useCallback } from 'react';
import { useLiveQuery } from '@/hooks/useLiveData';
import {
  fetchLmsCard, fetchLmsLeaderboard, fetchLmsModuleQuiz, fetchLmsOutline, fetchLmsProgress,
  fetchLmsVersions,
} from './api';
import type {
  LmsCardPayload, LmsLeaderboard, LmsModuleQuizPayload, LmsOutline, LmsVersionRow,
} from './types';

const LMS_EVENTS = ['lms'];

export function useLmsOutline() {
  return useLiveQuery<LmsOutline>(() => fetchLmsOutline(), { events: LMS_EVENTS, pollMs: 120000 });
}
export function useLmsProgress() {
  return useLiveQuery<LmsOutline>(() => fetchLmsProgress(), { events: LMS_EVENTS, pollMs: 120000 });
}
export function useLmsCard(cardId: string) {
  const fetcher = useCallback(() => fetchLmsCard(cardId), [cardId]);
  return useLiveQuery<LmsCardPayload | null>(() => cardId ? fetcher() : Promise.resolve(null), {
    events: LMS_EVENTS, deps: [cardId], pollMs: 120000,
  });
}
export function useLmsModuleQuiz(moduleId: string) {
  const fetcher = useCallback(() => fetchLmsModuleQuiz(moduleId), [moduleId]);
  return useLiveQuery<LmsModuleQuizPayload | null>(() => moduleId ? fetcher() : Promise.resolve(null), {
    events: LMS_EVENTS, deps: [moduleId], pollMs: 120000,
  });
}
export function useLmsLeaderboard(section: string) {
  const fetcher = useCallback(() => fetchLmsLeaderboard(section), [section]);
  return useLiveQuery<LmsLeaderboard>(fetcher, { events: LMS_EVENTS, deps: [section], pollMs: 120000 });
}
export function useLmsVersions(enabled = true) {
  return useLiveQuery<{ versions: LmsVersionRow[]; activeId: string }>(
    () => enabled ? fetchLmsVersions() : Promise.resolve({ versions: [], activeId: '' }),
    { events: LMS_EVENTS, deps: [enabled], pollMs: 120000 },
  );
}
