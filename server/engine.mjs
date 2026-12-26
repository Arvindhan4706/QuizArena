import { randomUUID } from 'node:crypto';
import { RoomManager } from './rooms.mjs';
import { RateLimiter } from './rateLimiter.mjs';
import {
  createRoomSchema,
  joinRoomSchema,
  answerSchema,
  hostActionSchema,
  renamePlayerSchema,
  displayControlSchema,
  progressionControlSchema,
  podiumControlSchema,
  playerActivitySchema,
  cheatActionSchema,
  getCorrectIndices,
  gradeQuestionAnswer,
  isCorrectAnswer,
} from './schemas.mjs';
import { resolveSessionUser, verifyHostQuizOwnership, getAuthoritativeQuiz } from './quizStore.mjs';
import { resolveRequestAuth } from './supabaseAuth.mjs';
import { localStore } from './db.mjs';
import {
  getPlayerOptionOrder,
  isPlayerQuarantined,
  normalizeAntiCheatConfig,
  recordSecurityEvent,
  registerAbuseSignal,
  sanitizeNickname,
} from './antiCheat.mjs';
import { logger } from './logger.mjs';

let sharedRoomManager = null;

function recordCheatAlertInternal(roomManager, room, player, actType, sourceSocket = null) {
  if (!room || !player || room.status !== 'active') {
    return { ok: true, ignored: true };
  }
  const dedupeKey = `${player.id}:${actType}`;
  const now = Date.now();
  if (!(room.lastCheatByPlayer instanceof Map)) room.lastCheatByPlayer = new Map();
  const prevTs = room.lastCheatByPlayer.get(dedupeKey) || 0;
  if (now - prevTs < 1500) {
    return { ok: true, deduped: true };
  }
  room.lastCheatByPlayer.set(dedupeKey, now);

  const labelMap = {
    tab_switch: 'Browser tab switched',
    background: 'Application moved to background',
    window_blur: 'Window lost focus',
    fullscreen_exit: 'Exited fullscreen mode',
    focus_repeat: 'Repeated focus changes detected',
  };
  const prevViolations = player.violationCount || 0;
  player.violationCount = prevViolations + 1;

  const alert = {
    id: randomUUID(),
    playerId: player.id,
    playerName: player.nickname,
    avatar: player.avatar,
    roomCode: room.code,
    activityType: actType,
    activityLabel: labelMap[actType] || actType,
    questionNumber: (room.questionIndex || 0) + 1,
    timestamp: new Date(now).toISOString(),
    previousViolations: prevViolations,
    totalViolations: player.violationCount,
    status: player.disconnected ? 'Disconnected' : 'Suspicious activity detected',
    dismissed: false,
    warned: false,
  };
  if (!Array.isArray(room.cheatAlerts)) room.cheatAlerts = [];
  room.cheatAlerts.unshift(alert);
  if (room.cheatAlerts.length > 100) room.cheatAlerts.length = 100;

  recordSecurityEvent(room, `browser_${actType}`, {
    roomCode: room.code,
    mode: room.mode,
    actorId: player.id,
    socketId: sourceSocket?.id || null,
    questionNumber: alert.questionNumber,
  });

  if (room.hostSocketId && roomManager.io?.sockets?.sockets) {
    const hostSocket = roomManager.io.sockets.sockets.get(room.hostSocketId);
    if (hostSocket) hostSocket.emit('host:cheat_alert', alert);
  }
  roomManager.broadcast(room, false);
  return { ok: true, alertId: alert.id };
}

export function reportPlayerActivityBeacon({ code, playerToken, participantId, activityType }) {
  if (!sharedRoomManager) return { ok: false, ignored: true };
  const parsed = playerActivitySchema.safeParse({ code, activityType });
  if (!parsed.success) return { ok: false, error: 'Invalid activity event.' };
  const room = sharedRoomManager.getRoom(parsed.data.code);
  if (!room) return { ok: false, error: 'Room not found.' };
  let player = null;
  for (const p of room.players.values()) {
    if (playerToken && p.token === playerToken) { player = p; break; }
    if (!playerToken && participantId && p.id === participantId) { player = p; break; }
  }
  if (!player) return { ok: false, error: 'Unauthorized activity report.' };
  return recordCheatAlertInternal(sharedRoomManager, room, player, parsed.data.activityType, null);
}

