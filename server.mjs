import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import next from 'next';
import { Server as SocketServer } from 'socket.io';
import { z } from 'zod';

const dev = process.env.NODE_ENV !== 'production';
const app = next({ dev });
const handle = app.getRequestHandler();
const httpServer = createServer((request, response) => handle(request, response));
const io = new SocketServer(httpServer, {
  cors: { origin: true, credentials: false },
  pingInterval: 25000,
  pingTimeout: 20000,
  maxHttpBufferSize: 1e6,
});

const rooms = new Map();
const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const optionSchema = z.string().trim().min(1).max(220);
const questionSchema = z.object({
  id: z.string().min(1).max(80),
  prompt: z.string().trim().min(1).max(700),
  options: z.array(optionSchema).min(2).max(6),
  correctIndex: z.number().int().min(0),
  explanation: z.string().max(1000).optional().default(''),
  hints: z.array(z.string().max(280)).max(3).optional().default([]),
  timeLimit: z.number().int().min(5).max(90),
}).refine((question) => question.correctIndex < question.options.length, { message: 'The correct choice must be one of the available options.' });
const createSchema = z.object({
  quiz: z.object({ id: z.string().max(100), title: z.string().trim().min(1).max(180), questions: z.array(questionSchema).min(1).max(50) }).passthrough(),
  mode: z.enum(['speed', 'mystery', 'survival', 'team']),
  maxPlayers: z.number().int().min(2).max(50),
  hostName: z.string().trim().min(1).max(40),
});
const joinSchema = z.object({ code: z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/i), nickname: z.string().trim().min(2).max(18), avatar: z.string().max(12), token: z.string().max(100).optional() });

function newCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) code += alphabet[Math.floor(Math.random() * alphabet.length)];
  return code;
}

function publicQuestion(room) {
  const question = room.quiz.questions[room.questionIndex];
  if (!question) return null;
  const active = room.status === 'active' || room.status === 'paused';
  const revealed = room.status === 'results';
  return {
    id: question.id,
    prompt: question.prompt,
    options: question.options.map((text, index) => ({ id: `${question.id}:${index}`, text })),
    durationMs: question.timeLimit * 1000,
    points: 100,
    deadlineAt: active ? room.deadlineAt : null,
    hintsAvailable: (question.hints || []).length,
    ...(revealed ? { correctIndex: question.correctIndex, explanation: question.explanation } : {}),
  };
}

function snapshot(room) {
  const players = [...room.players.values()]
    .sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt)
    .map((player) => ({
      id: player.id,
      nickname: player.nickname,
      avatar: player.avatar,
      score: player.score,
      answered: Boolean(room.answers[player.id]),
      ...(room.status === 'results' ? { lastCorrect: room.answers[player.id]?.correct ?? false } : {}),
    }));
  return {
    code: room.code,
    quizTitle: room.quiz.title,
    mode: room.mode,
    status: room.status,
    hostName: room.hostName,
    playerCount: players.length,
    maxPlayers: room.maxPlayers,
    players,
    questionIndex: room.questionIndex,
    totalQuestions: room.quiz.questions.length,
    currentQuestion: room.status === 'lobby' || room.status === 'completed' ? null : publicQuestion(room),
    answeredCount: Object.keys(room.answers).length,
    connected: true,
  };
}

function broadcast(room) {
  io.to(room.code).emit('room:state', snapshot(room));
}

function playerForSocket(socket, room) {
  if (socket.data.roomCode !== room.code || socket.data.role !== 'player') return null;
  const player = room.players.get(socket.data.participantId);
  return player?.socketId === socket.id ? player : null;
}

function hostForSocket(socket, room) {
  return socket.data.roomCode === room.code && socket.data.role === 'host' && socket.data.hostToken === room.hostToken;
}

function lockQuestion(room) {
  if (room.status !== 'active') return;
  clearTimeout(room.timer);
  room.timer = null;
  room.status = 'results';
  room.lockedAt = Date.now();
  broadcast(room);
}

function startQuestion(room) {
  const question = room.quiz.questions[room.questionIndex];
  if (!question) {
    room.status = 'completed';
    room.currentQuestionStartedAt = null;
    room.deadlineAt = null;
    broadcast(room);
    return;
  }
  room.status = 'active';
  room.answers = {};
  room.hintsUsed = {};
  room.currentQuestionStartedAt = Date.now();
  room.deadlineAt = room.currentQuestionStartedAt + question.timeLimit * 1000;
  clearTimeout(room.timer);
  room.timer = setTimeout(() => lockQuestion(room), question.timeLimit * 1000);
  broadcast(room);
}

