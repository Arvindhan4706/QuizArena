import { z } from 'zod';

export const ROOM_CODE_REGEX = /^\d{4}$/;

export const DISPLAY_MODES = [
  'smartboard_only',
  'player_and_smartboard',
  'smartboard_question_private_options',
];

export const PROGRESSION_MODES = ['manual', 'auto'];

export const QUESTION_TYPES = ['mcq', 'poll', 'type_answer', 'slider', 'ordering', 'word_cloud'];

export const optionSchema = z.string().trim().min(1).max(220);

export const questionSchema = z.object({
  id: z.string().min(1).max(80),
  type: z.enum(QUESTION_TYPES).optional().default('mcq'),
  prompt: z.string().trim().min(1).max(700),
  options: z.array(optionSchema).max(6).optional().default([]),
  correctIndex: z.number().int().min(0).optional().default(0),
  correctIndices: z.array(z.number().int().min(0)).min(1).optional(),
  acceptedAnswers: z.array(z.string().trim().min(1).max(160)).max(20).optional().default([]),
  sliderMin: z.number().finite().optional(),
  sliderMax: z.number().finite().optional(),
  sliderCorrect: z.number().finite().optional(),
  sliderTolerance: z.number().finite().min(0).optional(),
  explanation: z.string().max(1000).optional().default(''),
  hints: z.array(z.string().max(280)).max(5).optional().default([]),
  timeLimit: z.number().int().min(5).max(120),
  mediaType: z.enum(['none', 'image', 'audio', 'video']).optional().default('none'),
  mediaUrl: z.string().max(1500000).optional(),
}).refine((q) => {
  const t = q.type || 'mcq';
  if (t === 'mcq' || t === 'poll' || t === 'ordering') {
    if (!Array.isArray(q.options) || q.options.length < 2) return false;
    if (t === 'mcq') {
      if (q.correctIndex >= q.options.length) return false;
      if (Array.isArray(q.correctIndices) && q.correctIndices.some((i) => i < 0 || i >= q.options.length)) return false;
    }
  }
  if (t === 'slider') {
    if (typeof q.sliderMin === 'number' && typeof q.sliderMax === 'number' && q.sliderMax <= q.sliderMin) return false;
  }
  return true;
}, {
  message: 'Question options or slider range are invalid.',
});

export function getCorrectIndices(question) {
  const len = Array.isArray(question?.options) ? question.options.length : 10;
  if (Array.isArray(question?.correctIndices) && question.correctIndices.length > 0) {
    const valid = [...new Set(question.correctIndices.filter((i) => Number.isInteger(i) && i >= 0 && i < len))];
    if (valid.length > 0) return valid.sort((a, b) => a - b);
  }
  const idx = Number.isInteger(question?.correctIndex) && question.correctIndex >= 0 && question.correctIndex < len
    ? question.correctIndex
    : 0;
  return [idx];
}

export function isCorrectAnswer(question, answerIndex) {
  return Number.isInteger(answerIndex) && getCorrectIndices(question).includes(answerIndex);
}

export const createRoomSchema = z.object({
  quizId: z.string().min(1).optional(),
  quiz: z.object({
    id: z.string().max(100),
    title: z.string().trim().min(1).max(180).optional(),
    questions: z.array(questionSchema).min(1).max(100).optional(),
  }).passthrough().optional(),
  mode: z.enum(['speed', 'mystery', 'survival', 'team']),
  maxPlayers: z.number().int().min(2).max(500),
  hostName: z.string().trim().min(1).max(40).optional(),
  sessionToken: z.string().optional(),
  antiCheatMode: z.enum(['standard', 'strict', 'tournament']).optional().default('standard'),
  randomizeQuestions: z.boolean().optional(),
  randomizeOptions: z.boolean().optional(),
  smartBoardMode: z.boolean().optional().default(true),
  displayMode: z.enum(['smartboard_only', 'player_and_smartboard', 'smartboard_question_private_options']).optional().default('smartboard_only'),
  progressionMode: z.enum(['manual', 'auto']).optional().default('manual'),
  autoAdvanceDelayMs: z.number().int().min(2000).max(30000).optional().default(10000),
  modeSettings: z.object({
    initialLives: z.number().int().min(1).max(5).optional().default(3),
    teamCount: z.number().int().min(2).max(4).optional().default(2),
  }).optional().default({}),
}).refine((data) => data.quizId || data.quiz?.id, {
  message: 'Please select a quiz from your library to host.',
});

