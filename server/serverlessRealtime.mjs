import { randomUUID } from 'node:crypto';
import { setupSocketEngine } from './engine.mjs';
import { SpeedRushEngine } from './modes/speedRush.mjs';
import { MysteryQuestEngine } from './modes/mysteryQuest.mjs';
import { SurvivalArenaEngine } from './modes/survivalArena.mjs';
import { TeamClashEngine } from './modes/teamClash.mjs';
import { getPool, isPostgresConfigured, pgTransaction } from './postgres.mjs';
import {
  captureStoreBaseline,
  ensureServerlessSchema,
  flushDirtyStoreToCloud,
  hydrateLocalStoreFromCloud,
} from './vercelStore.mjs';
import { localStore } from './db.mjs';
import { COOKIE_NAME, parseCookieHeader } from './auth.mjs';
import {
  isSupabaseAuthConfigured,
  extractSupabaseTokensFromReq,
  verifySupabaseAccessToken,
  refreshSupabaseSession,
  resolveAppUserIdBySupabaseId,
  findAppUserInPostgres,
  buildSupabaseSessionCookies,
} from './supabaseAuth.mjs';
import { logger } from './logger.mjs';

const MAX_ROOM_EVENTS = 60;

// Fallback in-memory room map if DATABASE_URL is not configured in local dev tests
const fallbackMemoryRooms = new Map();

class VirtualSocket {
  constructor(id, io, handshake = {}, eventCollector = null) {
    this.id = id;
    this.io = io;
    this.handshake = handshake;
    this.data = {};
    this.handlers = new Map();
    this.rooms = new Set([id]);
    this.eventCollector = eventCollector;
  }

  on(event, fn) {
    this.handlers.set(event, fn);
    return this;
  }

  join(roomCode) {
    this.rooms.add(roomCode);
  }

  leave(roomCode) {
    this.rooms.delete(roomCode);
  }

  emit(event, payload) {
    if (this.eventCollector) {
      this.eventCollector.push({
        targetClientId: this.id,
        targetParticipantId: this.data?.participantId || null,
        event,
        payload,
      });
    }
  }

  to(roomCode) {
    return {
      emit: (event, payload) => {
        if (this.eventCollector) {
          this.eventCollector.push({
            roomCode,
            excludeClientId: this.id,
            event,
            payload,
          });
        }
      },
    };
  }

  async dispatch(event, payload) {
    const fn = this.handlers.get(event);
    if (!fn) {
      return { ackCalled: true, ackValue: { ok: false, error: `Unsupported event: ${event}` } };
    }
    let ackCalled = false;
    let ackValue = undefined;
    const ack = (res) => {
      ackCalled = true;
      ackValue = res;
    };
    await fn(payload, ack);
    return { ackCalled, ackValue };
  }
}

class VirtualIo {
  constructor() {
    this.sockets = { sockets: new Map() };
    this.connectionHandler = null;
    this.eventCollector = null;
  }

  on(event, fn) {
    if (event === 'connection') this.connectionHandler = fn;
  }

  to(roomCode) {
    return {
      emit: (event, payload) => {
        if (this.eventCollector) {
          this.eventCollector.push({
            roomCode,
            event,
            payload,
          });
        }
      },
    };
  }

  in(roomCode) {
    return {
      socketsLeave: (targetRoom) => {
        for (const s of this.sockets.sockets.values()) {
          s.leave(targetRoom || roomCode);
        }
      },
    };
  }

  connectVirtualSocket(id, handshake, eventCollector) {
    const sock = new VirtualSocket(id, this, handshake, eventCollector);
    this.sockets.sockets.set(id, sock);
    if (this.connectionHandler) {
      this.connectionHandler(sock);
    }
    return sock;
  }
}

let singletonHarness = null;
function getEngineHarness() {
  if (!singletonHarness) {
    const io = new VirtualIo();
    const roomManager = setupSocketEngine(io);
    if (roomManager.cleanupInterval) {
      clearInterval(roomManager.cleanupInterval);
      roomManager.cleanupInterval = null;
    }
    singletonHarness = { io, roomManager };
  }
  return singletonHarness;
}

function clearRoomTimers(room) {
  if (!room) return;
  if (room.timer) {
    clearTimeout(room.timer);
    room.timer = null;
  }
  if (room.broadcastTimer) {
    clearTimeout(room.broadcastTimer);
    room.broadcastTimer = null;
  }
  if (Array.isArray(room.botTimers)) {
    for (const t of room.botTimers) clearTimeout(t);
    room.botTimers = [];
  }
}

function createModeEngine(room) {
  switch (room.mode) {
    case 'mystery': {
      const eng = new MysteryQuestEngine(room);
      if (room._serializedClues && typeof room._serializedClues === 'object') {
        for (const [pid, clues] of Object.entries(room._serializedClues)) {
          if (Array.isArray(clues)) eng.playerClues.set(pid, [...clues]);
        }
      }
      return eng;
    }
    case 'survival':
      return new SurvivalArenaEngine(room);
    case 'team': {
      const eng = new TeamClashEngine(room);
      if (Array.isArray(room._serializedTeams) && room._serializedTeams.length > 0) {
        eng.teams = room._serializedTeams.map((t) => ({ ...t }));
      }
      return eng;
    }
    case 'speed':
    default:
      return new SpeedRushEngine(room);
  }
}