export function setupSocketEngine(io) {
  const roomManager = new RoomManager(io);
  sharedRoomManager = roomManager;
  roomManager.restoreCheckpoints();
  const connJoinLimiter = new RateLimiter(60000, process.env.NODE_ENV === 'production' ? 600 : 12000);
  const socketActionLimiter = new RateLimiter(60000, process.env.NODE_ENV === 'production' ? 120 : 2000);
  const rateCleanupTimer = setInterval(() => {
    connJoinLimiter.cleanup();
    socketActionLimiter.cleanup();
  }, 60_000);
  if (typeof rateCleanupTimer.unref === 'function') rateCleanupTimer.unref();

  function logSuspicious(event, socket, details = {}, room = null) {
    recordSecurityEvent(room || roomManager.getRoom(socket.data?.roomCode), event, {
      socketId: socket.id,
      role: socket.data?.role || null,
      ...details,
    });
  }

  function fail(ack, error) {
    if (typeof ack === 'function') ack({ ok: false, error });
  }

  function isAuthorizedHost(socket, room) {
    return (
      socket.data.roomCode === room.code &&
      socket.data.role === 'host' &&
      socket.data.hostToken === room.hostToken
    );
  }

  function getAuthorizedPlayer(socket, room) {
    if (socket.data.roomCode !== room.code || socket.data.role !== 'player') return null;
    const player = room.players.get(socket.data.participantId);
    return player && player.socketId === socket.id ? player : null;
  }

  async function resolveSocketAuthUser(socket, sessionToken = null) {
    const legacy = resolveSessionUser(sessionToken, socket.handshake.headers?.cookie);
    if (legacy) return legacy;
    if (!sessionToken && socket.data?._httpSessionUser) return socket.data._httpSessionUser;
    try {
      const hdrs = { ...(socket.handshake?.headers || {}) };
      if (sessionToken && typeof sessionToken === 'string' && sessionToken.includes('.')) {
        hdrs.authorization = `Bearer ${sessionToken.trim()}`;
      }
      const resolved = await resolveRequestAuth(
        { headers: hdrs },
        null,
        { localStore, isSecure: false }
      );
      if (resolved?.user) {
        const mapped = {
          id: resolved.user.id,
          email: resolved.user.email,
          name: resolved.user.name,
          role: resolved.user.role || 'user',
          avatar: resolved.user.avatar || 'kaelen',
        };
        socket.data._httpSessionUser = mapped;
        return mapped;
      }
    } catch {}
    return null;
  }

  io.on('connection', (socket) => {
    const socketIp = socket.handshake.address || socket.id;

    // 1. Create Room (Host)
    socket.on('room:create', async (raw, ack) => {
      if (!connJoinLimiter.check(socketIp, 5)) {
        logSuspicious('rate_limit_exceeded', socket, { action: 'room:create' });
        return fail(ack, 'Too many requests. Please slow down.');
      }

      const parsed = createRoomSchema.safeParse(raw);
      if (!parsed.success) {
        return fail(ack, parsed.error.issues[0]?.message || 'Invalid room configuration.');
      }

      try {
        const quizId = parsed.data.quizId || parsed.data.quiz?.id;
        const user = await resolveSocketAuthUser(socket, parsed.data.sessionToken);

        let authoritativeQuiz = null;

        if (!user) {
          // Allow isolated development fixtures only if explicitly requested during non-production testing
          if (process.env.NODE_ENV !== 'production' && (raw._testFixture || !quizId) && raw.quiz) {
            authoritativeQuiz = raw.quiz;
          } else {
            return fail(ack, 'Authentication required: You must be registered and logged in to host a game room.');
          }
        } else if (parsed.data.quizId) {
          // Explicit DB / starter quizId lookup with ownership check
          const verification = verifyHostQuizOwnership(parsed.data.quizId, user);
          if (!verification.ok) {
            return fail(ack, verification.error);
          }
          authoritativeQuiz = verification.quiz;
        } else if (parsed.data.quiz && Array.isArray(parsed.data.quiz.questions) && parsed.data.quiz.questions.length > 0) {
          // Inline starter quiz sent by Host.tsx (or canonical starter id)
          const existingOrStarter = getAuthoritativeQuiz(parsed.data.quiz.id);
          if (existingOrStarter) {
            const verification = verifyHostQuizOwnership(parsed.data.quiz.id, user);
            if (!verification.ok) {
              return fail(ack, verification.error);
            }
            authoritativeQuiz = verification.quiz;
          } else {
            authoritativeQuiz = {
              id: parsed.data.quiz.id,
              title: parsed.data.quiz.title || 'Starter Quiz',
              isSeed: true,
              questions: parsed.data.quiz.questions.map((qq, idx) => ({
                ...qq,
                id: qq.id || `q-${idx + 1}`,
                type: qq.type || 'mcq',
                timeLimit: Math.max(5, Math.min(120, Number(qq.timeLimit) || 20)),
                explanation: qq.explanation || '',
                hints: Array.isArray(qq.hints) ? qq.hints : [],
              })),
            };
          }
        } else {
          const verification = verifyHostQuizOwnership(quizId, user);
          if (!verification.ok) {
            return fail(ack, verification.error);
          }
          authoritativeQuiz = verification.quiz;
        }

        const roomConfig = {
          quiz: authoritativeQuiz,
          mode: parsed.data.mode,
          maxPlayers: parsed.data.maxPlayers,
          hostName: user?.name || parsed.data.hostName || 'Host',
          hostAvatar: user?.avatar || 'dr-evelyn',
          modeSettings: parsed.data.modeSettings,
          antiCheatMode: parsed.data.antiCheatMode,
          smartBoardMode: parsed.data.smartBoardMode !== false,
          displayMode: parsed.data.displayMode || 'smartboard_only',
          progressionMode: parsed.data.progressionMode || 'manual',
          autoAdvanceDelayMs: parsed.data.autoAdvanceDelayMs || 10000,
          randomizeQuestions: parsed.data.randomizeQuestions,
          randomizeOptions: parsed.data.randomizeOptions,
        };

        const room = roomManager.createRoom(roomConfig);
        room.hostUserId = user?.id || null;
        room.hostSocketId = socket.id;

        socket.join(room.code);
        socket.data.roomCode = room.code;
        socket.data.role = 'host';
        socket.data.hostToken = room.hostToken;
        socket.data.hostUserId = user?.id || null;
        roomManager.saveCheckpoint(room);

        if (typeof ack === 'function') {
          ack({
            ok: true,
            code: room.code,
            hostToken: room.hostToken,
            playerCount: 0,
            mode: room.mode,
            quizTitle: authoritativeQuiz.title,
            antiCheatMode: room.antiCheatMode,
          });
        }

        roomManager.broadcast(room);
      } catch (err) {
        return fail(ack, err.message || 'Could not create room.');
      }
    });

    // 2. Host Reconnect
    socket.on('host:reconnect', async (raw, ack) => {
      const code = String(raw?.code || '').trim().toUpperCase();
      const token = String(raw?.token || '');
      const room = roomManager.getRoom(code);
      const user = await resolveSocketAuthUser(socket, raw?.sessionToken);
      const tokenMatch = Boolean(room && token && token === room.hostToken);
      const ownerMatch = Boolean(room && room.hostUserId && user?.id && room.hostUserId === user.id);

      if (!room || (!tokenMatch && !ownerMatch)) {
        return fail(ack, 'This host session has expired or is invalid.');
      }

      room.hostSocketId = socket.id;
      room.hostDisconnected = false;
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.role = 'host';
      socket.data.hostToken = room.hostToken;

      if (typeof ack === 'function') {
        ack({ ok: true, state: roomManager.getSnapshot(room), cheatAlerts: room.cheatAlerts || [] });
      }
      if (Array.isArray(room.cheatAlerts) && room.cheatAlerts.length > 0) {
        socket.emit('host:cheat_history', { code, alerts: room.cheatAlerts });
      }
      roomManager.emitPersonalizedQuestions(room, socket, null);
      roomManager.broadcast(room, true);
    });

    // 4b. Spectator Join (read-only live viewer)
    socket.on('room:spectate', (raw, ack) => {
      const code = String(raw?.code || '').trim().toUpperCase();
      const room = roomManager.getRoom(code);
      if (!room) {
        return fail(ack, 'Room not found. Check the room code and try again.');
      }
      if (!room.spectators) room.spectators = new Set();
      room.spectators.add(socket.id);
      socket.join(code);
      socket.data.roomCode = code;
      socket.data.role = 'spectator';
      if (typeof ack === 'function') {
        ack({ ok: true, state: roomManager.getSnapshot(room), cheatAlerts: room.cheatAlerts || [] });
      }
      if (Array.isArray(room.cheatAlerts) && room.cheatAlerts.length > 0) {
        socket.emit('host:cheat_history', { code, alerts: room.cheatAlerts });
      }
      roomManager.emitPersonalizedQuestions(room, socket, null);
      roomManager.broadcast(room, false);
    });

    // 3. Player Join
    socket.on('player:join', async (raw, ack) => {
      if (!connJoinLimiter.check(socketIp, 2)) {
        logSuspicious('rate_limit_exceeded', socket, { action: 'player:join' });
        return fail(ack, 'Too many join attempts. Please slow down.');
      }

      const parsed = joinRoomSchema.safeParse(raw);
      if (!parsed.success) {
        return fail(ack, parsed.error.issues[0]?.message || 'Please check your nickname and room code.');
      }

      const { code: rawCode, nickname: rawNick, avatar, token, teamId, deviceId } = parsed.data;
      const nickCheck = sanitizeNickname(rawNick);
      if (!nickCheck.ok) {
        return fail(ack, nickCheck.error);
      }
      const nickname = nickCheck.nickname;
      const code = rawCode.toUpperCase();
      const room = roomManager.getRoom(code);

      if (!room) {
        return fail(ack, 'Room not found. Check the room code and try again.');
      }

      const sessionUser = await resolveSocketAuthUser(socket, null);
      if (sessionUser?.id && room.kickedIds?.has(sessionUser.id)) {
        return fail(ack, 'You were removed from this room by the host.');
      }
      if (deviceId && room.kickedDeviceIds?.has(deviceId)) {
        return fail(ack, 'This device was removed from this room by the host.');
      }

      // Check if player is reconnecting with existing token or authenticated guest/user cookie
      let player = token
        ? [...room.players.values()].find((p) => p.token === token)
        : null;
      if (!player && sessionUser?.id) {
        player = [...room.players.values()].find((p) => p.userId === sessionUser.id && p.disconnected);
      }
      if (!player && deviceId) {
        const activeSameDevice = [...room.players.values()].find((p) => !p.isBot && !p.disconnected && p.deviceId && p.deviceId === deviceId);
        if (activeSameDevice) {
          return fail(ack, 'This device is already in the room. Only one entry per student is allowed.');
        }
        player = [...room.players.values()].find((p) => !p.isBot && p.disconnected && p.deviceId && p.deviceId === deviceId) || null;
      }

      if (!player && room.isLocked) {
        return fail(ack, 'This lobby is locked by the host.');
      }

      if (!player && room.status !== 'lobby') {
        return fail(ack, 'This round has already started. Ask the host before joining.');
      }

      const isNewJoin = !player;
      if (player) {
        // Reconnection — reconcile existing identity without duplicating or colliding
        const dupNick = [...room.players.values()].some(
          (p) => p.id !== player.id && p.nickname.toLowerCase() === nickname.toLowerCase()
        );
        player.socketId = socket.id;
        if (!dupNick) player.nickname = nickname;
        player.avatar = avatar;
        player.disconnected = false;
        player.disconnectedAt = null;
      } else {
        // New player
        if (room.players.size >= room.maxPlayers) {
          return fail(ack, 'This room is full.');
        }

        // Reclaim any disconnected player slot with the same nickname so rejoining doesn't create "Name #2"
        const disconnectedDup = [...room.players.values()].find(
          (p) => !p.isBot && p.disconnected && p.nickname.toLowerCase() === nickname.toLowerCase()
        );
        if (disconnectedDup) {
          room.players.delete(disconnectedDup.id);
        }

        // Duplicate nickname handling: auto-disambiguate cleanly for Skribbl-style instant entry
        let resolvedNickname = nickname;
        const hasNick = (candidate) => [...room.players.values()].some(
          (p) => p.nickname.toLowerCase() === candidate.toLowerCase()
        );
        if (hasNick(resolvedNickname)) {
          let suffix = 2;
          while (suffix < 100) {
            const tag = ` #${suffix}`;
            const candidate = `${nickname.slice(0, Math.max(1, 20 - tag.length))}${tag}`;
            if (!hasNick(candidate)) {
              resolvedNickname = candidate;
              break;
            }
            suffix += 1;
          }
          if (hasNick(resolvedNickname)) {
            return fail(ack, 'That nickname is already taken in this room.');
          }
        }

        player = {
          id: randomUUID(),
          // Bind guest/linked participants to their verified server session cookie.
          userId: sessionUser?.id || null,
          deviceId: deviceId || null,
          token: randomUUID(),
          socketId: socket.id,
          nickname: resolvedNickname,
          avatar,
          score: 0,
          answerHistory: [],
          ready: false,
          joinedAt: Date.now(),
          disconnected: false,
          disconnectedAt: null,
        };

        if (room.engine && typeof room.engine.initPlayer === 'function') {
          room.engine.initPlayer(player, teamId);
        }

        room.players.set(player.id, player);
      }

      socket.join(code);
      socket.data.roomCode = code;
      socket.data.role = 'player';
      socket.data.participantId = player.id;

      const ownAnswer = room.answers[player.id];

      if (typeof ack === 'function') {
        const currentOrder = (room.randomizeOptions && room.quiz.questions[room.questionIndex])
          ? getPlayerOptionOrder(room.code, room.quiz.questions[room.questionIndex].id, player.id, room.quiz.questions[room.questionIndex].options.length, true)
          : null;
        ack({
          ok: true,
          token: player.token,
          participantId: player.id,
          nickname: player.nickname,
          state: room.players.size <= 35 ? roomManager.getSnapshot(room) : undefined,
          teamId: player.teamId,
          lives: player.lives,
          ownAnswer: ownAnswer ? {
            answerIndex: ownAnswer.clientAnswerIndex ?? (currentOrder ? currentOrder.indexOf(ownAnswer.answerIndex) : ownAnswer.answerIndex),
            isCorrect: ownAnswer.isCorrect,
          } : undefined,
        });
      }

      roomManager.emitPersonalizedQuestions(room, socket, player);
      roomManager.broadcast(room, room.players.size <= 15);
      socket.to(code).emit('room:roster_event', {
        code,
        eventId: randomUUID(),
        type: isNewJoin ? 'joined' : 'reconnected',
        participantId: player.id,
        nickname: player.nickname,
        participantCount: 1 + room.players.size,
      });
    });

    // Display-name update (authorized player or host inside their own room)
    socket.on('player:rename', (raw, ack) => {
      if (!socketActionLimiter.check(socket.id, 1)) {
        return fail(ack, 'Too many rename attempts. Please slow down.');
      }
      const parsed = renamePlayerSchema.safeParse(raw);
      if (!parsed.success) {
        return fail(ack, parsed.error.issues[0]?.message || 'Display name must be 2–20 characters.');
      }
      const nickCheck = sanitizeNickname(parsed.data.nickname);
      if (!nickCheck.ok) {
        return fail(ack, nickCheck.error);
      }
      const code = parsed.data.code.toUpperCase();
      const room = roomManager.getRoom(code);
      if (!room || room.status === 'closed' || socket.data.roomCode !== room.code) {
        return fail(ack, 'Not connected to this room.');
      }

      if (isAuthorizedHost(socket, room)) {
        room.hostName = nickCheck.nickname;
        roomManager.saveCheckpoint(room);
        if (typeof ack === 'function') ack({ ok: true, nickname: room.hostName });
        roomManager.broadcast(room, true);
        io.to(room.code).emit('room:roster_event', {
          code: room.code,
          eventId: randomUUID(),
          type: 'renamed',
          participantId: 'host',
          nickname: room.hostName,
          participantCount: 1 + room.players.size,
        });
        return;
      }

      const player = getAuthorizedPlayer(socket, room);
      if (!player) {
        logSuspicious('unauthorized_rename_attempt', socket, { code }, room);
        return fail(ack, 'Only joined participants can update their display name.');
      }
      const collision = [...room.players.values()].some(
        (p) => p.id !== player.id && p.nickname.toLowerCase() === nickCheck.nickname.toLowerCase()
      );
      if (collision) {
        return fail(ack, 'That display name is already taken in this room.');
      }
      player.nickname = nickCheck.nickname;
      roomManager.saveCheckpoint(room);
      if (typeof ack === 'function') ack({ ok: true, nickname: player.nickname });
      roomManager.broadcast(room, true);
      io.to(room.code).emit('room:roster_event', {
        code: room.code,
        eventId: randomUUID(),
        type: 'renamed',
        participantId: player.id,
        nickname: player.nickname,
        participantCount: 1 + room.players.size,
      });
    });

    // Players can signal readiness while the host remains authoritative over start.
    socket.on('player:ready', (raw, ack) => {
      const room = roomManager.getRoom(String(raw?.code || '').trim().toUpperCase());
      const player = room ? getAuthorizedPlayer(socket, room) : null;
      if (!room || !player || room.status !== 'lobby') return fail(ack, 'Ready status is only available in the lobby.');
      player.ready = raw?.ready !== false;
      if (typeof ack === 'function') ack({ ok: true, ready: player.ready });
      roomManager.broadcast(room, false);
    });

    // 4. Game Start (Host)
    socket.on('game:start', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the host can start the game.');
      }
      if (room.status !== 'lobby') {
        return fail(ack, 'The game has already started.');
      }
      if (room.players.size < 1) {
        return fail(ack, 'Wait for at least one player to join.');
      }

      room.questionIndex = 0;
      if (typeof ack === 'function') ack({ ok: true });
      if (raw?.withIntro === true) {
        roomManager.startIntro(room);
      } else {
        roomManager.startQuestion(room);
        // Trigger realistic AI challenger answers if bots are in the room
        simulateBotAnswers(room, io, roomManager);
      }
    });

    // 5. Game Answer (Player)
    socket.on('game:answer', (raw, ack) => {
      if (!socketActionLimiter.check(socket.id, 1)) {
        const rm = roomManager.getRoom(raw?.code || socket.data.roomCode);
        logSuspicious('rate_limit_exceeded', socket, { action: 'game:answer' }, rm);
        return fail(ack, 'Too many submissions. Please wait a moment.');
      }

      const parsed = answerSchema.safeParse(raw);
      if (!parsed.success) {
        return fail(ack, 'Invalid answer submission.');
      }

      const room = roomManager.getRoom(parsed.data.code);
      if (room && socket.data.roomCode && socket.data.roomCode !== room.code) {
        logSuspicious('cross_room_attempt', socket, { attemptedRoom: room.code }, room);
        return fail(ack, 'Cross-room submissions are blocked.');
      }

      const player = room && getAuthorizedPlayer(socket, room);
      if (!room || !player) {
        return fail(ack, 'Please reconnect before answering.');
      }

      const quarantineSec = isPlayerQuarantined(player);
      if (quarantineSec > 0) {
        return fail(ack, `Temporary fair-play cooldown active. Try again in ${quarantineSec}s.`);
      }

      if (room.status !== 'active' || Date.now() > room.deadlineAt) {
        logSuspicious('late_answer', socket, { playerId: player.id }, room);
        if (room.antiCheatMode !== 'standard') registerAbuseSignal(player, room);
        return fail(ack, 'That question is already locked.');
      }

      const question = room.quiz.questions[room.questionIndex];
      if (!question) return fail(ack, 'No active question.');
      if (parsed.data.questionId && parsed.data.questionId !== question.id) {
        logSuspicious('replay_submission', socket, { playerId: player.id, sentQuestionId: parsed.data.questionId }, room);
        registerAbuseSignal(player, room);
        return fail(ack, 'Submitted answer belongs to a different question.');
      }
      if (parsed.data.submissionNonce) {
        if (!room.seenNonces) room.seenNonces = new Set();
        const nonceKey = `${player.id}:${parsed.data.submissionNonce}`;
        if (room.seenNonces.has(nonceKey)) {
          logSuspicious('replay_submission', socket, { playerId: player.id }, room);
          return fail(ack, 'Duplicate submission blocked.');
        }
        room.seenNonces.add(nonceKey);
      }

      if (room.answers[player.id]) {
        logSuspicious('duplicate_answer_attempt', socket, { playerId: player.id }, room);
        if (room.antiCheatMode !== 'standard') registerAbuseSignal(player, room);
        return fail(ack, 'Your answer is already in.');
      }

      // Check if Survival Arena allows answering (not eliminated)
      if (room.engine && typeof room.engine.canAnswer === 'function') {
        if (!room.engine.canAnswer(player)) {
          logSuspicious('eliminated_player_answer_attempt', socket, { playerId: player.id }, room);
          return fail(ack, 'You are currently a spectator and cannot submit answers.');
        }
      }

      const qType = question.type || 'mcq';
      const clientIndex = Number.isInteger(parsed.data.answerIndex) ? parsed.data.answerIndex : 0;
      let canonicalIndex = clientIndex;
      let canonicalOrder = null;

      if (qType === 'mcq' || qType === 'poll' || qType === 'ordering') {
        if (qType === 'ordering') {
          const order = getPlayerOptionOrder(room.code, question.id, player.id, question.options.length, Boolean(room.randomizeOptions));
          canonicalOrder = Array.isArray(parsed.data.answerOrder)
            ? parsed.data.answerOrder.map((ci) => order[ci]).filter((v) => typeof v === 'number')
            : [];
        } else {
          if (clientIndex >= question.options.length) {
            logSuspicious('out_of_range_answer', socket, { playerId: player.id, index: clientIndex }, room);
            return fail(ack, 'Option index out of range.');
          }
          const order = getPlayerOptionOrder(room.code, question.id, player.id, question.options.length, Boolean(room.randomizeOptions && qType === 'mcq'));
          canonicalIndex = order[clientIndex];
          if (typeof canonicalIndex !== 'number' || canonicalIndex < 0 || canonicalIndex >= question.options.length) {
            return fail(ack, 'Invalid option index.');
          }
        }
      }

      const index = canonicalIndex;
      const totalDuration = question.timeLimit * 1000;
      const remainingMs = Math.max(0, room.deadlineAt - Date.now());
      const elapsedRatio = Math.max(0, remainingMs / totalDuration);

      // Grade via unified multi-type grader & mode engine
      let scoreResult = { isCorrect: false, points: 0, isSurvey: false, responseLabel: '' };
      if (qType === 'mcq') {
        if (room.engine && typeof room.engine.scoreAnswer === 'function') {
          scoreResult = room.engine.scoreAnswer(player, index, question, elapsedRatio);
        } else {
          const isCorrect = isCorrectAnswer(question, index);
          const pts = isCorrect ? Math.round(100 + 50 * elapsedRatio) : 0;
          player.score += pts;
          scoreResult = { isCorrect, points: pts };
        }
        scoreResult.isSurvey = false;
        scoreResult.responseLabel = question.options?.[index] || '';
      } else {
        const g = gradeQuestionAnswer(question, {
          answerIndex: index,
          answerText: parsed.data.answerText,
          answerNumber: parsed.data.answerNumber,
          answerOrder: canonicalOrder,
        });
        const pts = !g.isSurvey && g.isCorrect ? Math.round(100 + 50 * elapsedRatio) : 0;
        if (pts > 0) player.score += pts;
        scoreResult = { isCorrect: g.isCorrect, points: pts, isSurvey: g.isSurvey, responseLabel: g.responseLabel };
      }

      // Record per-question teacher report stats
      if (!room.questionStats) room.questionStats = {};
      if (!room.questionStats[question.id]) {
        room.questionStats[question.id] = { answered: 0, correct: 0, responses: {} };
      }
      const qStat = room.questionStats[question.id];
      qStat.answered += 1;
      if (scoreResult.isCorrect) qStat.correct += 1;
      const respKey = String(scoreResult.responseLabel || '').trim().slice(0, 60);
      if (respKey) qStat.responses[respKey] = (qStat.responses[respKey] || 0) + 1;

      if (player.doubleNext) {
        player.doubleNext = false;
        if (!scoreResult.isSurvey && scoreResult.isCorrect && scoreResult.points > 0) {
          player.score += scoreResult.points;
          scoreResult.points *= 2;
        }
      }

      room.answers[player.id] = {
        answerIndex: index,
        clientAnswerIndex: clientIndex,
        isCorrect: scoreResult.isCorrect,
        isSurvey: Boolean(scoreResult.isSurvey),
        points: scoreResult.points,
        responseLabel: scoreResult.responseLabel || '',
        submittedAt: Date.now(),
        ...scoreResult,
      };
      player.answerHistory.push({
        questionId: question.id,
        answerIndex: index,
        isCorrect: scoreResult.isCorrect,
        isSurvey: Boolean(scoreResult.isSurvey),
        points: scoreResult.points,
        submittedAt: Date.now(),
      });

      if (typeof ack === 'function') {
        ack({
          ok: true,
          accepted: true,
          lives: player.lives,
          eliminated: player.eliminated,
        });
      }

      roomManager.broadcast(room, false);

      // Auto-lock when all eligible players have submitted
      let activeEligiblePlayers = 0;
      for (const p of room.players.values()) {
        if (!p.eliminated) activeEligiblePlayers += 1;
      }

      if (activeEligiblePlayers > 0 && Object.keys(room.answers).length >= activeEligiblePlayers) {
        roomManager.lockQuestion(room);
      }
    });

    // 6. Hint / Clue Request
    socket.on('hint:request', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      const player = room && getAuthorizedPlayer(socket, room);

      if (!room || !player) {
        return fail(ack, 'Please reconnect before asking for a hint.');
      }
      if (room.status !== 'active') {
        return fail(ack, 'Hints are only available while a question is active.');
      }
      if (room.answers[player.id]) {
        return fail(ack, 'Your answer has already been submitted.');
      }

      const question = room.quiz.questions[room.questionIndex];

      // Handle Mystery Quest progressive clues
      if (room.mode === 'mystery' && room.engine && typeof room.engine.requestClue === 'function') {
        const clueResult = room.engine.requestClue(player, question);
        if (!clueResult.ok) {
          return fail(ack, clueResult.error);
        }
        if (typeof ack === 'function') {
          ack({
            ok: true,
            hint: clueResult.clue,
            clueNumber: clueResult.clueNumber,
            totalClues: clueResult.totalClues,
            penalty: clueResult.penalty,
          });
        }
        roomManager.broadcast(room);
        return;
      }

      // Standard hint
      if (room.hintsUsed[player.id]) {
        return fail(ack, 'You have already used your hint for this question.');
      }

      const hint = (question.hints || []).find((h) => h.trim());
      if (!hint) {
        return fail(ack, 'No hint available for this question.');
      }

      room.hintsUsed[player.id] = true;
      player.score = Math.max(0, player.score - 25);

      if (typeof ack === 'function') {
        ack({ ok: true, hint, penalty: 25 });
      }

      roomManager.broadcast(room);
    });

    // 7. Next Question (Host)
    socket.on('game:next', async (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the host can move the game forward.');
      }
      if (room.status !== 'results') {
        return fail(ack, 'Wait for current question results first.');
      }

      room.questionIndex += 1;
      await roomManager.startQuestion(room);
      if (typeof ack === 'function') ack({ ok: true });

      // Trigger realistic AI challenger answers if bots are in the room
      simulateBotAnswers(room, io, roomManager);
    });

    // 8. Pause Round (Host)
    socket.on('game:pause', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the host can pause the round.');
      }
      if (room.status !== 'active') {
        return fail(ack, 'Only an active question can be paused.');
      }

      room.remainingMs = Math.max(0, room.deadlineAt - Date.now());
      room.status = 'paused';
      if (room.timer) {
        clearTimeout(room.timer);
        room.timer = null;
      }
      roomManager.clearAutoAdvance(room);

      if (typeof ack === 'function') ack({ ok: true });
      roomManager.broadcast(room);
    });

    // 9. Resume Round (Host)
    socket.on('game:resume', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the host can resume the round.');
      }
      if (room.status !== 'paused') {
        return fail(ack, 'This room is not paused.');
      }

      room.status = 'active';
      room.deadlineAt = Date.now() + (room.remainingMs || 0);
      room.timer = setTimeout(() => roomManager.lockQuestion(room), room.remainingMs || 0);

      if (typeof ack === 'function') ack({ ok: true });
      roomManager.broadcast(room);
    });

    // 10. Kick Player (Host)
    socket.on('player:kick', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      const targetId = String(raw?.participantId || '');
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_kick_attempt', socket, { targetId }, room);
        return fail(ack, 'Only the host can remove players.');
      }

      const target = room.players.get(targetId);
      if (!target) return fail(ack, 'Player not found.');

      if (target.userId) {
        if (!room.kickedIds) room.kickedIds = new Set();
        room.kickedIds.add(target.userId);
      }
      if (target.deviceId) {
        if (!room.kickedDeviceIds) room.kickedDeviceIds = new Set();
        room.kickedDeviceIds.add(target.deviceId);
      }
      room.players.delete(targetId);
      delete room.answers[targetId];

      const targetSocket = io.sockets.sockets.get(target.socketId);
      if (targetSocket) {
        targetSocket.leave(room.code);
        targetSocket.data.roomCode = null;
        targetSocket.data.role = null;
        targetSocket.data.participantId = null;
        targetSocket.emit('player:kicked', { reason: 'Removed by host' });
      }

      if (typeof ack === 'function') ack({ ok: true });
      roomManager.broadcast(room);
      socket.to(room.code).emit('room:roster_event', {
        code: room.code,
        eventId: randomUUID(),
        type: 'left',
        participantId: targetId,
        nickname: target.nickname,
        participantCount: 1 + room.players.size,
      });
    });

    // 10b. Lock / Unlock Room (Host)
    socket.on('room:lock', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_lock_attempt', socket, {}, room);
        return fail(ack, 'Only the host can lock or unlock this room.');
      }
      room.isLocked = Boolean(raw?.locked);
      if (typeof ack === 'function') ack({ ok: true, locked: room.isLocked });
      roomManager.broadcast(room);
    });

    // 10b2. Player Leave Room
    socket.on('player:leave', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code || socket.data.roomCode);
      const player = room && getAuthorizedPlayer(socket, room);
      if (!room || !player) return fail(ack, 'Not connected to this room.');
      room.players.delete(player.id);
      delete room.answers[player.id];
      socket.to(room.code).emit('room:roster_event', {
        code: room.code,
        eventId: randomUUID(),
        type: 'left',
        participantId: player.id,
        nickname: player.nickname,
        participantCount: 1 + room.players.size,
      });
      socket.leave(room.code);
      socket.data.roomCode = null;
      socket.data.role = null;
      socket.data.participantId = null;
      if (typeof ack === 'function') ack({ ok: true });
      roomManager.broadcast(room);
    });

    // 10b2b. Host Reveal Answer Early
    socket.on('host:reveal', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) return fail(ack, 'Only the host can reveal the answer.');
      if (room.status === 'results') {
        if (typeof ack === 'function') ack({ ok: true, alreadyRevealed: true });
        return;
      }
      if (room.status === 'intro') {
        void roomManager.startQuestion(room);
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      if (room.status === 'question') {
        roomManager.beginActiveQuestion(room);
        if (typeof ack === 'function') ack({ ok: true });
        return;
      }
      if (room.status !== 'active' && room.status !== 'paused') {
        return fail(ack, 'No active question to reveal.');
      }
      roomManager.lockQuestion(room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    // Host Smartboard ON/OFF Toggle (Allowed at any point without interrupting match)
    socket.on('host:smartboard', (raw, ack) => {
      const parsed = displayControlSchema.safeParse(raw);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'Invalid display request.');
      const room = roomManager.getRoom(parsed.data.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_smartboard_toggle', socket, {}, room);
        return fail(ack, 'Only the host can control the smartboard.');
      }
      if (typeof parsed.data.smartBoardMode === 'boolean') {
        room.smartBoardMode = parsed.data.smartBoardMode;
      }
      if (parsed.data.displayMode && (room.status === 'lobby' || room.status === 'results' || room.status === 'paused')) {
        room.displayMode = parsed.data.displayMode;
      }
      if (typeof ack === 'function') ack({ ok: true, smartBoardMode: Boolean(room.smartBoardMode), displayMode: room.displayMode });
      roomManager.broadcast(room);
    });

    // Host Progression Mode Toggle (Automatic <-> Manual, switchable mid-quiz)
    socket.on('host:progression', (raw, ack) => {
      const parsed = progressionControlSchema.safeParse(raw);
      if (!parsed.success) return fail(ack, parsed.error.issues[0]?.message || 'Invalid progression settings.');
      const room = roomManager.getRoom(parsed.data.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_progression_change', socket, {}, room);
        return fail(ack, 'Only the host can change progression mode.');
      }
      room.progressionMode = parsed.data.progressionMode;
      if (parsed.data.autoAdvanceDelayMs) {
        room.autoAdvanceDelayMs = parsed.data.autoAdvanceDelayMs;
      }
      if (room.progressionMode === 'manual') {
        roomManager.clearAutoAdvance(room);
      } else if (room.status === 'results') {
        roomManager.scheduleAutoAdvance(room);
      }
      if (typeof ack === 'function') ack({ ok: true, progressionMode: room.progressionMode, autoAdvanceAt: room.autoAdvanceAt, resultsStage: room.resultsStage, resultsStageEndsAt: room.resultsStageEndsAt });
      roomManager.broadcast(room);
    });

    // Host Results Stage Sync (Answer Poll Graph <-> Top 5 Scoreboard)
    socket.on('host:results_stage', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the host can change the results view.');
      }
      if (room.status !== 'results') {
        return fail(ack, 'Results are not currently displayed.');
      }
      const stage = raw?.stage === 'scoreboard' ? 'scoreboard' : 'graph';
      roomManager.setResultsStage(room, stage);
      if (typeof ack === 'function') {
        ack({ ok: true, resultsStage: room.resultsStage, resultsStageEndsAt: room.resultsStageEndsAt, autoAdvanceAt: room.autoAdvanceAt });
      }
    });

    // Host Sequential Top-3 Winner Reveal Controls
    socket.on('host:podium_next', (raw, ack) => {
      const parsed = podiumControlSchema.safeParse(raw);
      if (!parsed.success) return fail(ack, 'Invalid room PIN.');
      const room = roomManager.getRoom(parsed.data.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_podium_control', socket, {}, room);
        return fail(ack, 'Only the host can advance winner reveals.');
      }
      if (room.status !== 'completed') return fail(ack, 'Match has not completed yet.');
      const stage = roomManager.advancePodium(room);
      if (typeof ack === 'function') ack({ ok: true, podiumStage: stage });
    });

    socket.on('host:podium_auto', (raw, ack) => {
      const parsed = podiumControlSchema.safeParse(raw);
      if (!parsed.success) return fail(ack, 'Invalid room PIN.');
      const room = roomManager.getRoom(parsed.data.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_podium_control', socket, {}, room);
        return fail(ack, 'Only the host can toggle automatic winner reveal.');
      }
      if (room.status !== 'completed') return fail(ack, 'Match has not completed yet.');
      const active = roomManager.setPodiumAuto(room, parsed.data.auto !== false);
      if (typeof ack === 'function') ack({ ok: true, podiumAuto: active });
    });

    // Player Browser Visibility / Focus Event -> Real-Time Host Alert
    socket.on('player:activity', (raw, ack) => {
      const parsed = playerActivitySchema.safeParse(raw);
      if (!parsed.success) return fail(ack, 'Invalid activity event.');
      const room = roomManager.getRoom(parsed.data.code);
      const player = room && getAuthorizedPlayer(socket, room);
      if (!room || !player) return fail(ack, 'Unauthorized activity report.');
      const res = recordCheatAlertInternal(roomManager, room, player, parsed.data.activityType, socket);
      if (typeof ack === 'function') ack(res);
    });

    // Host Anti-Cheat Action (Dismiss / Warn / Remove)
    socket.on('host:cheat_action', (raw, ack) => {
      const parsed = cheatActionSchema.safeParse(raw);
      if (!parsed.success) return fail(ack, 'Invalid alert action.');
      const room = roomManager.getRoom(parsed.data.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_cheat_action', socket, {}, room);
        return fail(ack, 'Only the host can moderate anti-cheat alerts.');
      }
      const { alertId, playerId, action } = parsed.data;
      if (Array.isArray(room.cheatAlerts)) {
        for (const a of room.cheatAlerts) {
          if ((alertId && a.id === alertId) || (!alertId && a.playerId === playerId)) {
            if (action === 'dismiss') a.dismissed = true;
            if (action === 'warn') a.warned = true;
          }
        }
      }
      const target = room.players.get(playerId);
      if (action === 'warn' && target) {
        target.warned = true;
        const ts = io.sockets.sockets.get(target.socketId);
        if (ts) ts.emit('player:warning', { code: room.code, message: 'Host warning: please stay on the quiz tab during active questions.' });
      } else if (action === 'kick' && target) {
        if (target.userId) {
          if (!room.kickedIds) room.kickedIds = new Set();
          room.kickedIds.add(target.userId);
        }
        if (target.deviceId) {
          if (!room.kickedDeviceIds) room.kickedDeviceIds = new Set();
          room.kickedDeviceIds.add(target.deviceId);
        }
        room.players.delete(playerId);
        delete room.answers[playerId];
        const ts = io.sockets.sockets.get(target.socketId);
        if (ts) {
          ts.leave(room.code);
          ts.data.roomCode = null;
          ts.data.role = null;
          ts.data.participantId = null;
          ts.emit('player:kicked', { reason: 'Removed by host due to activity alert.' });
        }
      }
      if (typeof ack === 'function') ack({ ok: true, action });
      roomManager.broadcast(room);
    });

    // 10b2c. Host End Quiz Early
    socket.on('host:end', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) return fail(ack, 'Only the host can end this quiz.');
      if (room.status === 'finished' || room.status === 'closed') return fail(ack, 'Quiz has already ended.');
      roomManager.finishMatch(room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    // 10b3. Close Room (Host)
    socket.on('room:close', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_close_attempt', socket, {}, room);
        return fail(ack, 'Only the host can close this room.');
      }
      room.status = 'closed';
      if (room.timer) { clearTimeout(room.timer); room.timer = null; }
      if (room.broadcastTimer) { clearTimeout(room.broadcastTimer); room.broadcastTimer = null; }
      if (Array.isArray(room.botTimers)) {
        for (const t of room.botTimers) clearTimeout(t);
        room.botTimers = [];
      }
      const code = room.code;
      io.to(code).emit('room:closed', { code, reason: 'Room closed by the host.' });
      io.in(code).socketsLeave(code);
      room.players.clear();
      room.answers = {};
      if (room.spectators && typeof room.spectators.clear === 'function') room.spectators.clear();
      roomManager.rooms.delete(code);
      roomManager.clearCheckpoint(code);
      socket.data.roomCode = null;
      socket.data.role = null;
      if (typeof ack === 'function') ack({ ok: true });
    });

    // 10c. Host Anti-Cheat & Lobby Settings (Lobby only; locked in Tournament Mode)
    socket.on('room:settings', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_settings_attempt', socket, {}, room);
        return fail(ack, 'Only the host can update room settings.');
      }
      if (room.status !== 'lobby') {
        return fail(ack, 'Room settings cannot change after the match has started.');
      }
      if (room.settingsLocked) {
        return fail(ack, 'Settings are locked in Tournament Mode.');
      }
      const next = normalizeAntiCheatConfig({
        antiCheatMode: raw?.antiCheatMode ?? room.antiCheatMode,
        randomizeOptions: raw?.randomizeOptions ?? room.randomizeOptions,
        randomizeQuestions: raw?.randomizeQuestions ?? room.randomizeQuestions,
      });
      room.antiCheatMode = next.antiCheatMode;
      room.settingsLocked = next.settingsLocked;
      room.randomizeOptions = next.randomizeOptions;
      room.randomizeQuestions = next.randomizeQuestions;
      if (typeof raw?.smartBoardMode === 'boolean') {
        room.smartBoardMode = raw.smartBoardMode;
      }
      if (typeof ack === 'function') ack({ ok: true, antiCheat: roomManager.getSnapshot(room).antiCheat, smartBoardMode: Boolean(room.smartBoardMode) });
      roomManager.broadcast(room);
    });

    // 11. Request State
    socket.on('room:request_state', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || socket.data.roomCode !== room.code) {
        return fail(ack, 'You are not connected to this room.');
      }
      const player = socket.data.role === 'player' ? room.players.get(socket.data.participantId) : null;
      if (typeof ack === 'function') {
        ack({ ok: true, state: roomManager.getSnapshot(room) });
      }
      roomManager.emitPersonalizedQuestions(room, socket, player);
    });

    // 11a. Paginated Player List for Large Rooms (>40 players)
    socket.on('room:players_page', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || socket.data.roomCode !== room.code) {
        return fail(ack, 'You are not connected to this room.');
      }
      const page = Math.max(1, Number(raw?.page || 1));
      const pageSize = Math.min(50, Math.max(10, Number(raw?.pageSize || 30)));
      const all = [...room.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
      const totalPlayers = all.length;
      const totalPages = Math.max(1, Math.ceil(totalPlayers / pageSize));
      const safePage = Math.min(page, totalPages);
      const start = (safePage - 1) * pageSize;
      const slice = all.slice(start, start + pageSize).map((player, idx) => ({
        rank: start + idx + 1,
        id: player.id,
        nickname: player.nickname,
        avatar: player.avatar,
        score: player.score,
        ready: Boolean(player.ready),
        disconnected: Boolean(player.disconnected),
        teamId: player.teamId || null,
      }));
      if (typeof ack === 'function') {
        ack({ ok: true, page: safePage, totalPages, totalPlayers, players: slice });
      }
    });

    // 11b. Lightweight RTT Connection Quality Probe
    socket.on('ping:probe', (_, ack) => {
      if (typeof ack === 'function') ack({ ok: true, serverNow: Date.now() });
    });

    // 12. Add AI Bot Challenger (Host feature to make rooms immediately playable & realistic)
    socket.on('host:add_bot', (raw, ack) => {
      return fail(ack, 'AI challengers are disabled; only real-time human players can join.');
    });

    socket.on('host:add_bot_legacy_disabled', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        return fail(ack, 'Only the room host can invite AI challengers.');
      }
      if (room.status !== 'lobby') {
        return fail(ack, 'Bots can only be added while in the lobby.');
      }
      if (room.players.size >= room.maxPlayers) {
        return fail(ack, 'The room is full.');
      }

      const botNames = ['Aria', 'Kaelen', 'Vikram', 'Meera', 'Rohan', 'Zara', 'Dev', 'Ananya'];
      const botAvatars = ['⚡', '🤖', '🦊', '🚀', '🐙', '🐸', '⭐', '🔥'];
      const available = botNames.filter((n) => ![...room.players.values()].some((p) => p.nickname === n));
      const chosenName = available.length > 0 ? available[Math.floor(Math.random() * available.length)] : `Challenger ${room.players.size + 1}`;
      const chosenAvatar = botAvatars[room.players.size % botAvatars.length];

      const botPlayer = {
        id: randomUUID(),
        token: randomUUID(),
        socketId: `bot-${randomUUID()}`,
        nickname: chosenName,
        avatar: chosenAvatar,
        score: 0,
        answerHistory: [],
        joinedAt: Date.now(),
        disconnected: false,
        isBot: true,
      };

      if (room.engine && typeof room.engine.initPlayer === 'function') {
        room.engine.initPlayer(botPlayer);
      }

      room.players.set(botPlayer.id, botPlayer);
      if (typeof ack === 'function') ack({ ok: true, player: botPlayer });
      roomManager.broadcast(room);
      io.to(room.code).emit('room:roster_event', {
        code: room.code,
        eventId: randomUUID(),
        type: 'joined',
        participantId: botPlayer.id,
        nickname: botPlayer.nickname,
        isBot: true,
        participantCount: 1 + room.players.size,
      });
    });

    // 12b. Live Emote Reaction
    socket.on('room:emote', (raw) => {
      if (!socketActionLimiter.check(socket.id, 1)) return;
      const room = roomManager.getRoom(raw?.code || socket.data.roomCode);
      if (!room) return;

      const allowedEmotes = ['🔥', '⚡', '👏', '🤯', '😂', '🎯', '🏆', '💀'];
      const emoji = String(raw?.emoji || '');
      if (!allowedEmotes.includes(emoji)) return;

      let senderName = 'Host';
      let senderAvatar = '👑';
      if (socket.data.role === 'player') {
        const player = getAuthorizedPlayer(socket, room);
        if (!player) return;
        senderName = player.nickname;
        senderAvatar = player.avatar || '🦊';
      } else if (!isAuthorizedHost(socket, room)) {
        return;
      }

      io.to(room.code).emit('room:emote', {
        id: randomUUID(),
        senderName,
        senderAvatar,
        emoji,
        timestamp: Date.now(),
      });
    });

    // 12c. Live Lobby & Arena Quick Chat
    socket.on('player:mute', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      const targetId = String(raw?.participantId || '');
      if (!room || !isAuthorizedHost(socket, room)) return fail(ack, 'Only the host can mute players.');
      if (!room.players.has(targetId)) return fail(ack, 'Player not found.');
      room.mutedPlayers.add(targetId);
      if (typeof ack === 'function') ack({ ok: true });
      roomManager.broadcast(room);
    });

    socket.on('room:chat', (raw, ack) => {
      if (!socketActionLimiter.check(socket.id, 2)) {
        logSuspicious('rate_limit_exceeded', socket, { action: 'room:chat' });
        return fail(ack, 'Slow down on chat messages.');
      }
      const room = roomManager.getRoom(raw?.code || socket.data.roomCode);
      if (!room) return fail(ack, 'Room not found.');

      const text = String(raw?.text || '').trim().slice(0, 140);
      if (!text) return fail(ack, 'Message cannot be empty.');

      let senderName = 'Host';
      let senderAvatar = '👑';
      let isHostSender = false;
      if (socket.data.role === 'player') {
        const player = getAuthorizedPlayer(socket, room);
        if (!player) return fail(ack, 'Not authorized in this room.');
        if (room.mutedPlayers.has(player.id)) return fail(ack, 'You have been muted by the host.');
        senderName = player.nickname;
        senderAvatar = player.avatar || '🦊';
      } else if (isAuthorizedHost(socket, room)) {
        isHostSender = true;
      } else {
        return fail(ack, 'Not authorized.');
      }

      const payload = {
        id: randomUUID(),
        senderName,
        senderAvatar,
        isHost: isHostSender,
        text: filterChatText(text),
        timestamp: Date.now(),
      };
      io.to(room.code).emit('room:chat', payload);
      if (typeof ack === 'function') ack({ ok: true });
    });

    // 12b. Server-Authoritative Power-Ups (1 use per player per match)
    socket.on('powerup:use', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      const player = room && getAuthorizedPlayer(socket, room);
      if (!room || !player) return fail(ack, 'Reconnect to use a power-up.');
      if (room.status !== 'active') return fail(ack, 'Power-ups are only active during a live question.');
      if (player.eliminated) return fail(ack, 'Spectators cannot use power-ups.');
      if (room.answers[player.id]) return fail(ack, 'You already answered this question.');
      if (player.powerupUsed) return fail(ack, 'You have already used your match power-up.');

      const type = raw?.type === 'double_points' ? 'double_points' : 'fifty_fifty';
      const question = room.quiz.questions[room.questionIndex];
      if (!question) return fail(ack, 'Question unavailable.');

      if (type === 'fifty_fifty') {
        const wrongIndices = question.options
          .map((_, idx) => idx)
          .filter((idx) => !getCorrectIndices(question).includes(idx));
        if (wrongIndices.length < 2) {
          return fail(ack, 'Not enough options for 50/50 on this question.');
        }
        player.powerupUsed = true;
        const order = getPlayerOptionOrder(room.code, question.id, player.id, question.options.length, Boolean(room.randomizeOptions));
        const eliminatedIndices = wrongIndices.slice(0, 2).map((canonicalIdx) => order.indexOf(canonicalIdx));
        if (typeof ack === 'function') {
          ack({ ok: true, type: 'fifty_fifty', eliminatedIndices });
        }
        return;
      }

      player.powerupUsed = true;
      player.doubleNext = true;
      if (typeof ack === 'function') {
        ack({ ok: true, type: 'double_points', active: true });
      }
    });

    // 12c. Host Rematch (Reset completed match back to lobby with same room PIN)
    socket.on('game:rematch', (raw, ack) => {
      const room = roomManager.getRoom(raw?.code);
      if (!room || !isAuthorizedHost(socket, room)) {
        logSuspicious('unauthorized_rematch_attempt', socket);
        return fail(ack, 'Only the host can start a rematch.');
      }
      if (room.status !== 'completed') {
        return fail(ack, 'Rematch is available once the match finishes.');
      }
      roomManager.resetRoomForRematch(room);
      if (typeof ack === 'function') ack({ ok: true });
    });

    // 13. Disconnect
    socket.on('disconnect', () => {
      const room = roomManager.getRoom(socket.data.roomCode);
      if (!room) return;

      if (socket.data.role === 'host' && room.hostSocketId === socket.id) {
        room.hostDisconnected = true;
        roomManager.broadcast(room);
        return;
      }

      if (socket.data.role === 'spectator' && room.spectators?.has(socket.id)) {
        room.spectators.delete(socket.id);
        roomManager.broadcast(room);
        return;
      }

      if (socket.data.role === 'player') {
        const player = room.players.get(socket.data.participantId);
        if (player && player.socketId === socket.id) {
          player.disconnected = true;
          player.disconnectedAt = Date.now();
          roomManager.broadcast(room);
        }
      }
    });
  });

  return roomManager;
}

