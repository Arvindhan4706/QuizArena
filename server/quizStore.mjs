import { localStore } from './db.mjs';
import { getStarterQuizById } from './starterQuizzes.mjs';

export function extractToken(sessionToken, cookieHeader) {
  if (sessionToken && typeof sessionToken === 'string' && sessionToken.trim()) {
    return sessionToken.trim();
  }
  if (cookieHeader && typeof cookieHeader === 'string') {
    const match = cookieHeader.match(/(?:quizarena_session|arena_session)=([a-zA-Z0-9_\-\.]+)/);
    if (match && match[1]) return match[1];
  }
  return null;
}

export function resolveSessionUser(sessionToken, cookieHeader) {
  const token = extractToken(sessionToken, cookieHeader);
  if (!token) return null;
  const resolved = localStore.findSessionByToken(token);
  if (!resolved) return null;
  const { user } = resolved;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role || 'user',
    avatar: user.avatar || 'kaelen',
  };
}

export function getAuthoritativeQuiz(quizId) {
  if (!quizId) return null;
  const id = String(quizId).trim();
  return localStore.getQuizById(id) || getStarterQuizById(id);
}

export function verifyHostQuizOwnership(quizId, user) {
  if (!user) {
    return { ok: false, error: 'Authentication required: Please log in to host a quiz.' };
  }
  const quiz = getAuthoritativeQuiz(quizId);
  if (!quiz) {
    return { ok: false, error: 'Quiz not found. Please create or select an existing quiz.' };
  }
  // Canonical read-only starter decks can be hosted by any authenticated user.
  if (!quiz.isSeed) {
    const emailMatch = Boolean(user.email && quiz.creatorEmail && user.email.toLowerCase() === quiz.creatorEmail.toLowerCase());
    if (quiz.creatorId && quiz.creatorId !== user.id && !emailMatch && user.role !== 'admin') {
      return { ok: false, error: 'Forbidden: You can only host quizzes you created.' };
    }
  }
  if (!quiz.questions || quiz.questions.length === 0) {
    return { ok: false, error: 'This quiz has no questions yet. Add at least one question before hosting.' };
  }
  return { ok: true, quiz };
}