export function serializeRoom(room) {
  return {
    code: room.code,
    quiz: room.quiz,
    mode: room.mode,
    maxPlayers: room.maxPlayers,
    hostName: room.hostName,
    hostAvatar: room.hostAvatar || 'dr-evelyn',
    hostToken: room.hostToken,
    hostUserId: room.hostUserId || null,
    hostSocketId: room.hostSocketId || null,
    hostDisconnected: Boolean(room.hostDisconnected),
    modeSettings: room.modeSettings || {},
    antiCheatMode: room.antiCheatMode || 'standard',
    settingsLocked: Boolean(room.settingsLocked),
    randomizeOptions: Boolean(room.randomizeOptions),
    randomizeQuestions: Boolean(room.randomizeQuestions),
    isLocked: Boolean(room.isLocked),
    smartBoardMode: Boolean(room.smartBoardMode),
    kickedIds: [...(room.kickedIds || [])],
    securityFlagCount: room.securityFlagCount || 0,
    seenNonces: [...(room.seenNonces || [])],
    matchSeal: room.matchSeal || null,
    players: [...room.players.values()],
    spectators: [...(room.spectators || [])],
    mutedPlayers: [...(room.mutedPlayers || [])],
    status: room.status,
    questionIndex: room.questionIndex || 0,
    currentQuestionStartedAt: room.currentQuestionStartedAt || null,
    deadlineAt: room.deadlineAt || null,
    remainingMs: room.remainingMs ?? null,
    lockedAt: room.lockedAt || null,
    answers: room.answers || {},
    hintsUsed: room.hintsUsed || {},
    createdAt: room.createdAt || Date.now(),
    lastActivityAt: room.lastActivityAt || Date.now(),
    matchRound: room.matchRound || 1,
    persisted: Boolean(room.persisted),
    scheduledBots: Array.isArray(room.scheduledBots) ? room.scheduledBots : [],
    serializedClues:
      room.mode === 'mystery' && room.engine?.playerClues
        ? Object.fromEntries(room.engine.playerClues)
        : null,
    serializedTeams:
      room.mode === 'team' && Array.isArray(room.engine?.teams)
        ? room.engine.teams
        : null,
  };
}

export function deserializeRoom(data) {
  const room = {
    code: data.code,
    quiz: data.quiz,
    mode: data.mode || 'speed',
    maxPlayers: data.maxPlayers || 30,
    hostName: data.hostName || 'Host',
    hostAvatar: data.hostAvatar || 'dr-evelyn',
    hostToken: data.hostToken,
    hostUserId: data.hostUserId || null,
    hostSocketId: data.hostSocketId || null,
    hostDisconnected: Boolean(data.hostDisconnected),
    modeSettings: data.modeSettings || {},
    antiCheatMode: data.antiCheatMode || 'standard',
    settingsLocked: Boolean(data.settingsLocked),
    randomizeOptions: Boolean(data.randomizeOptions),
    randomizeQuestions: Boolean(data.randomizeQuestions),
    isLocked: Boolean(data.isLocked),
    smartBoardMode: Boolean(data.smartBoardMode),
    kickedIds: new Set(data.kickedIds || []),
    securityFlagCount: data.securityFlagCount || 0,
    seenNonces: new Set(data.seenNonces || []),
    matchSeal: data.matchSeal || null,
    players: new Map((data.players || []).map((p) => [p.id, { ...p }])),
    spectators: new Set(data.spectators || []),
    mutedPlayers: new Set(data.mutedPlayers || []),
    status: data.status || 'lobby',
    questionIndex: data.questionIndex || 0,
    currentQuestionStartedAt: data.currentQuestionStartedAt || null,
    deadlineAt: data.deadlineAt || null,
    remainingMs: data.remainingMs ?? null,
    lockedAt: data.lockedAt || null,
    answers: data.answers || {},
    hintsUsed: data.hintsUsed || {},
    createdAt: data.createdAt || Date.now(),
    lastActivityAt: data.lastActivityAt || Date.now(),
    matchRound: data.matchRound || 1,
    persisted: Boolean(data.persisted),
    scheduledBots: Array.isArray(data.scheduledBots) ? data.scheduledBots : [],
    _serializedClues: data.serializedClues || null,
    _serializedTeams: data.serializedTeams || null,
    timer: null,
    broadcastTimer: null,
    engine: null,
  };
  room.engine = createModeEngine(room);
  delete room._serializedClues;
  delete room._serializedTeams;
  return room;
}

