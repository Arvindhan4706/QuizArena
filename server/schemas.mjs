import { z } from 'zod';

export const ROOM_CODE_REGEX = /^\d{4}$/;

export const DISPLAY_MODES = [
  'smartboard_only',
  'player_and_smartboard',
  'smartboard_question_private_options',
];

export const PROGRESSION_MODES = ['manual', 'auto'];

export const optionSchema = z.string().trim().min(1).max(220);

export const questionSchema = z.object({
  id: z.string().min(1).max(80),
  prompt: z.string().trim().min(1).max(700),
  options: z.array(optionSchema).min(2).max(6),
  correctIndex: z.number().int().min(0),
  correctIndices: z.array(z.number().int().min(0)).min(1).optional(),
  explanation: z.string().max(1000).optional().default(''),
  hints: z.array(z.string().max(280)).max(5).optional().default([]),
  timeLimit: z.number().int().min(5).max(120),
  mediaType: z.enum(['none', 'image', 'audio', 'video']).optional().default('none'),
  mediaUrl: z.string().max(1500000).optional(),
}).refine((q) => {
  if (q.correctIndex >= q.options.length) return false;
  if (Array.isArray(q.correctIndices) && q.correctIndices.some((i) => i < 0 || i >= q.options.length)) return false;
  return true;
}, {
  message: 'All correct choices must reference available options.',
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
  autoAdvanceDelayMs: z.number().int().min(2000).max(30000).optional().default(5000),
  modeSettings: z.object({
    initialLives: z.number().int().min(1).max(5).optional().default(3),
    teamCount: z.number().int().min(2).max(4).optional().default(2),
  }).optional().default({}),
}).refine((data) => data.quizId || data.quiz?.id, {
  message: 'Please select a quiz from your library to host.',
});

export const joinRoomSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Room PIN must be 4 numeric digits.'),
  nickname: z.string().trim().min(2).max(20),
  avatar: z.string().max(12),
  token: z.string().max(100).optional(),
  teamId: z.string().max(20).optional(),
});

export const answerSchema = z.object({
  code: z.string().trim().regex(ROOM_CODE_REGEX, 'Invalid 4-digit Room PIN.'),
  answerIndex: z.number().int().min(0).max(10),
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
