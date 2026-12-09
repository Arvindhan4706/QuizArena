import { z } from 'zod';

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
}).refine((q) => q.correctIndex < q.options.length, {
  message: 'The correct choice must be one of the available options.',
});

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
  smartBoardMode: z.boolean().optional().default(false),
  modeSettings: z.object({
    initialLives: z.number().int().min(1).max(5).optional().default(3),
    teamCount: z.number().int().min(2).max(4).optional().default(2),
  }).optional().default({}),
}).refine((data) => data.quizId || data.quiz?.id, {
  message: 'Please select a quiz from your library to host.',
});

export const joinRoomSchema = z.object({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/i),
  nickname: z.string().trim().min(2).max(20),
  avatar: z.string().max(12),
  token: z.string().max(100).optional(),
  teamId: z.string().max(20).optional(),
});

export const answerSchema = z.object({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/i),
  answerIndex: z.number().int().min(0).max(10),
  questionId: z.string().max(80).optional(),
  submissionNonce: z.string().max(64).optional(),
});

export const hostActionSchema = z.object({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/i),
});

export const renamePlayerSchema = z.object({
  code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/i),
  nickname: z.string().trim().min(2).max(20),
});