function scheduleServerlessBotsIfNeeded(room) {
  if (!room || room.status !== 'active') {
    if (room) room.scheduledBots = [];
    return;
  }
  const question = room.quiz?.questions?.[room.questionIndex];
  if (!question) return;
  const bots = [...room.players.values()].filter((p) => p.isBot && !p.eliminated && !room.answers[p.id]);
  if (bots.length === 0) return;

  const existingByBot = new Map(
    (room.scheduledBots || [])
      .filter((b) => b.questionIndex === room.questionIndex)
      .map((b) => [b.botId, b])
  );

  const nextScheduled = [];
  const now = Date.now();
  for (const bot of bots) {
    if (existingByBot.has(bot.id)) {
      nextScheduled.push(existingByBot.get(bot.id));
    } else {
      const delayMs = Math.floor(1500 + Math.random() * 3500);
      const isSmart = Math.random() < 0.8;
      const answerIndex = isSmart
        ? question.correctIndex
        : Math.floor(Math.random() * question.options.length);
      nextScheduled.push({
        botId: bot.id,
        questionIndex: room.questionIndex,
        fireAt: now + delayMs,
        answerIndex,
      });
    }
  }
  room.scheduledBots = nextScheduled;
}

function advanceRoomClock(room, roomManager) {
  if (!room || room.status !== 'active') return false;
  let mutated = false;
  const now = Date.now();
  const question = room.quiz?.questions?.[room.questionIndex];

  if (question && Array.isArray(room.scheduledBots) && room.scheduledBots.length > 0) {
    const cutoff = room.deadlineAt ? Math.min(now, room.deadlineAt) : now;
    for (const sched of room.scheduledBots) {
      if (sched.questionIndex !== room.questionIndex) continue;
      if (sched.fireAt > cutoff) continue;
      const bot = room.players.get(sched.botId);
      if (!bot || bot.eliminated || room.answers[bot.id]) continue;

      const totalDuration = Math.max(1000, question.timeLimit * 1000);
      const remainingMs = Math.max(0, (room.deadlineAt || sched.fireAt) - sched.fireAt);
      const elapsedRatio = Math.max(0, Math.min(1, remainingMs / totalDuration));

      let scoreResult = { isCorrect: sched.answerIndex === question.correctIndex, points: 0 };
      if (room.engine && typeof room.engine.scoreAnswer === 'function') {
        scoreResult = room.engine.scoreAnswer(bot, sched.answerIndex, question, elapsedRatio);
      } else {
        const isCorrect = sched.answerIndex === question.correctIndex;
        const pts = isCorrect ? Math.round(100 + 50 * elapsedRatio) : 0;
        bot.score += pts;
        scoreResult = { isCorrect, points: pts };
      }

      room.answers[bot.id] = {
        answerIndex: sched.answerIndex,
        isCorrect: scoreResult.isCorrect,
        points: scoreResult.points,
        submittedAt: sched.fireAt,
        ...scoreResult,
      };
      if (!Array.isArray(bot.answerHistory)) bot.answerHistory = [];
      bot.answerHistory.push({
        questionId: question.id,
        answerIndex: sched.answerIndex,
        isCorrect: scoreResult.isCorrect,
        points: scoreResult.points,
        submittedAt: sched.fireAt,
      });
      mutated = true;
    }

    let activeEligible = 0;
    for (const p of room.players.values()) {
      if (!p.eliminated) activeEligible += 1;
    }
    if (activeEligible > 0 && Object.keys(room.answers).length >= activeEligible && room.status === 'active') {
      roomManager.lockQuestion(room);
      clearRoomTimers(room);
      return true;
    }
  }

  if (room.status === 'active' && room.deadlineAt && now >= room.deadlineAt) {
    roomManager.lockQuestion(room);
    clearRoomTimers(room);
    mutated = true;
  }

  return mutated;
}

function hydrateParticipantStubs(io, room, callerClientId, eventCollector) {
  for (const player of room.players.values()) {
    if (player.socketId && player.socketId !== callerClientId && !io.sockets.sockets.has(player.socketId)) {
      const stub = new VirtualSocket(player.socketId, io, {}, eventCollector);
      stub.data = { roomCode: room.code, role: 'player', participantId: player.id };
      io.sockets.sockets.set(player.socketId, stub);
    }
  }
}

function bindAuthorizedCaller(socket, room, auth) {
  if (!room || !auth) return null;
  if (auth.role === 'host' && auth.hostToken && auth.hostToken === room.hostToken) {
    room.hostSocketId = socket.id;
    room.hostDisconnected = false;
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.data.role = 'host';
    socket.data.hostToken = room.hostToken;
    socket.data.hostUserId = room.hostUserId || null;
    return { role: 'host', player: null };
  }
  if (auth.role === 'player' && auth.participantId && auth.playerToken) {
    const player = room.players.get(auth.participantId);
    if (player && player.token === auth.playerToken) {
      player.socketId = socket.id;
      player.disconnected = false;
      player.disconnectedAt = null;
      socket.join(room.code);
      socket.data.roomCode = room.code;
      socket.data.role = 'player';
      socket.data.participantId = player.id;
      return { role: 'player', player };
    }
  }
  if (auth.role === 'spectator') {
    room.spectators.add(socket.id);
    socket.join(room.code);
    socket.data.roomCode = room.code;
    socket.data.role = 'spectator';
    return { role: 'spectator', player: null };
  }
  return null;
}

