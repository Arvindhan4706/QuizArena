import { createHash, createHmac, randomBytes } from 'node:crypto';

const MATCH_SEAL_SECRET = process.env.MATCH_SEAL_SECRET || randomBytes(32).toString('hex');
import { logger } from './logger.mjs';

export const ANTI_CHEAT_MODES = ['standard', 'strict', 'tournament'];

const WINDOW_MS = 30_000;
const COOLDOWN_MS = 15_000;
const RING_BUFFER_LIMIT = 200;

const metrics = {
  totalViolations: 0,
  lateAnswers: 0,
  duplicateSubmissions: 0,
  unauthorizedHostActions: 0,
  rateLimitViolations: 0,
  crossRoomAttempts: 0,
  quarantinesTriggered: 0,
  recentEvents: [],
};

function seededFloat(seedStr, index) {
  const digest = createHash('sha256').update(`${seedStr}:${index}`).digest();
  return digest.readUInt32BE(0) / 0x100000000;
}

export function normalizeAntiCheatConfig(raw = {}) {
  const mode = ANTI_CHEAT_MODES.includes(raw?.antiCheatMode) ? raw.antiCheatMode : 'standard';
  if (mode === 'tournament') {
    return {
      antiCheatMode: 'tournament',
      settingsLocked: true,
      randomizeOptions: raw?.randomizeOptions !== false,
      randomizeQuestions: raw?.randomizeQuestions !== false,
    };
  }
  if (mode === 'strict') {
    return {
      antiCheatMode: 'strict',
      settingsLocked: Boolean(raw?.settingsLocked),
      randomizeOptions: raw?.randomizeOptions !== false,
      randomizeQuestions: Boolean(raw?.randomizeQuestions),
    };
  }
  return {
    antiCheatMode: 'standard',
    settingsLocked: Boolean(raw?.settingsLocked),
    randomizeOptions: Boolean(raw?.randomizeOptions),
    randomizeQuestions: Boolean(raw?.randomizeQuestions),
  };
}

export function getPlayerOptionOrder(roomCode, questionId, playerId, optionCount, enabled = false) {
  const base = Array.from({ length: optionCount }, (_, i) => i);
  if (!enabled || optionCount <= 1 || !playerId) return base;
  const seed = `${roomCode}:${questionId}:${playerId}`;
  for (let i = base.length - 1; i > 0; i -= 1) {
    const j = Math.floor(seededFloat(seed, i) * (i + 1));
    [base[i], base[j]] = [base[j], base[i]];
  }
  return base;
}

export function buildShuffledQuestions(roomCode, questions, enabled = false) {
  const copy = questions.map((q) => ({ ...q, hints: [...(q.hints || [])], options: [...(q.options || [])] }));
  if (!enabled || copy.length <= 1) return copy;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(seededFloat(`qorder:${roomCode}`, i) * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function recordSecurityEvent(room, type, details = {}) {
  metrics.totalViolations += 1;
  if (type === 'late_answer') metrics.lateAnswers += 1;
  else if (type === 'duplicate_answer_attempt' || type === 'replay_submission') metrics.duplicateSubmissions += 1;
  else if (type.startsWith('unauthorized_')) metrics.unauthorizedHostActions += 1;
  else if (type === 'rate_limit_exceeded') metrics.rateLimitViolations += 1;
  else if (type === 'cross_room_attempt') metrics.crossRoomAttempts += 1;

  if (room) {
    room.securityFlagCount = (room.securityFlagCount || 0) + 1;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    type,
    roomCode: room?.code || details.roomCode || null,
    mode: room?.antiCheatMode || 'standard',
    actorId: details.actorId || details.playerId || details.socketId || null,
    note: details.note || null,
  };
  metrics.recentEvents.unshift(entry);
  if (metrics.recentEvents.length > RING_BUFFER_LIMIT) {
    metrics.recentEvents.length = RING_BUFFER_LIMIT;
  }
  logger.warn('anticheat_event', entry);
  return entry;
}

export function registerAbuseSignal(player, room) {
  if (!player) return { quarantined: false };
  const now = Date.now();
  if (!Array.isArray(player._abuseTimestamps)) player._abuseTimestamps = [];
  player._abuseTimestamps = player._abuseTimestamps.filter((ts) => now - ts < WINDOW_MS);
  player._abuseTimestamps.push(now);

  const threshold = room?.antiCheatMode === 'standard' ? 6 : 4;
  if (player._abuseTimestamps.length >= threshold) {
    player.quarantinedUntil = now + COOLDOWN_MS;
    player._abuseTimestamps = [];
    metrics.quarantinesTriggered += 1;
    logger.warn('anticheat_temp_cooldown', { roomCode: room?.code, playerId: player.id, durationMs: COOLDOWN_MS });
    return { quarantined: true, retryAfterSec: Math.ceil(COOLDOWN_MS / 1000) };
  }
  return { quarantined: false };
}

export function isPlayerQuarantined(player) {
  if (!player?.quarantinedUntil) return 0;
  const rem = player.quarantinedUntil - Date.now();
  if (rem <= 0) {
    player.quarantinedUntil = 0;
    return 0;
  }
  return Math.ceil(rem / 1000);
}

const PROFANITY_PATTERNS = [
  /\b(fuck|shit|bitch|asshole|bastard|dick|cock|pussy|cunt|slut|whore|nigger|nigga|faggot|retard|idiot|stupid)\w*/i,
  /\b(sex|porn|boob|nude|nsfw|rape|kill\s*yourself|kys)\w*/i,
];

function normalizeLeet(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/@/g, 'a')
    .replace(/\$/g, 's')
    .replace(/[._-]+/g, '');
}

export function sanitizeNickname(raw) {
  const cleaned = String(raw || '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const blocked = /\b(admin|moderator|system|andzee_official)\b/i;
  if (cleaned.length < 2 || cleaned.length > 20) {
    return { ok: false, error: 'Name must be 2 to 20 characters.' };
  }
  if (blocked.test(cleaned)) {
    return { ok: false, error: 'Reserved name. Pick another display name.' };
  }
  const normalized = normalizeLeet(cleaned);
  if (PROFANITY_PATTERNS.some((rx) => rx.test(cleaned) || rx.test(normalized))) {
    return { ok: false, error: 'Please use a classroom-appropriate name or roll number.' };
  }
  return { ok: true, nickname: cleaned };
}

export function computeMatchSeal(sessionRecord, rankings = []) {
  const payload = JSON.stringify({
    sessionId: sessionRecord.id,
    roomCode: sessionRecord.roomCode,
    mode: sessionRecord.mode,
    antiCheatMode: sessionRecord.antiCheatMode || 'standard',
    totalQuestions: sessionRecord.totalQuestions,
    rankings: rankings.slice(0, 20).map((r) => ({ id: r.userId || r.nickname, score: r.score, rank: r.rank })),
  });
  return createHmac('sha256', MATCH_SEAL_SECRET).update(payload).digest('hex');
}

export function getAntiCheatTelemetry(includeEvents = false) {
  return {
    totalViolations: metrics.totalViolations,
    lateAnswers: metrics.lateAnswers,
    duplicateSubmissions: metrics.duplicateSubmissions,
    unauthorizedHostActions: metrics.unauthorizedHostActions,
    rateLimitViolations: metrics.rateLimitViolations,
    crossRoomAttempts: metrics.crossRoomAttempts,
    quarantinesTriggered: metrics.quarantinesTriggered,
    ...(includeEvents ? { recentEvents: metrics.recentEvents.slice(0, 40) } : {}),
  };
}