function filterChatText(value) {
  const blocked = /\b(fuck|shit|bitch|idiot)\b/gi;
  return value.replace(blocked, (word) => '*'.repeat(word.length));
}

/**
 * Simulates realistic challenger answers when AI bots are present.
 * Bots respond with varied timing (2-6 seconds) and realistic accuracy (70-85%).
 */
function simulateBotAnswers(room, io, roomManager) {
  if (!room || room.status !== 'active') return;
  const question = room.quiz?.questions?.[room.questionIndex];
  if (!question) return;

  const bots = [...room.players.values()].filter((p) => p.isBot && !p.eliminated && !room.answers[p.id]);
  if (bots.length === 0) return;

  const questionIdx = room.questionIndex;
  if (!Array.isArray(room.botTimers)) room.botTimers = [];
  bots.forEach((bot) => {
    // Random thinking delay between 1.5s and 5.5s
    const delayMs = Math.floor(1500 + Math.random() * 4000);

    const botTimer = setTimeout(() => {
      // Check room still exists, is active, and on same question
      if (!roomManager.getRoom(room.code) || room.status !== 'active' || room.questionIndex !== questionIdx || room.answers[bot.id]) return;

      // Realistic accuracy: 80% chance of picking a correct answer, 20% random choice
      const isSmart = Math.random() < 0.8;
      const answerIndex = isSmart
        ? getCorrectIndices(question)[0]
        : Math.floor(Math.random() * question.options.length);

      const totalDuration = question.timeLimit * 1000;
      const remainingMs = Math.max(0, (room.deadlineAt || 0) - Date.now());
      const elapsedRatio = Math.max(0, remainingMs / totalDuration);

      let scoreResult = { isCorrect: isCorrectAnswer(question, answerIndex), points: 0 };
      if (room.engine && typeof room.engine.scoreAnswer === 'function') {
        scoreResult = room.engine.scoreAnswer(bot, answerIndex, question, elapsedRatio);
      } else {
        const isCorrect = isCorrectAnswer(question, answerIndex);
        const pts = isCorrect ? Math.round(100 + 50 * elapsedRatio) : 0;
        bot.score += pts;
        scoreResult = { isCorrect, points: pts };
      }

      room.answers[bot.id] = {
        answerIndex,
        isCorrect: scoreResult.isCorrect,
        points: scoreResult.points,
        submittedAt: Date.now(),
        ...scoreResult,
      };
      bot.answerHistory.push({
        questionId: question.id,
        answerIndex,
        isCorrect: scoreResult.isCorrect,
        points: scoreResult.points,
        submittedAt: Date.now(),
      });

      roomManager.broadcast(room);

      // Check if all players answered
      let activeEligible = 0;
      for (const p of room.players.values()) {
        if (!p.eliminated) activeEligible += 1;
      }
      if (activeEligible > 0 && Object.keys(room.answers).length >= activeEligible) {
        roomManager.lockQuestion(room);
      }
    }, delayMs);
    room.botTimers.push(botTimer);
  });
}