function appendTransientEvents(existingEvents, latestSeq, capturedEvents) {
  let seq = Number(latestSeq || 0);
  const nextEvents = Array.isArray(existingEvents) ? [...existingEvents] : [];
  const transientNames = new Set(['room:roster_event', 'room:emote', 'room:chat', 'room:closed', 'player:kicked']);

  for (const item of capturedEvents) {
    if (!transientNames.has(item.event)) continue;
    seq += 1;
    nextEvents.push({
      seq,
      event: item.event,
      payload: item.payload,
      excludeClientId: item.excludeClientId || null,
      targetClientId: item.targetClientId || null,
      targetParticipantId: item.targetParticipantId || null,
      at: Date.now(),
    });
  }

  while (nextEvents.length > MAX_ROOM_EVENTS) {
    nextEvents.shift();
  }

  return { events: nextEvents, latestSeq: seq };
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    if (req.body && typeof req.body === 'object') {
      resolve(req.body);
      return;
    }
    if (typeof req.body === 'string') {
      try {
        resolve(JSON.parse(req.body));
      } catch {
        reject(new Error('Malformed JSON body'));
      }
      return;
    }
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Malformed JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function executeRoomTransaction(rawRoomCode, isCreate, workerFn) {
  if (!isPostgresConfigured()) {
    const key = rawRoomCode ? String(rawRoomCode).trim().toUpperCase() : null;
    const record = key ? fallbackMemoryRooms.get(key) || null : null;
    const out = await workerFn(record);
    if (out.saveRoomCode) {
      fallbackMemoryRooms.set(out.saveRoomCode, {
        code: out.saveRoomCode,
        state: out.serializedState,
        events: out.events,
        latest_seq: out.latestSeq,
        status: out.status,
      });
    }
    return out.response;
  }

  await ensureServerlessSchema();
  return pgTransaction(async (client) => {
    let record = null;
    const normalizedCode = rawRoomCode ? String(rawRoomCode).trim().toUpperCase() : null;
    if (normalizedCode && !isCreate) {
      const res = await client.query(
        `SELECT code, state, events, latest_seq, status
         FROM serverless_live_rooms
         WHERE code = $1
         FOR UPDATE`,
        [normalizedCode]
      );
      record = res.rows[0] || null;
    }

    const out = await workerFn(record, client);

    if (out.saveRoomCode) {
      await client.query(
        `INSERT INTO serverless_live_rooms (code, state, events, latest_seq, status, updated_at)
         VALUES ($1, $2::jsonb, $3::jsonb, $4, $5, NOW())
         ON CONFLICT (code) DO UPDATE SET
           state = EXCLUDED.state,
           events = EXCLUDED.events,
           latest_seq = EXCLUDED.latest_seq,
           status = EXCLUDED.status,
           updated_at = NOW()`,
        [
          out.saveRoomCode,
          JSON.stringify(out.serializedState),
          JSON.stringify(out.events || []),
          Number(out.latestSeq || 0),
          out.status || 'lobby',
        ]
      );
    }

    // Opportunistic cleanup of rooms inactive > 2 hours (1% probability per write)
    if (Math.random() < 0.02) {
      await client
        .query(`DELETE FROM serverless_live_rooms WHERE updated_at < NOW() - INTERVAL '2 hours'`)
        .catch(() => {});
    }

    return out.response;
  });
}

export async function handleServerlessRealtimeRpc(req, res) {
  try {
    const body = await readJsonBody(req);
    const event = String(body?.event || '').trim();
    const payload = body?.payload ?? {};
    const clientId = String(body?.clientId || randomUUID()).slice(0, 64);
    const auth = body?.auth && typeof body.auth === 'object' ? body.auth : {};

    if (!event) {
      return sendJson(res, 400, { ok: false, error: 'Missing event name.' });
    }

    if (event === 'ping:probe') {
      return sendJson(res, 200, {
        ok: true,
        ack: { ok: true, serverNow: Date.now() },
      });
    }

    await hydrateLocalStoreFromCloud();
    const storeBaseline = captureStoreBaseline();

    const isCreate = event === 'room:create';
    const targetCode = isCreate
      ? null
      : String(payload?.code || auth?.roomCode || '').trim().toUpperCase();

    const clientIp =
      String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() ||
      req.socket?.remoteAddress ||
      clientId;

    let rpcResponse;
    try {
      rpcResponse = await executeRoomTransaction(targetCode, isCreate, async (record, pgClient) => {
        const { io, roomManager } = getEngineHarness();
        io.sockets.sockets.clear();
        roomManager.rooms.clear();

        const capturedEvents = [];
        io.eventCollector = capturedEvents;

        let room = null;
        let existingEvents = record?.events || [];
        let latestSeq = Number(record?.latest_seq || 0);

        if (!isCreate) {
          if (!record || record.status === 'closed') {
            return {
              saveRoomCode: null,
              response: {
                ok: true,
                ack: {
                  ok: false,
                  error: record?.status === 'closed'
                    ? 'This room has been closed by the host.'
                    : 'Room not found. Check the room code and try again.',
                },
                closed: record?.status === 'closed',
              },
            };
          }
          room = deserializeRoom(record.state);
          roomManager.rooms.set(room.code, room);
          advanceRoomClock(room, roomManager);
          hydrateParticipantStubs(io, room, clientId, capturedEvents);
        } else if (pgClient) {
          // Ensure generated PIN doesn't collide with existing active serverless rooms
          const activeCodes = await pgClient.query(
            `SELECT code FROM serverless_live_rooms WHERE status <> 'closed' AND updated_at > NOW() - INTERVAL '2 hours'`
          );
          for (const row of activeCodes.rows) {
            roomManager.rooms.set(row.code, { code: row.code, placeholder: true });
          }
        }

        const socket = io.connectVirtualSocket(
          clientId,
          { address: clientIp, headers: { ...req.headers, cookie: req.headers?.cookie || req.headers?.Cookie || '' } },
          capturedEvents
        );
        let resolvedUser = null;
        const { accessToken, refreshToken } = isSupabaseAuthConfigured()
          ? extractSupabaseTokensFromReq(req)
          : { accessToken: null, refreshToken: null };
        if (isSupabaseAuthConfigured()) {
          let sbUser = accessToken ? await verifySupabaseAccessToken(accessToken) : null;
          if (!sbUser && refreshToken) {
            const refreshed = await refreshSupabaseSession(refreshToken);
            if (refreshed?.user && refreshed?.session) {
              sbUser = refreshed.user;
              const isSec = req.headers?.['x-forwarded-proto'] === 'https' || Boolean(req.socket?.encrypted);
              const cookies = buildSupabaseSessionCookies(refreshed.session, isSec);
              if (typeof res?.setHeader === 'function') res.setHeader('Set-Cookie', cookies);
            }
          }
          if (sbUser) {
            const appUserId = await resolveAppUserIdBySupabaseId(sbUser.id);
            if (appUserId) {
              resolvedUser = localStore.findUserById(appUserId);
              if (!resolvedUser) {
                const pgUser = await findAppUserInPostgres(appUserId).catch(() => null);
                if (pgUser) {
                  localStore.data.users.push(pgUser);
                  resolvedUser = pgUser;
                }
              }
            }
          }
        }
        if (!resolvedUser && (!isSupabaseAuthConfigured() || (!accessToken && !refreshToken))) {
          const cookieMap = parseCookieHeader(req.headers?.cookie || req.headers?.Cookie || '');
          const rawTok = cookieMap[COOKIE_NAME];
          if (rawTok) {
            resolvedUser = localStore.findSessionByToken(rawTok)?.user || null;
          }
        }
        if (resolvedUser) {
          socket.data._httpSessionUser = {
            id: resolvedUser.id,
            email: resolvedUser.email,
            name: resolvedUser.name,
            role: resolvedUser.role || 'user',
            avatar: resolvedUser.avatar || 'kaelen',
          };
        }

        let callerCtx = null;
        if (room) {
          callerCtx = bindAuthorizedCaller(socket, room, auth);
        }

        const { ackValue } = await socket.dispatch(event, payload);

        // Remove temporary collision placeholders
        for (const [k, v] of roomManager.rooms.entries()) {
          if (v?.placeholder) roomManager.rooms.delete(k);
        }

        const resultingCode = isCreate
          ? ackValue?.code || socket.data?.roomCode || null
          : room?.code || targetCode;

        const updatedRoom = resultingCode ? roomManager.getRoom(resultingCode) : null;

        // Handle explicit room:close
        if (event === 'room:close' && ackValue?.ok && targetCode) {
          const mergedEv = appendTransientEvents(existingEvents, latestSeq, capturedEvents);
          return {
            saveRoomCode: targetCode,
            serializedState: { code: targetCode, status: 'closed', closedAt: Date.now() },
            events: mergedEv.events,
            latestSeq: mergedEv.latestSeq,
            status: 'closed',
            response: {
              ok: true,
              ack: ackValue,
              closed: true,
              latestSeq: mergedEv.latestSeq,
            },
          };
        }

        if (!updatedRoom) {
          return {
            saveRoomCode: null,
            response: {
              ok: true,
              ack: ackValue ?? { ok: false, error: 'Action could not be completed.' },
            },
          };
        }

        // Schedule serverless bot answers if a question just started, then clear dangling Node timers
        scheduleServerlessBotsIfNeeded(updatedRoom);
        clearRoomTimers(updatedRoom);

        // Resolve caller's player record after action (e.g., player:join)
        const resolvedPlayer =
          socket.data?.role === 'player' && socket.data?.participantId
            ? updatedRoom.players.get(socket.data.participantId) || null
            : callerCtx?.player || null;

        const mergedEv = appendTransientEvents(existingEvents, latestSeq, capturedEvents);
        const snapshot = roomManager.getSnapshot(updatedRoom);
        const playerQuestion = updatedRoom.randomizeOptions && (updatedRoom.status === 'active' || updatedRoom.status === 'paused' || updatedRoom.status === 'results')
          ? roomManager.getPlayerQuestionPayload(updatedRoom, resolvedPlayer)
          : null;

        const nextAuth = socket.data?.roomCode
          ? {
              roomCode: updatedRoom.code,
              role: socket.data.role || auth.role || null,
              hostToken: socket.data.role === 'host' ? updatedRoom.hostToken : undefined,
              participantId: resolvedPlayer?.id || auth.participantId || undefined,
              playerToken: resolvedPlayer?.token || auth.playerToken || undefined,
            }
          : undefined;

        return {
          saveRoomCode: updatedRoom.code,
          serializedState: serializeRoom(updatedRoom),
          events: mergedEv.events,
          latestSeq: mergedEv.latestSeq,
          status: updatedRoom.status,
          response: {
            ok: true,
            ack: ackValue,
            auth: nextAuth,
            state: snapshot,
            playerQuestion,
            latestSeq: mergedEv.latestSeq,
          },
        };
      });
    } finally {
      await flushDirtyStoreToCloud(storeBaseline);
    }

    return sendJson(res, 200, rpcResponse);
  } catch (err) {
    logger.error('serverless_realtime_rpc_failed', { error: err?.message || String(err) });
    return sendJson(res, 500, { ok: false, error: err?.message || 'Realtime request failed.' });
  }
}

export async function handleServerlessRealtimePoll(req, res, urlObj) {
  try {
    const code = String(urlObj.searchParams.get('code') || '').trim().toUpperCase();
    const sinceSeq = Number(urlObj.searchParams.get('sinceSeq') || 0);
    const clientId = String(urlObj.searchParams.get('clientId') || '').trim();
    const role = String(urlObj.searchParams.get('role') || '').trim();
    const participantId = String(urlObj.searchParams.get('participantId') || '').trim();
    const playerToken = String(req.headers['x-player-token'] || urlObj.searchParams.get('playerToken') || '').trim();

    if (!code) {
      return sendJson(res, 400, { ok: false, error: 'Missing room code.' });
    }

    // Fast path: read room first; only acquire row lock if active timer/bot needs advancement
    let record = null;
    if (!isPostgresConfigured()) {
      record = fallbackMemoryRooms.get(code) || null;
    } else {
      await ensureServerlessSchema();
      const pool = getPool();
      const q = await pool.query(
        `SELECT code, state, events, latest_seq, status FROM serverless_live_rooms WHERE code = $1`,
        [code]
      );
      record = q.rows[0] || null;
    }

    if (!record) {
      return sendJson(res, 404, { ok: false, error: 'Room not found.' });
    }

    if (record.status === 'closed') {
      const closedEvents = (record.events || []).filter((e) => e.seq > sinceSeq);
      return sendJson(res, 200, {
        ok: true,
        closed: true,
        events: closedEvents,
        latestSeq: Number(record.latest_seq || 0),
      });
    }

    const now = Date.now();
    const rawState = record.state || {};
    const needsClockAdvance =
      rawState.status === 'active' &&
      ((rawState.deadlineAt && now >= rawState.deadlineAt) ||
        (Array.isArray(rawState.scheduledBots) && rawState.scheduledBots.some((b) => b.fireAt <= now && !rawState.answers?.[b.botId])));

    if (needsClockAdvance) {
      await hydrateLocalStoreFromCloud();
      const baseline = captureStoreBaseline();
      try {
        const lockedResult = await executeRoomTransaction(code, false, async (txRecord) => {
          if (!txRecord || txRecord.status === 'closed') {
            return { saveRoomCode: null, response: txRecord };
          }
          const { roomManager } = getEngineHarness();
          roomManager.rooms.clear();
          const txRoom = deserializeRoom(txRecord.state);
          roomManager.rooms.set(txRoom.code, txRoom);
          const changed = advanceRoomClock(txRoom, roomManager);
          clearRoomTimers(txRoom);
          if (!changed) {
            return { saveRoomCode: null, response: txRecord };
          }
          const nextState = serializeRoom(txRoom);
          return {
            saveRoomCode: txRoom.code,
            serializedState: nextState,
            events: txRecord.events || [],
            latestSeq: Number(txRecord.latest_seq || 0),
            status: txRoom.status,
            response: {
              code: txRoom.code,
              state: nextState,
              events: txRecord.events || [],
              latest_seq: Number(txRecord.latest_seq || 0),
              status: txRoom.status,
            },
          };
        });
        if (lockedResult) record = lockedResult;
      } finally {
        await flushDirtyStoreToCloud(baseline);
      }
    }

    const { roomManager } = getEngineHarness();
    const room = deserializeRoom(record.state);
    const snapshot = roomManager.getSnapshot(room);

    let verifiedPlayer = null;
    if (role === 'player' && participantId && playerToken) {
      const p = room.players.get(participantId);
      if (p && p.token === playerToken) verifiedPlayer = p;
    }

    const playerQuestion =
      room.randomizeOptions && (room.status === 'active' || room.status === 'paused' || room.status === 'results')
        ? roomManager.getPlayerQuestionPayload(room, verifiedPlayer)
        : null;

    const deltaEvents = (record.events || []).filter((e) => {
      if (e.seq <= sinceSeq) return false;
      if (e.excludeClientId && clientId && e.excludeClientId === clientId) return false;
      if (e.targetParticipantId) {
        return participantId && e.targetParticipantId === participantId;
      }
      if (e.targetClientId) {
        return clientId && e.targetClientId === clientId;
      }
      return true;
    });

    return sendJson(res, 200, {
      ok: true,
      state: snapshot,
      playerQuestion,
      events: deltaEvents,
      latestSeq: Number(record.latest_seq || 0),
    });
  } catch (err) {
    logger.error('serverless_realtime_poll_failed', { error: err?.message || String(err) });
    return sendJson(res, 500, { ok: false, error: 'Poll failed.' });
  }
}

export function getServerlessSocketClientScript() {
  return `(function () {
  if (typeof window === 'undefined') return;
  function randomId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return 'cid-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function loadStoredAuth(code) {
    if (!code) return null;
    var upper = String(code).trim().toUpperCase();
    try {
      var hTok = localStorage.getItem('qa_host_' + upper);
      if (hTok) return { roomCode: upper, role: 'host', hostToken: hTok };
      var rawP = localStorage.getItem('qa_player_' + upper);
      if (rawP) {
        var parsed = JSON.parse(rawP);
        if (parsed && parsed.participantId && parsed.token) {
          return {
            roomCode: upper,
            role: 'player',
            participantId: parsed.participantId,
            playerToken: parsed.token
          };
        }
      }
    } catch (e) {}
    return { roomCode: upper };
  }

  function ServerlessSocket() {
    this.id = randomId();
    this.connected = false;
    this._listeners = {};
    this._auth = {};
    this._latestSeq = 0;
    this._pollTimer = null;
    this._deadlineTimer = null;
    this._pollingInFlight = false;
    this._disposed = false;
    this._lastStateJson = '';
    this._lastPqJson = '';

    var self = this;
    setTimeout(function () {
      if (self._disposed) return;
      self.connected = true;
      self._fire('connect');
    }, 0);
  }

  ServerlessSocket.prototype.on = function (ev, fn) {
    if (!this._listeners[ev]) this._listeners[ev] = [];
    this._listeners[ev].push(fn);
    return this;
  };

  ServerlessSocket.prototype.once = function (ev, fn) {
    var self = this;
    function wrapper() {
      self.off(ev, wrapper);
      fn.apply(self, arguments);
    }
    return this.on(ev, wrapper);
  };

  ServerlessSocket.prototype.off = function (ev, fn) {
    var arr = this._listeners[ev];
    if (!arr) return this;
    if (!fn) {
      delete this._listeners[ev];
      return this;
    }
    this._listeners[ev] = arr.filter(function (item) { return item !== fn; });
    return this;
  };

  ServerlessSocket.prototype._fire = function (ev, data) {
    var arr = this._listeners[ev];
    if (!arr || !arr.length) return;
    var copy = arr.slice();
    for (var i = 0; i < copy.length; i++) {
      try { copy[i](data); } catch (err) { console.error('[Andzee Realtime]', err); }
    }
  };

  ServerlessSocket.prototype._applyServerBundle = function (data) {
    if (!data) return;
    if (typeof data.latestSeq === 'number' && data.latestSeq > this._latestSeq) {
      this._latestSeq = data.latestSeq;
    }
    if (data.auth && data.auth.roomCode) {
      this._auth = Object.assign({}, this._auth, data.auth);
    }
    if (Array.isArray(data.events)) {
      for (var i = 0; i < data.events.length; i++) {
        var ev = data.events[i];
        if (ev && ev.event) {
          this._fire(ev.event, ev.payload);
          if (ev.event === 'room:closed' || ev.event === 'player:kicked') {
            this._stopPolling();
            return;
          }
        }
      }
    }
    if (data.closed) {
      this._fire('room:closed', { code: this._auth.roomCode, reason: 'This room has been closed by the host.' });
      this._stopPolling();
      return;
    }
    if (data.playerQuestion) {
      var pqJson = JSON.stringify(data.playerQuestion);
      if (pqJson !== this._lastPqJson) {
        this._lastPqJson = pqJson;
        this._fire('player:question', data.playerQuestion);
      }
    }
    if (data.state) {
      var stJson = JSON.stringify(Object.assign({}, data.state, { serverNow: 0, lastActivityAt: 0 }));
      if (stJson !== this._lastStateJson) {
        this._lastStateJson = stJson;
        this._fire('room:state', data.state);
      }
      this._scheduleDeadlineWakeup(data.state);
    }
  };

  ServerlessSocket.prototype._scheduleDeadlineWakeup = function (state) {
    if (this._deadlineTimer) {
      clearTimeout(this._deadlineTimer);
      this._deadlineTimer = null;
    }
    if (!state || state.status !== 'active' || !state.currentQuestion || !state.currentQuestion.deadlineAt) return;
    var offset = state.serverNow ? (state.serverNow - Date.now()) : 0;
    var msLeft = state.currentQuestion.deadlineAt - (Date.now() + offset);
    var self = this;
    var delay = Math.max(60, msLeft + 80);
    if (delay < 60000) {
      this._deadlineTimer = setTimeout(function () {
        self._pollOnce();
      }, delay);
    }
  };

  ServerlessSocket.prototype._ensurePolling = function () {
    if (this._disposed || !this._auth.roomCode || this._pollTimer) return;
    var self = this;
    function tick() {
      if (self._disposed || !self._auth.roomCode) return;
      self._pollOnce().finally(function () {
        if (self._disposed || !self._auth.roomCode) return;
        var interval = (typeof document !== 'undefined' && document.hidden) ? 2400 : 800;
        self._pollTimer = setTimeout(tick, interval);
      });
    }
    this._pollTimer = setTimeout(tick, 800);
  };

  ServerlessSocket.prototype._stopPolling = function () {
    if (this._pollTimer) {
      clearTimeout(this._pollTimer);
      this._pollTimer = null;
    }
    if (this._deadlineTimer) {
      clearTimeout(this._deadlineTimer);
      this._deadlineTimer = null;
    }
  };

  ServerlessSocket.prototype._pollOnce = function () {
    if (this._disposed || !this._auth.roomCode || this._pollingInFlight) {
      return Promise.resolve();
    }
    this._pollingInFlight = true;
    var self = this;
    var qs = new URLSearchParams({
      code: this._auth.roomCode,
      sinceSeq: String(this._latestSeq || 0),
      clientId: this.id,
      role: this._auth.role || ''
    });
    if (this._auth.participantId) qs.set('participantId', this._auth.participantId);
    var headers = {};
    if (this._auth.playerToken) headers['X-Player-Token'] = this._auth.playerToken;

    return fetch('/api/realtime/poll?' + qs.toString(), {
      method: 'GET',
      credentials: 'same-origin',
      headers: headers
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data && data.ok) self._applyServerBundle(data);
      })
      .catch(function () {})
      .finally(function () {
        self._pollingInFlight = false;
      });
  };

  ServerlessSocket.prototype.emit = function (event, payload, ack) {
    if (typeof payload === 'function') {
      ack = payload;
      payload = {};
    }
    if (this._disposed) return this;

    var codeCandidate = payload && payload.code ? String(payload.code).trim().toUpperCase() : this._auth.roomCode;
    if (codeCandidate && !this._auth.roomCode) {
      var stored = loadStoredAuth(codeCandidate);
      if (stored) this._auth = Object.assign({}, stored, this._auth);
    }
    if (event === 'host:reconnect' && payload && payload.token) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'host';
      this._auth.hostToken = payload.token;
    } else if (event === 'player:join' && payload && payload.token) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'player';
      this._auth.playerToken = payload.token;
    } else if (event === 'room:spectate' && codeCandidate) {
      this._auth.roomCode = codeCandidate;
      this._auth.role = 'spectator';
    }

    var self = this;
    var controller = typeof AbortController === 'function' ? new AbortController() : null;
    var ackCalled = false;
    function callAckOnce(res) {
      if (ackCalled) return;
      ackCalled = true;
      if (typeof ack === 'function') ack(res);
    }
    var rpcTimer = setTimeout(function () {
      if (controller) controller.abort();
      callAckOnce({ ok: false, error: 'Room allocation timed out. Please try again.' });
    }, 20000);

    fetch('/api/realtime/rpc', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      signal: controller ? controller.signal : undefined,
      body: JSON.stringify({
        clientId: this.id,
        event: event,
        payload: payload || {},
        auth: this._auth
      })
    })
      .then(function (r) {
        if (!r.ok) {
          return r.json().catch(function () {
            return { ok: false, ack: { ok: false, error: 'Server error (' + r.status + ') during room allocation.' } };
          });
        }
        return r.json();
      })
      .then(function (data) {
        clearTimeout(rpcTimer);
        if (self._disposed) return;
        if (data && data.auth && data.auth.roomCode) {
          self._auth = Object.assign({}, self._auth, data.auth);
        }
        callAckOnce(data && data.ack ? data.ack : { ok: false, error: (data && data.error) || 'Invalid response from server.' });
        if (data && data.ok) {
          self._applyServerBundle(data);
          if (self._auth.roomCode && event !== 'room:close' && event !== 'player:leave') {
            self._ensurePolling();
          }
        }
      })
      .catch(function (err) {
        clearTimeout(rpcTimer);
        var msg = err && err.name === 'AbortError'
          ? 'Room allocation timed out. Please try again.'
          : 'Network error communicating with game server.';
        if (typeof ack === 'function') {
          callAckOnce({ ok: false, error: msg });
        } else {
          self._fire('connect_error', new Error('Realtime RPC failed'));
        }
      });

    return this;
  };

  ServerlessSocket.prototype.disconnect = function () {
    this._disposed = true;
    this.connected = false;
    this._stopPolling();
  };

  window.io = function () {
    return new ServerlessSocket();
  };
})();\n`;
}