export function gradeQuestionAnswer(question, submission = {}) {
  const type = question?.type || 'mcq';
  if (type === 'poll') {
    const idx = Number.isInteger(submission.answerIndex) ? submission.answerIndex : -1;
    const text = question?.options?.[idx] || String(submission.answerText || '').trim();
    return { isCorrect: true, isSurvey: true, responseLabel: text, scoreFactor: 0 };
  }
  if (type === 'word_cloud') {
    const raw = String(submission.answerText || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    return { isCorrect: raw.length > 0, isSurvey: true, responseLabel: raw, scoreFactor: 0 };
  }
  if (type === 'type_answer') {
    const raw = String(submission.answerText || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const accepted = (Array.isArray(question?.acceptedAnswers) && question.acceptedAnswers.length
      ? question.acceptedAnswers
      : (Array.isArray(question?.options) ? question.options : []))
      .map((a) => String(a || '').trim().toLowerCase().replace(/\s+/g, ' '))
      .filter(Boolean);
    const ok = raw.length > 0 && accepted.includes(raw);
    return { isCorrect: ok, isSurvey: false, responseLabel: String(submission.answerText || '').trim().slice(0, 120), scoreFactor: ok ? 1 : 0 };
  }
  if (type === 'slider') {
    const num = Number(submission.answerNumber);
    const min = Number.isFinite(question?.sliderMin) ? question.sliderMin : 0;
    const max = Number.isFinite(question?.sliderMax) ? question.sliderMax : 100;
    const target = Number.isFinite(question?.sliderCorrect) ? question.sliderCorrect : Math.round((min + max) / 2);
    const tol = Number.isFinite(question?.sliderTolerance) ? question.sliderTolerance : Math.max(1, Math.round((max - min) * 0.08));
    const ok = Number.isFinite(num) && Math.abs(num - target) <= tol;
    return { isCorrect: ok, isSurvey: false, responseLabel: Number.isFinite(num) ? String(num) : '', scoreFactor: ok ? 1 : 0 };
  }
  if (type === 'ordering') {
    const expected = (question?.options || []).map((_, i) => i);
    const got = Array.isArray(submission.answerOrder) ? submission.answerOrder : [];
    const ok = expected.length >= 2 && got.length === expected.length && expected.every((v, i) => got[i] === v);
    return { isCorrect: ok, isSurvey: false, responseLabel: got.join(','), scoreFactor: ok ? 1 : 0 };
  }
  const ok = isCorrectAnswer(question, submission.answerIndex);
  return { isCorrect: ok, isSurvey: false, responseLabel: question?.options?.[submission.answerIndex] || '', scoreFactor: ok ? 1 : 0 };
}

export const joinRoomSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Room PIN must be 4 numeric digits.'),
  nickname: z.string().trim().min(2).max(20),
  avatar: z.string().max(12),
  token: z.string().max(100).optional(),
  teamId: z.string().max(20).optional(),
  deviceId: z.string().max(80).optional(),
});

export const answerSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Invalid 4-digit Room PIN.'),
  answerIndex: z.number().int().min(0).max(10).optional().default(0),
  answerText: z.string().max(240).optional(),
  answerNumber: z.number().finite().optional(),
  answerOrder: z.array(z.number().int().min(0).max(10)).max(8).optional(),
  questionId: z.string().max(80).optional(),
  submissionNonce: z.string().max(64).optional(),
});

export const hostActionSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Invalid 4-digit Room PIN.'),
});

export const renamePlayerSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Invalid 4-digit Room PIN.'),
  nickname: z.string().trim().min(2).max(20),
});

export const displayControlSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX),
  displayMode: z.enum(['smartboard_only', 'player_and_smartboard', 'smartboard_question_private_options']).optional(),
  smartBoardMode: z.boolean().optional(),
});

export const progressionControlSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX),
  progressionMode: z.enum(['manual', 'auto']),
  autoAdvanceDelayMs: z.number().int().min(2000).max(30000).optional(),
});

export const podiumControlSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX),
  auto: z.boolean().optional(),
});

export const playerActivitySchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX),
  activityType: z.enum(['tab_switch', 'background', 'window_blur', 'fullscreen_exit', 'focus_repeat']),
  timestamp: z.number().optional(),
});

export const cheatActionSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX),
  alertId: z.string().min(1).max(80).optional(),
  playerId: z.string().min(1).max(80),
  action: z.enum(['dismiss', 'warn', 'kick']),
});
