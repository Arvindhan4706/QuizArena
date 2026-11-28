import type { Quiz } from '@/lib/data';

export const QUIZ_STORAGE_KEY = 'quiz-arena:private-quizzes:v1';

export function readPrivateQuizzes(): Quiz[] {
  if (typeof window === 'undefined') return [];
  try {
    const value = window.localStorage.getItem(QUIZ_STORAGE_KEY);
    return value ? (JSON.parse(value) as Quiz[]) : [];
  } catch {
    return [];
  }
}

export function writePrivateQuizzes(quizzes: Quiz[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(QUIZ_STORAGE_KEY, JSON.stringify(quizzes));
  } catch {
    // Storage can be unavailable in private browsing; keep the current page usable.
  }
}

export function roomTokenKey(code: string, role: 'host' | 'player') {
  return `quiz-arena:${role}-token:${code.toUpperCase()}`;
}