function fail(ack, error) {
  if (typeof ack === 'function') ack({ ok: false, error });
}

io.on('connection', (socket) => {
  socket.on('room:create', (raw, ack) => {
    const parsed = createSchema.safeParse(raw);
    if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'Please check the quiz and room settings.');
    let code = newCode();
    for (let attempt = 0; rooms.has(code) && attempt < 12; attempt += 1) code = newCode();
    if (rooms.has(code)) return fail(ack, 'Could not allocate a unique room code. Please try again.');

    const { quiz, mode, maxPlayers, hostName } = parsed.data;
    const room = {
      code,
      quiz: { id: quiz.id, title: quiz.title, questions: quiz.questions.map((question) => ({ ...question, hints: question.hints || [] })) },
      mode,
      maxPlayers,
      hostName,
      hostToken: randomUUID(),
      hostSocketId: socket.id,
      players: new Map(),
      status: 'lobby',
      questionIndex: 0,
      currentQuestionStartedAt: null,
      deadlineAt: null,
      answers: {},
      hintsUsed: {},
      createdAt: Date.now(),
      timer: null,
    };
    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'host';
    socket.data.hostToken = room.hostToken;
    if (typeof ack === 'function') ack({ ok: true, code, hostToken: room.hostToken, playerCount: 0 });
    broadcast(room);
  });

  socket.on('host:reconnect', (raw, ack) => {
    const code = String(raw?.code || '').toUpperCase();
    const room = rooms.get(code);
    if (!room || typeof raw?.token !== 'string' || raw.token !== room.hostToken) return fail(ack, 'This host session has expired. Create a new room.');
    room.hostSocketId = socket.id;
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'host';
    socket.data.hostToken = room.hostToken;
    if (typeof ack === 'function') ack({ ok: true, state: snapshot(room) });
    broadcast(room);
  });

  socket.on('player:join', (raw, ack) => {
    const parsed = joinSchema.safeParse(raw);
    if (!parsed.success) return fail(ack, 'Check your nickname and room code.');
    const { code: rawCode, nickname, avatar, token } = parsed.data;
    const code = rawCode.toUpperCase();
    const room = rooms.get(code);
    if (!room) return fail(ack, 'We cannot find that room. Ask the host to check the code.');
    let player = token ? [...room.players.values()].find((item) => item.token === token) : null;
    if (!player && room.status !== 'lobby') return fail(ack, 'This round has already started. Ask the host before joining.');
    if (player) {
      player.socketId = socket.id;
      player.nickname = nickname;
      player.avatar = avatar;
      player.disconnected = false;
    } else {
      if (room.players.size >= room.maxPlayers) return fail(ack, 'This room is full.');
      if ([...room.players.values()].some((item) => item.nickname.toLowerCase() === nickname.toLowerCase())) return fail(ack, 'That nickname is already in the room. Try another one.');
      player = { id: randomUUID(), token: randomUUID(), socketId: socket.id, nickname, avatar, score: 0, joinedAt: Date.now(), disconnected: false };
      room.players.set(player.id, player);
    }
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.role = 'player';
    socket.data.participantId = player.id;
    const ownAnswer = room.answers[player.id];
    if (typeof ack === 'function') ack({ ok: true, token: player.token, participantId: player.id, state: snapshot(room), ownAnswer: ownAnswer ? { answerIndex: ownAnswer.answerIndex, correct: ownAnswer.correct } : undefined });
    broadcast(room);
  });

  socket.on('game:start', (raw, ack) => {
    const room = rooms.get(String(raw?.code || '').toUpperCase());
    if (!room || !hostForSocket(socket, room)) return fail(ack, 'Only this room’s host can start the game.');
    if (room.status !== 'lobby') return fail(ack, 'This room has already started.');
    if (room.players.size < 1) return fail(ack, 'Invite at least one player before starting.');
    room.questionIndex = 0;
    if (typeof ack === 'function') ack({ ok: true });
    startQuestion(room);
  });

  socket.on('game:answer', (raw, ack) => {
    const code = String(raw?.code || '').toUpperCase();
    const room = rooms.get(code);
    const player = room && playerForSocket(socket, room);
    const index = raw?.answerIndex;
    if (!room || !player) return fail(ack, 'Reconnect to the room before answering.');
    if (room.status !== 'active' || Date.now() > room.deadlineAt) return fail(ack, 'That question is already locked.');
    if (room.answers[player.id]) return fail(ack, 'Your answer is already in.');
    if (!Number.isInteger(index) || index < 0 || index >= room.quiz.questions[room.questionIndex].options.length) return fail(ack, 'That answer is not one of the choices.');
    const question = room.quiz.questions[room.questionIndex];
    const correct = index === question.correctIndex;
    const elapsedRatio = Math.max(0, (room.deadlineAt - Date.now()) / (question.timeLimit * 1000));
    const speedBonus = correct ? Math.round(50 * elapsedRatio) : 0;
    const points = correct ? Math.max(0, 100 + speedBonus - (room.hintsUsed[player.id] ? 25 : 0)) : 0;
    player.score += points;
    room.answers[player.id] = { answerIndex: index, correct, points, submittedAt: Date.now() };
    if (typeof ack === 'function') ack({ ok: true, accepted: true });
    broadcast(room);
    if (room.players.size > 0 && Object.keys(room.answers).length >= room.players.size) lockQuestion(room);
  });

  socket.on('hint:request', (raw, ack) => {
    const code = String(raw?.code || '').toUpperCase();
    const room = rooms.get(code);
    const player = room && playerForSocket(socket, room);
    if (!room || !player) return fail(ack, 'Reconnect before asking for a hint.');
    if (room.status !== 'active') return fail(ack, 'Hints are available while a question is open.');
    if (room.answers[player.id]) return fail(ack, 'Your answer is already in.');
    if (room.hintsUsed[player.id]) return fail(ack, 'You have used your hint for this question.');
    const question = room.quiz.questions[room.questionIndex];
    const hint = (question.hints || []).find((item) => item.trim());
    if (!hint) return fail(ack, 'No hint is available for this question.');
    room.hintsUsed[player.id] = true;
    player.score = Math.max(0, player.score - 25);
    if (typeof ack === 'function') ack({ ok: true, hint, penalty: 25 });
    broadcast(room);
  });

  socket.on('game:next', (raw, ack) => {
    const room = rooms.get(String(raw?.code || '').toUpperCase());
    if (!room || !hostForSocket(socket, room)) return fail(ack, 'Only this room’s host can move the game forward.');
    if (room.status !== 'results') return fail(ack, 'Wait for the question results first.');
    room.questionIndex += 1;
    if (typeof ack === 'function') ack({ ok: true });
    startQuestion(room);
  });

  socket.on('game:pause', (raw, ack) => {
    const room = rooms.get(String(raw?.code || '').toUpperCase());
    if (!room || !hostForSocket(socket, room)) return fail(ack, 'Only this room’s host can pause it.');
    if (room.status !== 'active') return fail(ack, 'Only an active question can be paused.');
    room.remainingMs = Math.max(0, room.deadlineAt - Date.now());
    room.status = 'paused';
    clearTimeout(room.timer);
    room.timer = null;
    if (typeof ack === 'function') ack({ ok: true });
    broadcast(room);
  });

  socket.on('game:resume', (raw, ack) => {
    const room = rooms.get(String(raw?.code || '').toUpperCase());
    if (!room || !hostForSocket(socket, room)) return fail(ack, 'Only this room’s host can resume it.');
    if (room.status !== 'paused') return fail(ack, 'This room is not paused.');
    room.status = 'active';
    room.deadlineAt = Date.now() + (room.remainingMs || 0);
    room.timer = setTimeout(() => lockQuestion(room), room.remainingMs || 0);
    if (typeof ack === 'function') ack({ ok: true });
    broadcast(room);
  });

  socket.on('room:request_state', (raw, ack) => {
    const room = rooms.get(String(raw?.code || '').toUpperCase());
    if (!room || socket.data.roomCode !== room.code) return fail(ack, 'You are not connected to that room.');
    if (typeof ack === 'function') ack({ ok: true, state: snapshot(room) });
  });

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.roomCode);
    if (!room) return;
    if (socket.data.role === 'player') {
      const player = room.players.get(socket.data.participantId);
      if (player?.socketId === socket.id) { player.disconnected = true; broadcast(room); }
    }
  });
});

await app.prepare();
const port = Number(process.env.PORT || 3000);
httpServer.listen(port, '0.0.0.0', () => {
  console.log(`Quiz Arena listening on 0.0.0.0:${port} (${dev ? 'development' : 'production'})`);
});
