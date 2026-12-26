import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { localStore } from './db.mjs';
import { getStarterQuizById, STARTER_QUIZZES } from './starterQuizzes.mjs';
import { QUESTION_TYPES, gradeQuestionAnswer } from './schemas.mjs';
import { sanitizeNickname } from './antiCheat.mjs';
import {
  COOKIE_NAME,
  SESSION_DURATION_MS,
  checkLoginLockout,
  checkRateLimit,
  clearLoginFailures,
  generateGuestRecoveryCode,
  generateToken,
  getClientIp,
  hashPassword,
  hashToken,
  parseCookieHeader,
  recordLoginFailure,
  verifyPassword,
} from './auth.mjs';
import {
  isSupabaseAuthConfigured,
  createAnonSupabaseClient,
  createAdminSupabaseClient,
  verifySupabaseAccessToken,
  refreshSupabaseSession,
  resolveAppUserIdBySupabaseId,
  findAppUserInPostgres,
  resolveRequestAuth,
  upsertAuthIdentityMapping,
  buildSupabaseSessionCookies,
  clearSupabaseSessionCookies,
  extractSupabaseTokensFromReq,
  checkPgAuthRateLimit,
} from './supabaseAuth.mjs';
import { createDatabaseBackup, listBackups, restoreBackupFile } from './backups.mjs';
import { escapeCsvCell, parseCsvRecords } from './csv.mjs';
import { sendPasswordResetEmail, sendVerificationEmail } from './email.mjs';
import { getAppBaseUrl, validateEnvironment } from './env.mjs';
import { flushPendingPostgresSync, getDatabaseResourceTelemetry, getUserSyncStatus, pgUpsertQuiz, pgUpsertUser, syncUserProgressionToPostgres } from './postgres.mjs';
import { getServerCapacityTelemetry } from './telemetry.mjs';
import { getAntiCheatTelemetry } from './antiCheat.mjs';
import { handleServerlessRealtimePoll, handleServerlessRealtimeRpc } from './serverlessRealtime.mjs';
import { reportPlayerActivityBeacon } from './engine.mjs';
import { logger } from './logger.mjs';

const pendingSyncTimer = setInterval(() => {
  flushPendingPostgresSync((userId) => ({
    user: localStore.findUserById(userId),
    profile: localStore.getUserProfile(userId),
    achievements: localStore.getUserAchievements(userId),
  })).catch(() => {});
}, 60_000);
if (typeof pendingSyncTimer.unref === 'function') pendingSyncTimer.unref();

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(body);
}

function sendRateLimit(res, result, message) {
  return sendJson(
    res,
    429,
    { ok: false, error: message, retryAfterSeconds: result.retryAfterSeconds },
    {
      'Retry-After': String(result.retryAfterSeconds),
      'X-RateLimit-Limit': String(result.limit),
      'X-RateLimit-Remaining': String(result.remaining),
      'X-RateLimit-Reset': String(Math.ceil(result.resetAt / 1000)),
    }
  );
}

async function readBodyText(req, maxBytes = 2 * 1024 * 1024) {
  if (req.body !== undefined) {
    const preParsed =
      typeof req.body === 'string'
        ? req.body
        : Buffer.isBuffer(req.body)
          ? req.body.toString('utf8')
          : JSON.stringify(req.body);
    if (Buffer.byteLength(preParsed) > maxBytes) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return preParsed;
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function readJson(req) {
  const raw = await readBodyText(req);
  if (!raw.trim()) return {};
  return JSON.parse(raw);
}

function formatUserSessionContext(user, token, refreshedCookies = null) {
  if (!user) return null;
  const profile = localStore.getUserProfile(user.id);
  return {
    token,
    ...(refreshedCookies ? { refreshedCookies } : {}),
    user: {
      id: user.id,
      email: user.email || null,
      nickname: user.nickname || user.name,
      name: user.name,
      role: user.role || 'user',
      avatar: user.avatar || 'kaelen',
      isGuest: Boolean(user.isGuest),
      accountLinked: Boolean(user.accountLinked),
      linkedAt: user.linkedAt || null,
      emailVerified: Boolean(user.emailVerified),
      onboardingCompleted: Boolean(user.onboardingCompleted),
      analyticsOptOut: Boolean(user.analyticsOptOut),
      region: user.region || 'global',
      locale: user.locale || 'en',
      preferences: user.preferences || {},
      xp: profile?.xp || 0,
      totalPoints: profile?.totalPoints || 0,
      level: profile?.level || 1,
      unlockedRewards: profile?.unlockedRewards || [],
      gamesPlayed: profile?.gamesPlayed || 0,
      gamesWon: profile?.gamesWon || 0,
      streak: profile?.currentStreak || 0,
      highestStreak: profile?.highestStreak || 0,
      modeStats: profile?.modeStats || {},
      achievements: localStore.getUserAchievements(user.id),
      achievementProgress: localStore.getAchievementProgress(user.id),
      syncStatus: getUserSyncStatus(user.id),
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  };
}

function getSessionContext(req) {
  const cookies = parseCookieHeader(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const resolved = localStore.findSessionByToken(token);
  if (!resolved) return null;
  return formatUserSessionContext(resolved.user, token);
}

async function resolveAuthenticatedUser(req, res = null) {
  const resolved = await resolveRequestAuth(req, res, {
    localStore,
    isSecure: isSecureRequest(req),
    legacyResolver: getSessionContext,
  });
  if (!resolved?.user) return null;
  if (resolved.source === 'legacy') return getSessionContext(req);
  return formatUserSessionContext(resolved.user, resolved.token, resolved.refreshedCookies || null);
}

/** Verify an account password locally or via Supabase Auth when no local hash is stored. */
async function verifyUserPassword(user, plainPassword) {
  if (!user || !plainPassword) return false;
  if (user.passwordHash) {
    return verifyPassword(String(plainPassword), user.passwordHash);
  }
  if (!user.isGuest && user.email && isSupabaseAuthConfigured()) {
    const anon = createAnonSupabaseClient();
    if (!anon) return false;
    const { data, error } = await anon.auth
      .signInWithPassword({ email: user.email, password: String(plainPassword) })
      .catch(() => ({ data: null, error: new Error('auth_failed') }));
    return Boolean(!error && data?.user);
  }
  return false;
}

function isSecureRequest(req) {
  if (process.env.NODE_ENV === 'production') return true;
  if (req?.socket?.encrypted) return true;
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function setSessionCookieHeader(token, expiresAt, req = null) {
  if (!token || typeof token !== 'string' || token === 'undefined' || token === 'null' || !token.trim()) {
    throw new Error('Cannot set session cookie with empty or invalid token');
  }
  const secureFlag = isSecureRequest(req) ? '; Secure' : '';
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Expires=${expiresAt.toUTCString()}${secureFlag}`;
}

function clearSessionCookieHeader(req = null) {
  const secureFlag = isSecureRequest(req) ? '; Secure' : '';
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secureFlag}`;
}

// Validation schemas
const registerSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  avatar: z.string().trim().max(32).optional().default('kaelen'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
});

const resetSchema = z.object({
  token: z.string().trim().min(16, 'Invalid or missing reset token').max(256),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[a-z]/, 'Password must include a lowercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
});

const quizQuestionSchema = z.object({
  id: z.string().optional(),
  type: z.enum(QUESTION_TYPES).optional().default('mcq'),
  prompt: z.string().trim().min(1, 'Question prompt cannot be empty'),
  options: z.array(z.string().trim().min(1)).max(6).optional().default([]),
  correctIndex: z.number().int().min(0).optional().default(0),
  correctIndices: z.array(z.number().int().min(0)).min(1).optional(),
  acceptedAnswers: z.array(z.string().trim().min(1).max(160)).max(20).optional().default([]),
  sliderMin: z.number().finite().optional(),
  sliderMax: z.number().finite().optional(),
  sliderCorrect: z.number().finite().optional(),
  sliderTolerance: z.number().finite().min(0).optional(),
  explanation: z.string().optional(),
  hints: z.array(z.string()).optional(),
  timeLimit: z.number().int().min(5).max(120).default(20),
  mediaType: z.enum(['none', 'image', 'audio', 'video']).optional(),
  mediaUrl: z
    .string()
    .trim()
    .max(1500000)
    .refine(
      (v) => !v || /^https?:\/\//i.test(v) || v.startsWith('/') || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v),
      'Media URL must start with https://, http://, /, or be a valid image data URL'
    )
    .optional(),
});

const quizSaveSchema = z.object({
  id: z.string().optional(),
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(180),
  description: z.string().max(2000).optional(),
  coverUrl: z
    .string()
    .trim()
    .max(1500000)
    .refine(
      (v) => !v || /^https?:\/\//i.test(v) || v.startsWith('/') || /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(v),
      'Cover image URL must start with https://, http://, /, or be a valid image data URL'
    )
    .optional(),
  subject: z.string().min(1),
  difficulty: z.enum(['Easy', 'Medium', 'Hard']),
  questions: z.array(quizQuestionSchema).min(1, 'Add at least one question to save'),
  isPublished: z.boolean().optional().default(true),
});

const quizPatchSchema = quizSaveSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

const reportSchema = z.object({
  targetType: z.enum(['quiz', 'user', 'chat', 'room', 'anticheat']),
  targetId: z.string().trim().min(1).max(100),
  reason: z.string().trim().min(3).max(500),
});

export async function handleApiRequest(req, res, urlObj) {
  const correlationId = String(req.headers['x-request-id'] || randomUUID()).slice(0, 80);
  res.setHeader('x-request-id', correlationId);

  const pathname = urlObj.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const clientIp = getClientIp(req);

  // Origin check on state-changing requests to mitigate cross-site request forgery
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    const originHeader = req.headers.origin;
    if (originHeader) {
      try {
        const parsedOrigin = new URL(originHeader);
        const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        if (parsedOrigin.host !== req.headers.host && (!forwardedHost || parsedOrigin.host !== forwardedHost)) {
          return sendJson(res, 403, { ok: false, error: 'Cross-origin mutation rejected.' });
        }
      } catch {
        return sendJson(res, 403, { ok: false, error: 'Invalid Origin header.' });
      }
    }
  }

  try {
    // Serverless Realtime RPC & Poll (works identically on Vercel & Node)
    if (pathname === '/api/realtime/rpc' && method === 'POST') {
      return await handleServerlessRealtimeRpc(req, res);
    }
    if (pathname === '/api/realtime/poll' && method === 'GET') {
      return await handleServerlessRealtimePoll(req, res, urlObj);
    }
    if (pathname === '/api/realtime/activity' && method === 'POST') {
      const body = await readJson(req);
      const localRes = reportPlayerActivityBeacon({
        code: body?.code,
        playerToken: body?.playerToken,
        participantId: body?.participantId,
        activityType: body?.activityType,
      });
      if (localRes && !localRes.ignored && localRes.error !== 'Room not found.') {
        return sendJson(res, localRes.ok ? 200 : 400, localRes);
      }
      return sendJson(res, 200, { ok: true, queued: true });
    }

    // Health & Resource Telemetry
    if (pathname === '/api/health' && method === 'GET') {
      const telemetry = await getDatabaseResourceTelemetry();
      const capacity = getServerCapacityTelemetry();
      return sendJson(res, 200, {
        ok: true,
        status: telemetry.storageAlertLevel === 'critical' ? 'degraded' : capacity.loadStatus === 'overloaded' ? 'degraded' : 'healthy',
        engine: telemetry.engine,
        uptimeSeconds: capacity.uptimeSeconds,
        memoryMb: capacity.memory.rssMb,
        telemetry,
        capacity,
      });
    }

    // --- AUTH & GUEST-FIRST IDENTITY ---
    if (pathname === '/api/auth/guest' && method === 'POST') {
      const limit = checkRateLimit(`guest-entry:${clientIp}`, 40, 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many guest session requests. Slow down.');
      const body = await readJson(req);
      const schema = z.object({
        nickname: z.string().trim().min(2, 'Nickname must be 2–30 characters').max(30).optional(),
        avatar: z.string().trim().min(1).max(32).optional(),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid guest profile input.' });

      const existingCtx = (await resolveAuthenticatedUser(req, res));
      if (existingCtx) {
        const nextNick = parsed.data.nickname || existingCtx.user.nickname;
        const nextAvatar = parsed.data.avatar || existingCtx.user.avatar;
        localStore.updateUserProfile(existingCtx.user.id, { nickname: nextNick, name: nextNick, avatar: nextAvatar });
        const refreshed = (await resolveAuthenticatedUser(req, res));
        syncUserProgressionToPostgres(localStore.findUserById(existingCtx.user.id), localStore.getUserProfile(existingCtx.user.id), localStore.getUserAchievements(existingCtx.user.id)).catch(() => {});
        return sendJson(res, 200, { ok: true, restored: true, user: refreshed?.user || existingCtx.user });
      }

      const nickname = parsed.data.nickname || `Player-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      const avatar = parsed.data.avatar || 'kaelen';
      const rawRecovery = generateGuestRecoveryCode();
      const user = localStore.createGuestUser({ nickname, avatar, recoveryCodeHash: hashToken(rawRecovery) });
      const token = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(user.id, token, expiresAt);
      syncUserProgressionToPostgres(user, localStore.getUserProfile(user.id), []).catch(() => {});
      return sendJson(
        res,
        200,
        {
          ok: true,
          restored: false,
          recoveryCode: rawRecovery,
          user: {
            id: user.id, email: null, nickname: user.nickname, name: user.name,
            role: user.role, avatar: user.avatar, isGuest: true, accountLinked: false,
            xp: 0, totalPoints: 0, level: 1, unlockedRewards: [], achievements: [],
          },
        },
        { 'Set-Cookie': setSessionCookieHeader(token, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/guest/recover' && method === 'POST') {
      const limit = checkRateLimit(`guest-recover:${clientIp}`, 10, 15 * 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many recovery attempts. Try again later.');
      const body = await readJson(req);
      const code = String(body?.recoveryCode || '').trim().toUpperCase();
      if (code.length < 8) return sendJson(res, 400, { ok: false, error: 'Valid recovery code required.' });
      const user = localStore.findUserByRecoveryHash(hashToken(code));
      if (!user) return sendJson(res, 401, { ok: false, error: 'Invalid or already-rotated recovery code.' });
      if (user.suspendedAt) return sendJson(res, 403, { ok: false, error: 'This profile is currently suspended.' });

      const nextRecovery = generateGuestRecoveryCode();
      localStore.rotateGuestCredential(user.id, hashToken(nextRecovery));
      const nextToken = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(user.id, nextToken, expiresAt);
      const profile = localStore.getUserProfile(user.id);
      syncUserProgressionToPostgres(user, profile, localStore.getUserAchievements(user.id)).catch(() => {});
      return sendJson(
        res,
        200,
        {
          ok: true,
          recoveryCode: nextRecovery,
          message: 'Guest profile restored. Previous session tokens were revoked and a fresh recovery code was issued.',
          user: {
            id: user.id, nickname: user.nickname || user.name, name: user.name, avatar: user.avatar,
            isGuest: Boolean(user.isGuest), accountLinked: Boolean(user.accountLinked),
            xp: profile?.xp || 0, totalPoints: profile?.totalPoints || 0, level: profile?.level || 1,
            unlockedRewards: profile?.unlockedRewards || [],
          },
        },
        { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/guest/rotate' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'No active player session.' });
      const nextRecovery = generateGuestRecoveryCode();
      const rotated = localStore.rotateGuestCredential(ctx.user.id, hashToken(nextRecovery));
      const nextToken = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(ctx.user.id, nextToken, expiresAt);
      syncUserProgressionToPostgres(rotated, localStore.getUserProfile(ctx.user.id), localStore.getUserAchievements(ctx.user.id)).catch(() => {});
      return sendJson(
        res,
        200,
        {
          ok: true,
          recoveryCode: nextRecovery,
          message: 'Lost/stolen credentials revoked and replaced cleanly.',
        },
        { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/link-account' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Create or load a player session first.' });
      const body = await readJson(req);
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const mergeStrategy = body?.mergeStrategy;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password) {
        return sendJson(res, 400, { ok: false, error: 'Valid email and password are required.' });
      }
      if (ctx.user.accountLinked && ctx.user.email === email) {
        return sendJson(res, 400, { ok: false, error: 'This profile is already linked to that email.' });
      }

      const existingTarget = localStore.findUserByEmail(email);
      if (!existingTarget) {
        // Case A: Upgrade guest profile directly to newly linked email account
        const pwValid = password.length >= 10 && /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password);
        if (!pwValid) {
          return sendJson(res, 400, { ok: false, error: 'New account password must be 10+ characters with uppercase, lowercase, and a number.' });
        }
        const linked = localStore.linkGuestToNewEmail(ctx.user.id, { email, passwordHash: await hashPassword(password), name: body?.name });
        if (!linked.ok) return sendJson(res, 400, linked);
        localStore.deleteAllUserSessions(ctx.user.id);
        const nextToken = generateToken();
        const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
        localStore.createSession(ctx.user.id, nextToken, expiresAt);
        syncUserProgressionToPostgres(linked.user, localStore.getUserProfile(ctx.user.id), localStore.getUserAchievements(ctx.user.id)).catch(() => {});
        return sendJson(
          res,
          200,
          { ok: true, linkedMode: 'upgraded_guest', message: 'Account linked! Your XP, points, level, and achievements are preserved.', user: getSessionContext({ headers: { cookie: `${COOKIE_NAME}=${nextToken}` } })?.user },
          { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
        );
      }

      // Case B: Collision with existing account -> verify ownership first, never silently overwrite!
      const lockout = checkLoginLockout(email);
      if (lockout.locked) {
        return sendJson(res, 429, { ok: false, error: `Destination account locked. Retry in ${lockout.retryAfterSeconds}s.` }, { 'Retry-After': String(lockout.retryAfterSeconds) });
      }
      if (!await verifyUserPassword(existingTarget, password)) {
        recordLoginFailure(email);
        return sendJson(res, 401, { ok: false, error: 'Password does not match the existing destination account.' });
      }
      clearLoginFailures(email);

      if (!mergeStrategy || !['merge_keep_target', 'keep_guest_progress', 'cancel'].includes(mergeStrategy)) {
        const gProf = localStore.getUserProfile(ctx.user.id);
        const tProf = localStore.getUserProfile(existingTarget.id);
        return sendJson(res, 409, {
          ok: false,
          collision: true,
          error: 'An account already exists with this email. Select a safe merge strategy.',
          guestSummary: { name: ctx.user.name, xp: gProf?.xp || 0, totalPoints: gProf?.totalPoints || 0, level: gProf?.level || 1, achievements: localStore.getUserAchievements(ctx.user.id).length },
          targetSummary: { name: existingTarget.name, xp: tProf?.xp || 0, totalPoints: tProf?.totalPoints || 0, level: tProf?.level || 1, achievements: localStore.getUserAchievements(existingTarget.id).length },
          availableStrategies: ['merge_keep_target', 'keep_guest_progress', 'cancel'],
        });
      }

      if (mergeStrategy === 'cancel') {
        return sendJson(res, 200, { ok: true, cancelled: true, message: 'Linking cancelled. Both profiles untouched.' });
      }

      const merged = localStore.linkGuestToExistingUser(ctx.user.id, existingTarget.id, mergeStrategy);
      if (!merged.ok) return sendJson(res, 400, merged);
      localStore.deleteAllUserSessions(existingTarget.id);
      const nextToken = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(existingTarget.id, nextToken, expiresAt);
      syncUserProgressionToPostgres(merged.user, localStore.getUserProfile(existingTarget.id), localStore.getUserAchievements(existingTarget.id)).catch(() => {});
      return sendJson(
        res,
        200,
        { ok: true, linkedMode: mergeStrategy, message: 'Profiles safely merged and account linked!', user: getSessionContext({ headers: { cookie: `${COOKIE_NAME}=${nextToken}` } })?.user },
        { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/unlink-account' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const fullUser = localStore.findUserById(ctx.user.id);
      if (!fullUser || !fullUser.accountLinked || (!fullUser.passwordHash && !fullUser.email)) {
        return sendJson(res, 400, { ok: false, error: 'Profile is already operating in unlinked guest mode.' });
      }
      const body = await readJson(req);
      if (!await verifyUserPassword(fullUser, body?.password || '')) {
        return sendJson(res, 401, { ok: false, error: 'Current password verification required to unlink.' });
      }
      const rawRecovery = generateGuestRecoveryCode();
      const unlinked = localStore.unlinkAccount(ctx.user.id, hashToken(rawRecovery));
      const nextToken = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(ctx.user.id, nextToken, expiresAt);
      syncUserProgressionToPostgres(unlinked, localStore.getUserProfile(ctx.user.id), localStore.getUserAchievements(ctx.user.id)).catch(() => {});
      return sendJson(
        res,
        200,
        {
          ok: true,
          recoveryCode: rawRecovery,
          message: 'Email/password unlinked. Progression retained under your new guest recovery code.',
          user: getSessionContext({ headers: { cookie: `${COOKIE_NAME}=${nextToken}` } })?.user,
        },
        { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/sync' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const result = await syncUserProgressionToPostgres(
        localStore.findUserById(ctx.user.id),
        localStore.getUserProfile(ctx.user.id),
        localStore.getUserAchievements(ctx.user.id)
      );
      return sendJson(res, result.ok ? 200 : result.skipped ? 200 : 503, {
        ok: Boolean(result.ok),
        skipped: Boolean(result.skipped),
        syncStatus: getUserSyncStatus(ctx.user.id),
        ...(result.error ? { error: result.error } : {}),
      });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const ctx = await resolveAuthenticatedUser(req, res);
      if (!ctx) {
        if (urlObj.searchParams.get('optional') === '1') {
          return sendJson(res, 200, { ok: true, user: null, stats: null });
        }
        return sendJson(res, 401, { ok: false, error: 'Not signed in' });
      }
      const extraHeaders = ctx.refreshedCookies ? { 'Set-Cookie': ctx.refreshedCookies } : {};
      return sendJson(res, 200, {
        ok: true,
        user: ctx.user,
        stats: {
          profile: localStore.getUserProfile(ctx.user.id),
          achievements: localStore.getUserAchievements(ctx.user.id),
        },
      }, extraHeaders);
    }

    if (pathname === '/api/auth/google' && method === 'GET') {
      const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
      if (!clientId || !clientSecret) {
        res.writeHead(302, { Location: '/login?oauth_error=google_not_configured' });
        return res.end();
      }
      const state = randomBytes(24).toString('hex');
      const redirectUri = `${getAppBaseUrl()}/api/auth/google/callback`;
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('client_id', clientId);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('scope', 'openid email profile');
      authUrl.searchParams.set('state', state);
      res.writeHead(302, {
        'Set-Cookie': `qa_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`,
        Location: authUrl.toString(),
      });
      return res.end();
    }

    if (pathname === '/api/auth/google/callback' && method === 'GET') {
      const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
      const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
      const code = urlObj.searchParams.get('code') || '';
      const state = urlObj.searchParams.get('state') || '';
      const cookies = parseCookieHeader(req.headers.cookie);
      if (!clientId || !clientSecret || !code || !state || cookies.qa_oauth_state !== state) {
        res.writeHead(302, { Location: '/login?oauth_error=google_auth_failed' });
        return res.end();
      }
      try {
        const redirectUri = `${getAppBaseUrl()}/api/auth/google/callback`;
        const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
        });
        const tokenData = await tokenRes.json();
        if (!tokenRes.ok || !tokenData.access_token) throw new Error('token_exchange_failed');
        const userRes = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        const gUser = await userRes.json();
        if (!userRes.ok || !gUser.email) throw new Error('userinfo_failed');

        const email = String(gUser.email).trim().toLowerCase();
        let user = localStore.findUserByEmail(email);
        if (!user) {
          const baseName = String(gUser.name || email.split('@')[0]).trim().slice(0, 20) || 'Player';
          user = localStore.createUser({
            name: baseName,
            email,
            passwordHash: await hashPassword(randomBytes(24).toString('hex')),
            avatar: 'kaelen',
          });
        }
        user.emailVerified = Boolean(gUser.verified_email ?? true);
        user.accountLinked = true;
        localStore.save();
        await pgUpsertUser(user, localStore.getUserProfile(user.id));

        const token = generateToken();
        const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
        localStore.createSession(user.id, token, expiresAt);
        res.writeHead(302, {
          'Set-Cookie': [
            `qa_oauth_state=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
            setSessionCookieHeader(token, expiresAt, req),
          ],
          Location: '/profile',
        });
        return res.end();
      } catch (err) {
        logger.warn('google_oauth_callback_failed', { error: err?.message || String(err) });
        res.writeHead(302, { Location: '/login?oauth_error=google_auth_failed' });
        return res.end();
      }
    }

    if (pathname === '/api/auth/register' && method === 'POST') {
      const limit = checkRateLimit(`register:${clientIp}`, 20, 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many registration attempts. Try again later.');
      const body = await readJson(req);
      const parsed = registerSchema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid input' });
      const { email, password, name, avatar } = parsed.data;
      if (localStore.findUserByEmail(email)) {
        return sendJson(res, 409, { ok: false, error: 'An account with that email already exists. Please log in.' });
      }
      const user = localStore.createUser({ email, passwordHash: await hashPassword(password), name, role: 'user', avatar });
      const token = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(user.id, token, expiresAt);
      const setCookieHeader = setSessionCookieHeader(token, expiresAt, req);

      const rawVerifyToken = generateToken();
      localStore.createAuthToken({
        userId: user.id,
        type: 'email_verify',
        tokenHash: hashToken(rawVerifyToken),
        expiresAt: new Date(Date.now() + 24 * 3600_000),
      });
      await sendVerificationEmail(user.email, `${getAppBaseUrl()}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`, 24);
      localStore.recordAnalyticsEvent({ event: 'registration', role: user.role });

      return sendJson(
        res,
        200,
        {
          ok: true,
          user: { id: user.id, email: user.email, name: user.name, role: user.role, avatar: user.avatar, emailVerified: false, onboardingCompleted: false },
        },
        { 'Set-Cookie': setCookieHeader }
      );
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const limit = checkRateLimit(`login:${clientIp}`, 60, 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many login attempts from this network. Try again later.');
      const body = await readJson(req);
      const parsed = loginSchema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid credentials' });
      const { email, password } = parsed.data;
      const lockout = checkLoginLockout(email);
      if (lockout.locked) {
        return sendJson(res, 429, { ok: false, error: `Account locked due to repeated failures. Retry in ${lockout.retryAfterSeconds}s.`, retryAfterSeconds: lockout.retryAfterSeconds }, { 'Retry-After': String(lockout.retryAfterSeconds) });
      }
      const user = localStore.findUserByEmail(email);
      if (!user || (!user.passwordHash && !isSupabaseAuthConfigured())) {
        recordLoginFailure(email);
        logger.warn('authentication_failed', { reason: 'unknown_account' });
        return sendJson(res, 401, { ok: false, error: 'Invalid email or password' });
      }
      if (user.suspendedAt) {
        return sendJson(res, 403, { ok: false, error: 'This account is currently suspended.' });
      }
      if (user.passwordHash && !await verifyPassword(password, user.passwordHash)) {
        const failure = recordLoginFailure(email);
        localStore.recordErrorLog({ level: 'warn', source: 'auth_login', message: 'Failed login attempt (invalid password)', correlationId, path: pathname });
        if (failure.locked) {
          return sendJson(res, 429, { ok: false, error: `Too many failed login attempts. Try again in ${failure.retryAfterSeconds}s.`, retryAfterSeconds: failure.retryAfterSeconds }, { 'Retry-After': String(failure.retryAfterSeconds) });
        }
        return sendJson(res, 401, { ok: false, error: 'Invalid email or password' });
      }
      clearLoginFailures(email);
      if (isSupabaseAuthConfigured()) {
        const anon = createAnonSupabaseClient();
        const admin = createAdminSupabaseClient();
        let sbSession = null;
        let sbUser = null;
        let sbAuthError = null;
        try {
          const { data: sbData, error: sbErr } = await anon.auth.signInWithPassword({ email, password });
          if (sbData?.session && sbData?.user) {
            sbSession = sbData.session;
            sbUser = sbData.user;
          } else if (sbErr) {
            sbAuthError = sbErr;
          }
        } catch (err) {
          sbAuthError = err;
        }
        if (!sbSession && admin && user.passwordHash) {
          const { data: created } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
          if (created?.user) {
            const { data: signedIn } = await anon.auth.signInWithPassword({ email, password });
            sbSession = signedIn?.session || null;
            sbUser = signedIn?.user || created.user;
          }
        }
        if (!sbSession && !user.passwordHash) {
          const status = sbAuthError?.status;
          if (status && status >= 500) {
            return sendJson(res, 503, { ok: false, error: 'Authentication service temporarily unavailable. Please try again.' });
          }
          recordLoginFailure(email);
          return sendJson(res, 401, { ok: false, error: 'Invalid email or password' });
        }
        if (sbSession && sbUser) {
          await upsertAuthIdentityMapping({
            appUserId: user.id,
            supabaseAuthId: sbUser.id,
            email,
            provider: 'email',
            migrationStatus: 'migrated',
          });
          if (!user.analyticsOptOut) localStore.recordAnalyticsEvent({ event: 'login', role: user.role });
          const legacyTok = generateToken();
          const legacyExp = new Date(Date.now() + SESSION_DURATION_MS);
          localStore.createSession(user.id, legacyTok, legacyExp);
          return sendJson(
            res,
            200,
            { ok: true, user: { id: user.id, email: user.email, name: user.name, role: user.role, avatar: user.avatar, emailVerified: Boolean(user.emailVerified), onboardingCompleted: Boolean(user.onboardingCompleted) } },
            { 'Set-Cookie': [...buildSupabaseSessionCookies(sbSession, isSecureRequest(req)), setSessionCookieHeader(legacyTok, legacyExp, req)] }
          );
        }
      }

      const token = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(user.id, token, expiresAt);
      if (!user.analyticsOptOut) localStore.recordAnalyticsEvent({ event: 'login', role: user.role });

      return sendJson(
        res,
        200,
        { ok: true, user: { id: user.id, email: user.email, name: user.name, role: user.role, avatar: user.avatar, emailVerified: Boolean(user.emailVerified), onboardingCompleted: Boolean(user.onboardingCompleted) } },
        { 'Set-Cookie': setSessionCookieHeader(token, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (ctx) localStore.deleteSession(ctx.token);
      const cookies = [clearSessionCookieHeader(req), ...clearSupabaseSessionCookies(isSecureRequest(req))];
      return sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookies });
    }

    if (pathname === '/api/auth/forgot-password' && method === 'POST') {
      const ipLimit = checkRateLimit(`forgot-ip:${clientIp}`, 8, 15 * 60_000);
      if (!ipLimit.allowed) return sendRateLimit(res, ipLimit, 'Too many reset requests. Try again later.');
      const body = await readJson(req);
      const parsed = forgotSchema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Valid email required' });
      const email = parsed.data.email.toLowerCase();
      const acctLimit = checkRateLimit(`forgot-acct:${email}`, 3, 15 * 60_000);
      if (!acctLimit.allowed) return sendRateLimit(res, acctLimit, 'Too many reset requests for this address.');
      const user = localStore.findUserByEmail(email);
      if (user && !user.suspendedAt) {
        const rawToken = generateToken();
        localStore.createAuthToken({ userId: user.id, type: 'password_reset', tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + 15 * 60_000) });
        await sendPasswordResetEmail(user.email, `${getAppBaseUrl()}/reset-password?token=${encodeURIComponent(rawToken)}`, 15);
        localStore.logAudit(user.id, 'password_reset_requested', 'user', user.id);
      }
      return sendJson(res, 200, { ok: true, message: 'If an account matches that email address, a password reset link has been sent.' });
    }

    if (pathname === '/api/auth/reset-password' && method === 'POST') {
      const limit = checkRateLimit(`reset-pw:${clientIp}`, 10, 15 * 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many password reset attempts.');
      const body = await readJson(req);
      const parsed = resetSchema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid reset payload.' });
      const consumed = localStore.consumeAuthToken('password_reset', hashToken(parsed.data.token));
      if (!consumed) return sendJson(res, 400, { ok: false, error: 'This reset link is invalid or has expired.' });
      localStore.updateUserPassword(consumed.userId, await hashPassword(parsed.data.password));
      localStore.deleteAllUserSessions(consumed.userId);
      localStore.logAudit(consumed.userId, 'password_reset_completed', 'user', consumed.userId);
      return sendJson(res, 200, { ok: true, message: 'Your password has been updated and previous sessions were signed out.' });
    }

    if (pathname === '/api/auth/verify-email' && method === 'POST') {
      const limit = checkRateLimit(`verify-email:${clientIp}`, 15, 15 * 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Too many verification attempts.');
      const body = await readJson(req);
      const token = String(body?.token || '').trim();
      if (token.length < 16) return sendJson(res, 400, { ok: false, error: 'Invalid or missing verification token.' });
      const consumed = localStore.consumeAuthToken('email_verify', hashToken(token));
      if (!consumed) return sendJson(res, 400, { ok: false, error: 'Verification link is invalid or expired.' });
      localStore.markEmailVerified(consumed.userId);
      localStore.logAudit(consumed.userId, 'email_verified', 'user', consumed.userId);
      return sendJson(res, 200, { ok: true, message: 'Email address verified successfully.' });
    }

    if (pathname === '/api/auth/resend-verification' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Sign in required.' });
      if (ctx.user.emailVerified) return sendJson(res, 200, { ok: true, message: 'Email address is already verified.' });
      const cooldown = checkRateLimit(`resend-verify:${ctx.user.id}`, 1, 60_000);
      if (!cooldown.allowed) return sendRateLimit(res, cooldown, `Please wait ${cooldown.retryAfterSeconds}s before resending.`);
      const rawToken = generateToken();
      localStore.createAuthToken({ userId: ctx.user.id, type: 'email_verify', tokenHash: hashToken(rawToken), expiresAt: new Date(Date.now() + 24 * 3600_000) });
      await sendVerificationEmail(ctx.user.email, `${getAppBaseUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`, 24);
      return sendJson(res, 200, { ok: true, message: 'A new verification email has been sent.' });
    }

    if (pathname === '/api/auth/sessions') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      if (method === 'GET') return sendJson(res, 200, { ok: true, sessions: localStore.listUserSessions(ctx.user.id) });
      if (method === 'DELETE') {
        if (urlObj.searchParams.get('all') === '1') {
          localStore.deleteAllUserSessions(ctx.user.id);
          return sendJson(res, 200, { ok: true, revokedAll: true }, { 'Set-Cookie': clearSessionCookieHeader(req) });
        }
        const id = urlObj.searchParams.get('id')?.trim();
        if (!id) return sendJson(res, 400, { ok: false, error: 'Session id required.' });
        const removed = localStore.revokeUserSessionById(ctx.user.id, id);
        return removed ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { ok: false, error: 'Session not found.' });
      }
    }

    if (pathname === '/api/auth/profile' && method === 'PATCH') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const schema = z.object({
        name: z.string().trim().min(2).max(60).optional(),
        nickname: z.string().trim().min(2).max(30).optional(),
        avatar: z.string().trim().min(1).max(32).optional(),
        onboardingCompleted: z.boolean().optional(),
        analyticsOptOut: z.boolean().optional(),
        region: z.string().trim().max(30).optional(),
        locale: z.enum(['en', 'hi', 'es']).optional(),
        preferences: z.object({ reducedMotion: z.boolean().optional(), lowBandwidth: z.boolean().optional(), soundPack: z.string().max(30).optional() }).optional(),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
      const updated = localStore.updateUserProfile(ctx.user.id, parsed.data);
      syncUserProgressionToPostgres(updated, localStore.getUserProfile(ctx.user.id), localStore.getUserAchievements(ctx.user.id)).catch(() => {});
      if (parsed.data.onboardingCompleted && !updated.analyticsOptOut) localStore.recordAnalyticsEvent({ event: 'onboarding_completed', role: updated.role });
      return sendJson(res, 200, {
        ok: true,
        user: (await resolveAuthenticatedUser(req, res))?.user || { id: updated.id, nickname: updated.nickname || updated.name, name: updated.name, avatar: updated.avatar, onboardingCompleted: Boolean(updated.onboardingCompleted), analyticsOptOut: Boolean(updated.analyticsOptOut) },
      });
    }

    if (pathname === '/api/auth/change-password' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const schema = z.object({
        currentPassword: z.string().min(1, 'Current password required'),
        newPassword: z
          .string()
          .min(10, 'New password must be at least 10 characters')
          .regex(/[A-Z]/, 'Password must include an uppercase letter')
          .regex(/[a-z]/, 'Password must include a lowercase letter')
          .regex(/[0-9]/, 'Password must include a number'),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid password input.' });
      const fullUser = localStore.findUserById(ctx.user.id);
      if (!fullUser || !await verifyUserPassword(fullUser, parsed.data.currentPassword)) {
        return sendJson(res, 401, { ok: false, error: 'Current password is incorrect.' });
      }
      localStore.updateUserPassword(ctx.user.id, await hashPassword(parsed.data.newPassword));
      localStore.deleteAllUserSessions(ctx.user.id);
      const nextToken = generateToken();
      const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
      localStore.createSession(ctx.user.id, nextToken, expiresAt);
      localStore.logAudit(ctx.user.id, 'password_changed_session_rotated', 'user', ctx.user.id);
      return sendJson(
        res,
        200,
        { ok: true, message: 'Password updated and session rotated.' },
        { 'Set-Cookie': setSessionCookieHeader(nextToken, expiresAt, req) }
      );
    }

    if (pathname === '/api/auth/delete' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const fullUser = localStore.findUserById(ctx.user.id);
      if (!fullUser) return sendJson(res, 404, { ok: false, error: 'Account not found.' });
      if (body?.confirmation !== 'DELETE') {
        return sendJson(res, 400, { ok: false, error: 'Type DELETE to confirm.' });
      }
      if (fullUser.passwordHash || (!fullUser.isGuest && isSupabaseAuthConfigured() && fullUser.email)) {
        if (!await verifyUserPassword(fullUser, body?.password || '')) {
          return sendJson(res, 401, { ok: false, error: 'Incorrect password.' });
        }
      }
      localStore.deleteAllUserSessions(ctx.user.id);
      localStore.deleteUser(ctx.user.id);
      localStore.logAudit(null, 'account_deleted', 'user', ctx.user.id);
      return sendJson(
        res,
        200,
        { ok: true, message: 'Account permanently deleted.' },
        { 'Set-Cookie': [clearSessionCookieHeader(req), ...clearSupabaseSessionCookies(isSecureRequest(req))] }
      );
    }

    // --- QUIZZES ---
    if (pathname === '/api/quizzes/public' && method === 'GET') {
      const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit') || 20)));
      const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
      const subject = urlObj.searchParams.get('subject') || undefined;
      const category = urlObj.searchParams.get('category') || undefined;
      const search = urlObj.searchParams.get('search') || undefined;
      const includeStarters = urlObj.searchParams.get('includeStarters') === '1';

      let all = localStore.getPublicQuizzes({ subject, category, search });
      if (includeStarters) {
        const sTerm = search ? search.toLowerCase() : '';
        const filteredStarters = STARTER_QUIZZES.filter((q) => {
          if (subject && subject !== 'All' && subject !== 'All games' && q.subject.toLowerCase() !== subject.toLowerCase()) return false;
          if (category && q.categoryId.toLowerCase() !== category.toLowerCase()) return false;
          if (sTerm && !`${q.title} ${q.description} ${q.subject} ${q.creatorName}`.toLowerCase().includes(sTerm)) return false;
          return true;
        });
        const seen = new Set(all.map((q) => q.id));
        all = [...all, ...filteredStarters.filter((q) => !seen.has(q.id))];
      }
      const total = all.length;
      const paged = all.slice((page - 1) * limit, page * limit);
      return sendJson(res, 200, { ok: true, quizzes: paged, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
    }

    if (pathname === '/api/quizzes') {
      if (method === 'GET') {
        const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit') || 20)));
        const page = Math.max(1, Number(urlObj.searchParams.get('page') || 1));
        if (urlObj.searchParams.get('scope') === 'public') {
          const all = localStore.getPublicQuizzes({
            subject: urlObj.searchParams.get('subject') || undefined,
            category: urlObj.searchParams.get('category') || undefined,
            search: urlObj.searchParams.get('search') || undefined,
          });
          const total = all.length;
          const paged = all.slice((page - 1) * limit, page * limit);
          return sendJson(res, 200, { ok: true, quizzes: paged, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
        }
        const ctx = (await resolveAuthenticatedUser(req, res));
        if (!ctx) return sendJson(res, 200, { ok: true, quizzes: [], pagination: { page: 1, limit, total: 0, totalPages: 0 } });
        const creatorId = ctx.user.role === 'admin' && urlObj.searchParams.get('all') === '1' ? undefined : ctx.user.id;
        const creatorEmail = creatorId ? (ctx.user.email || undefined) : undefined;
        const all = localStore.getQuizzes({
          subject: urlObj.searchParams.get('subject') || undefined,
          category: urlObj.searchParams.get('category') || undefined,
          search: urlObj.searchParams.get('search') || undefined,
          creatorId,
          creatorEmail,
          includeArchived: urlObj.searchParams.get('archived') === '1',
        });
        const total = all.length;
        const paged = all.slice((page - 1) * limit, page * limit);
        return sendJson(res, 200, { ok: true, quizzes: paged, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
      }
      if (method === 'POST') {
        const ctx = (await resolveAuthenticatedUser(req, res));
        if (!ctx) return sendJson(res, 401, { ok: false, error: 'Authentication required: Log in to save quizzes.' });
        if (process.env.REQUIRE_EMAIL_VERIFICATION === 'true' && !ctx.user.emailVerified) {
          return sendJson(res, 403, { ok: false, error: 'Please verify your email before authoring quizzes.' });
        }
        const limit = checkRateLimit(`quiz-create:${ctx.user.id}`, 30, 60_000);
        if (!limit.allowed) return sendRateLimit(res, limit, 'Quiz creation rate limit exceeded.');
        const body = await readJson(req);
        const parsed = quizSaveSchema.safeParse(body);
        if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid quiz payload.' });
        const data = parsed.data;
        if (data.questions.some((q) => {
          const t = q.type || 'mcq';
          if (t === 'mcq' || t === 'poll' || t === 'ordering') {
            if (!Array.isArray(q.options) || q.options.length < 2) return true;
          }
          if (t === 'mcq') {
            if (q.correctIndex >= q.options.length) return true;
            if (Array.isArray(q.correctIndices) && q.correctIndices.some((i) => i < 0 || i >= q.options.length)) return true;
          }
          return false;
        })) {
          return sendJson(res, 400, { ok: false, error: 'Each MCQ/Poll/Ordering question needs at least 2 options and valid correct choices.' });
        }
        if (data.id) {
          const existing = localStore.getQuizById(data.id);
          const ownerEmailMatch = Boolean(ctx.user.email && existing?.creatorEmail && ctx.user.email.toLowerCase() === existing.creatorEmail.toLowerCase());
          if (existing && existing.creatorId !== ctx.user.id && !ownerEmailMatch && ctx.user.role !== 'admin') {
            return sendJson(res, 403, { ok: false, error: 'Unauthorized: You can only modify quizzes you created.' });
          }
        }
        const saved = localStore.saveQuiz({
          ...data,
          creatorId: ctx.user.id,
          creatorEmail: ctx.user.email || null,
          creatorName: ctx.user.name || 'Arena Host',
        });
        await pgUpsertQuiz(saved);
        localStore.logAudit(ctx.user.id, 'quiz_created', 'quiz', saved?.id || 'unknown', { title: data.title });
        if (!ctx.user.analyticsOptOut) localStore.recordAnalyticsEvent({ event: 'quiz_created', role: ctx.user.role });
        return sendJson(res, 200, { ok: true, quiz: saved });
      }
    }

    /* ==================== SELF-PACED CHALLENGES / HOMEWORK ==================== */
    if (pathname === '/api/challenges' && method === 'GET') {
      const ctx = await resolveAuthenticatedUser(req, res);
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
      return sendJson(res, 200, { ok: true, challenges: localStore.listChallengesByCreator(ctx.user.id) });
    }
    if (pathname === '/api/challenges' && method === 'POST') {
      const ctx = await resolveAuthenticatedUser(req, res);
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
      const body = await readJson(req);
      const quizId = String(body?.quizId || '').trim();
      const quiz = localStore.getQuizById(quizId);
      if (!quiz) return sendJson(res, 404, { ok: false, error: 'Quiz not found.' });
      if (quiz.creatorId !== ctx.user.id && ctx.user.role !== 'admin') {
        return sendJson(res, 403, { ok: false, error: 'Unauthorized: You can only assign quizzes you created.' });
      }
      const deadlineAt = body?.deadlineAt ? new Date(body.deadlineAt).toISOString() : null;
      const ch = localStore.createChallenge({
        quiz,
        title: body?.title || quiz.title,
        creatorId: ctx.user.id,
        creatorName: ctx.user.name || 'Host',
        deadlineAt: deadlineAt && deadlineAt !== 'Invalid Date' ? deadlineAt : null,
        allowLate: Boolean(body?.allowLate),
      });
      return sendJson(res, 200, {
        ok: true,
        challenge: {
          id: ch.id,
          code: ch.code,
          title: ch.title,
          deadlineAt: ch.deadlineAt,
          allowLate: ch.allowLate,
          sharePath: `/challenge/${ch.code}`,
        },
      });
    }
    const chMatch = pathname.match(/^\/api\/challenges\/(\d{4})(\/submit|\/results)?$/);
    if (chMatch) {
      const chCode = chMatch[1];
      const sub = chMatch[2] || '';
      const ch = localStore.getChallengeByCode(chCode);
      if (!ch) return sendJson(res, 404, { ok: false, error: 'Challenge not found.' });
      const expired = ch.deadlineAt ? Date.now() > new Date(ch.deadlineAt).getTime() : false;

      if (!sub && method === 'GET') {
        return sendJson(res, 200, {
          ok: true,
          challenge: {
            code: ch.code,
            title: ch.title,
            creatorName: ch.creatorName,
            deadlineAt: ch.deadlineAt,
            allowLate: ch.allowLate,
            expired,
            questionCount: (ch.questions || []).length,
            questions: (ch.questions || []).map((q) => ({
              id: q.id,
              type: q.type || 'mcq',
              prompt: q.prompt,
              options: q.options || [],
              timeLimit: q.timeLimit || 20,
              mediaType: q.mediaType || 'none',
              mediaUrl: q.mediaUrl || '',
              ...(q.type === 'slider' ? { sliderMin: q.sliderMin ?? 0, sliderMax: q.sliderMax ?? 100 } : {}),
            })),
          },
        });
      }
      if (sub === '/submit' && method === 'POST') {
        if (expired && !ch.allowLate) {
          return sendJson(res, 400, { ok: false, error: 'This homework challenge deadline has passed.' });
        }
        const body = await readJson(req);
        const nickCheck = sanitizeNickname(body?.studentName || '');
        if (!nickCheck.ok) return sendJson(res, 400, { ok: false, error: nickCheck.error });
        const rawAnswers = Array.isArray(body?.answers) ? body.answers : [];
        let totalCorrect = 0;
        let totalGraded = 0;
        let totalScore = 0;
        const details = (ch.questions || []).map((q) => {
          const ans = rawAnswers.find((a) => a && a.questionId === q.id) || {};
          const g = gradeQuestionAnswer(q, ans);
          if (!g.isSurvey) {
            totalGraded += 1;
            if (g.isCorrect) {
              totalCorrect += 1;
              totalScore += 100;
            }
          }
          return {
            questionId: q.id,
            prompt: q.prompt,
            type: q.type || 'mcq',
            isCorrect: g.isCorrect,
            isSurvey: g.isSurvey,
            responseLabel: g.responseLabel,
            explanation: q.explanation || '',
            correctIndex: q.correctIndex ?? 0,
            correctIndices: Array.isArray(q.correctIndices) ? q.correctIndices : [q.correctIndex ?? 0],
            ...(q.type === 'type_answer' ? { acceptedAnswers: q.acceptedAnswers || [] } : {}),
            ...(q.type === 'slider' ? { sliderCorrect: q.sliderCorrect ?? 50 } : {}),
          };
        });
        const entry = localStore.recordChallengeAttempt(chCode, {
          studentName: nickCheck.nickname,
          late: expired,
          score: totalScore,
          correct: totalCorrect,
          totalGraded,
          accuracyPct: totalGraded ? Math.round((totalCorrect / totalGraded) * 100) : 0,
          details,
        });
        return sendJson(res, 200, { ok: true, result: entry });
      }
      if (sub === '/results' && method === 'GET') {
        const ctx = await resolveAuthenticatedUser(req, res);
        if (!ctx) return sendJson(res, 401, { ok: false, error: 'Authentication required.' });
        if (ch.creatorId !== ctx.user.id && ctx.user.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Unauthorized: Only the teacher can view challenge results.' });
        }
        const questions = (ch.questions || []).map((q, idx) => {
          const answered = (ch.attempts || []).length;
          const correct = (ch.attempts || []).filter((a) => a.details?.find((d) => d.questionId === q.id)?.isCorrect).length;
          return {
            number: idx + 1,
            id: q.id,
            prompt: q.prompt,
            type: q.type || 'mcq',
            answered,
            correct,
            correctPct: answered ? Math.round((correct / answered) * 100) : 0,
          };
        });
        return sendJson(res, 200, {
          ok: true,
          challenge: { code: ch.code, title: ch.title, deadlineAt: ch.deadlineAt, attempts: ch.attempts || [], questions },
        });
      }
    }

    if (pathname === '/api/quizzes/import' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Authentication required' });
      const body = await readJson(req);
      const schema = z.object({
        title: z.string().trim().min(2).max(180),
        subject: z.string().trim().min(1).max(80).default('General'),
        difficulty: z.enum(['Easy', 'Medium', 'Hard']).default('Medium'),
        csvText: z.string().min(10).max(2_000_000),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return sendJson(res, 400, { ok: false, error: 'Provide title, subject, and CSV contents.' });
      const records = parseCsvRecords(parsed.data.csvText.replace(/^\uFEFF/, ''));
      if (records.length < 2 || records.length > 501) return sendJson(res, 400, { ok: false, error: 'CSV requires header + 1 to 500 questions.' });
      const headers = records[0].map((h) => h.toLowerCase());
      const questions = records.slice(1).map((cells) => {
        const idx = (k) => headers.indexOf(k);
        const options = ['option1', 'option2', 'option3', 'option4'].map((k) => (idx(k) >= 0 ? cells[idx(k)] : '')).filter(Boolean);
        const rawMulti = idx('correctindices') >= 0 ? String(cells[idx('correctindices')] || '').trim() : '';
        const parsedMulti = rawMulti
          ? [...new Set(rawMulti.split(/[;|, ]+/).map((n) => Number(n.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n < options.length))]
          : [];
        const rawSingle = Number(cells[idx('correctindex')]);
        const correctIndices = parsedMulti.length > 0
          ? parsedMulti.sort((a, b) => a - b)
          : (Number.isInteger(rawSingle) && rawSingle >= 0 && rawSingle < options.length ? [rawSingle] : []);
        const correctIndex = correctIndices[0];
        const prompt = cells[idx('prompt')] || '';
        const imageIdx = idx('mediaurl') >= 0 ? idx('mediaurl') : idx('image');
        const mediaUrl = imageIdx >= 0 ? String(cells[imageIdx] || '').trim() : '';
        if (!prompt || options.length < 2 || !Number.isInteger(correctIndex)) return null;
        const rawTl = idx('timelimit') >= 0 ? Number(cells[idx('timelimit')]) : 20;
        const timeLimit = Number.isFinite(rawTl) ? Math.max(5, Math.min(120, Math.round(rawTl))) : 20;
        const rawHints = idx('hints') >= 0 ? String(cells[idx('hints')] || '').trim() : '';
        const hints = rawHints ? rawHints.split(/\s*\|\s*|\s*;\s*/).filter(Boolean).slice(0, 3) : [];
        return {
          prompt,
          options,
          correctIndex,
          correctIndices,
          explanation: idx('explanation') >= 0 ? cells[idx('explanation')] || '' : '',
          hints,
          timeLimit,
          ...(mediaUrl ? { mediaType: 'image', mediaUrl } : {}),
        };
      }).filter(Boolean);
      if (questions.length === 0) return sendJson(res, 400, { ok: false, error: 'No valid questions found in CSV.' });
      const quiz = localStore.saveQuiz({ ...parsed.data, creatorId: ctx.user.id, creatorName: ctx.user.name, questions });
      return sendJson(res, 201, { ok: true, quiz, importedQuestions: questions.length });
    }

    const quizExportMatch = pathname.match(/^\/api\/quizzes\/([^/]+)\/export$/);
    if (quizExportMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const qid = decodeURIComponent(quizExportMatch[1]);
      const quiz = localStore.getQuizById(qid);
      if (!quiz) return sendJson(res, 404, { ok: false, error: 'Quiz not found' });
      if (quiz.creatorId !== ctx.user.id && ctx.user.role !== 'admin') {
        return sendJson(res, 403, { ok: false, error: 'Unauthorized: You can only export quizzes you created.' });
      }
      const rows = [
        ['prompt', 'option1', 'option2', 'option3', 'option4', 'correctIndex', 'correctIndices', 'mediaUrl', 'explanation', 'hints', 'timeLimit'],
        ...(quiz.questions || []).map((q) => [
          q.prompt,
          q.options[0] || '',
          q.options[1] || '',
          q.options[2] || '',
          q.options[3] || '',
          q.correctIndex,
          (Array.isArray(q.correctIndices) && q.correctIndices.length ? q.correctIndices : [q.correctIndex]).join(';'),
          q.mediaUrl || '',
          q.explanation || '',
          (q.hints || []).join('|'),
          q.timeLimit || 20,
        ]),
      ];
      const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n') + '\n';
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="quiz-${qid}.csv"`,
      });
      return res.end(csv);
    }

    const quizVersionsMatch = pathname.match(/^\/api\/quizzes\/([^/]+)\/versions$/);
    if (quizVersionsMatch) {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const quizId = decodeURIComponent(quizVersionsMatch[1]);
      if (method === 'GET') {
        const resV = localStore.getQuizVersions(quizId, ctx.user.id);
        return resV.ok ? sendJson(res, 200, resV) : sendJson(res, 403, resV);
      }
      if (method === 'POST') {
        const resS = localStore.getOrCreateShareToken(quizId, ctx.user.id);
        return resS.ok ? sendJson(res, 200, resS) : sendJson(res, 403, resS);
      }
    }

    const quizByIdMatch = pathname.match(/^\/api\/quizzes\/([^/]+)$/);
    if (quizByIdMatch) {
      const quizId = decodeURIComponent(quizByIdMatch[1]);
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (method === 'GET') {
        const starter = getStarterQuizById(quizId);
        if (starter) return sendJson(res, 200, { ok: true, quiz: starter });

        const quiz = localStore.getQuizById(quizId);
        if (!quiz) return sendJson(res, 404, { ok: false, error: 'Quiz not found' });
        const emailMatch = Boolean(ctx?.user?.email && quiz.creatorEmail && ctx.user.email.toLowerCase() === quiz.creatorEmail.toLowerCase());
        const isOwner = Boolean(ctx && (quiz.creatorId === ctx.user.id || emailMatch || ctx.user.role === 'admin'));
        const isPublic = quiz.isPublished !== false && !quiz.isArchived;
        if (!isOwner && !isPublic) {
          return sendJson(res, 403, { ok: false, error: 'Unauthorized: You can only access quizzes you created.' });
        }
        if (isOwner) return sendJson(res, 200, { ok: true, quiz });
        const { creatorEmail: _email, shareToken: _tok, ...safeQuiz } = quiz;
        return sendJson(res, 200, { ok: true, quiz: safeQuiz });
      }
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      if (method === 'POST') {
        const dup = localStore.duplicateQuiz(quizId, ctx.user.id);
        return dup.ok ? sendJson(res, 200, dup) : sendJson(res, 403, dup);
      }
      if (method === 'PATCH') {
        const rawBody = await readJson(req);
        if (!rawBody || Object.keys(rawBody).length === 0) {
          const arch = localStore.archiveQuiz(quizId, ctx.user.id);
          return arch.ok ? sendJson(res, 200, arch) : sendJson(res, arch.error === 'Quiz not found' ? 404 : 403, arch);
        }
        const parsed = quizPatchSchema.safeParse(rawBody);
        if (!parsed.success) {
          return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid quiz update payload.' });
        }
        const patchRes = localStore.patchQuiz(quizId, ctx.user.id, parsed.data);
        if (!patchRes.ok) {
          return sendJson(res, patchRes.status || 403, { ok: false, error: patchRes.error });
        }
        await pgUpsertQuiz(patchRes.quiz);
        return sendJson(res, 200, { ok: true, quiz: patchRes.quiz, isArchived: patchRes.isArchived });
      }
      if (method === 'DELETE') {
        const del = localStore.deleteQuiz(quizId, ctx.user.id);
        return del.ok ? sendJson(res, 200, del) : sendJson(res, 403, del);
      }
      if (method === 'PUT') {
        const existing = localStore.getQuizById(quizId);
        if (!existing) return sendJson(res, 404, { ok: false, error: 'Quiz not found' });
        const emailMatch = Boolean(ctx.user.email && existing.creatorEmail && ctx.user.email.toLowerCase() === existing.creatorEmail.toLowerCase());
        if (existing.creatorId !== ctx.user.id && !emailMatch && ctx.user.role !== 'admin') {
          return sendJson(res, 403, { ok: false, error: 'Unauthorized' });
        }
        const body = await readJson(req);
        const parsed = quizSaveSchema.safeParse(body);
        if (!parsed.success) return sendJson(res, 400, { ok: false, error: parsed.error.issues[0]?.message || 'Invalid quiz' });
        const saved = localStore.saveQuiz({
          ...parsed.data,
          id: quizId,
          creatorId: existing.creatorId,
          creatorEmail: existing.creatorEmail || ctx.user.email || null,
          creatorName: existing.creatorName || ctx.user.name || 'Arena Host',
        });
        await pgUpsertQuiz(saved);
        return sendJson(res, 200, { ok: true, quiz: saved });
      }
    }

    // --- QUALITY ANALYZER (LOCAL DETERMINISTIC) ---
    if (pathname === '/api/ai/analyze' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const qs = Array.isArray(body?.questions) ? body.questions : [];
      if (qs.length === 0) return sendJson(res, 400, { ok: false, error: 'Provide questions to analyze.' });
      const seen = new Map();
      const duplicates = [];
      const warnings = [];
      qs.forEach((q, idx) => {
        const norm = String(q.prompt || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (norm) {
          if (seen.has(norm)) duplicates.push({ questionNumber: idx + 1, matchesQuestion: seen.get(norm) });
          else seen.set(norm, idx + 1);
        }
        if (norm.length < 8) warnings.push({ questionNumber: idx + 1, issue: 'Prompt is very short.' });
        if (!String(q.explanation || '').trim()) warnings.push({ questionNumber: idx + 1, issue: 'Missing explanation.' });
      });
      return sendJson(res, 200, { ok: true, duplicates, warnings, totalAnalyzed: qs.length });
    }

    // --- HISTORY & LEADERBOARD ---
    if (pathname === '/api/history') {
      if (method === 'POST') {
        return sendJson(res, 405, { ok: false, error: 'Match history is recorded strictly by the authoritative game server.' });
      }
      if (method === 'GET') {
        const ctx = (await resolveAuthenticatedUser(req, res));
        if (!ctx) return sendJson(res, 401, { ok: false, error: 'Sign in required' });
        const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit') || 15)));
        return sendJson(res, 200, { ok: true, games: localStore.getGamesForUser(ctx.user.id, limit) });
      }
    }

    const histMatch = pathname.match(/^\/api\/history\/([^/]+)$/);
    if (histMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Please log in' });
      const details = localStore.getGameDetails(decodeURIComponent(histMatch[1]));
      if (!details) return sendJson(res, 404, { ok: false, error: 'Game not found' });
      const isHost = details.session.hostUserId === ctx.user.id;
      const participants = isHost ? details.participants : details.participants.filter((p) => p.userId === ctx.user.id);
      if (!isHost && participants.length === 0) return sendJson(res, 403, { ok: false, error: 'Access denied' });
      return sendJson(res, 200, { ok: true, session: details.session, participants });
    }

    if (pathname === '/api/leaderboard' && method === 'GET') {
      const limit = Math.min(50, Math.max(1, Number(urlObj.searchParams.get('limit') || 10)));
      const s = urlObj.searchParams.get('scope');
      const scope = s === 'weekly' || s === 'seasonal' ? s : 'all';
      const region = urlObj.searchParams.get('region') || 'global';
      return sendJson(res, 200, { ok: true, scope, region, leaderboard: localStore.getLeaderboardScoped(limit, { scope, region }) });
    }

    // --- ECOSYSTEM: CHALLENGES, SOCIAL, TOURNAMENTS ---
    if (pathname === '/api/challenges' && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Sign in required' });
      return sendJson(res, 200, { ok: true, challenges: localStore.getUserChallenges(ctx.user.id) });
    }

    if (pathname === '/api/social/friends') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      if (method === 'GET') return sendJson(res, 200, { ok: true, ...localStore.getSocialGraph(ctx.user.id) });
      const body = await readJson(req);
      if (method === 'POST') {
        const resF = localStore.sendFriendRequest(ctx.user.id, body?.target);
        return resF.ok ? sendJson(res, 201, resF) : sendJson(res, 400, resF);
      }
      if (method === 'PATCH') {
        const resU = localStore.updateFriendship(ctx.user.id, body?.friendshipId, body?.action);
        return resU.ok ? sendJson(res, 200, resU) : sendJson(res, 403, resU);
      }
    }

    if (pathname === '/api/social/clans' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      if (body?.action === 'join') {
        const r = localStore.joinClan(ctx.user, body?.inviteCode);
        return r.ok ? sendJson(res, 200, r) : sendJson(res, 404, r);
      }
      if (body?.action === 'leave') {
        const r = localStore.leaveClan(ctx.user.id, body?.clanId);
        if (r.ok) return sendJson(res, 200, r);
        return sendJson(res, r.forbidden ? 403 : 404, r);
      }
      if (!String(body?.name || '').trim() || !String(body?.tag || '').trim()) {
        return sendJson(res, 400, { ok: false, error: 'Clan name and tag required.' });
      }
      return sendJson(res, 201, localStore.createClan(ctx.user, body));
    }

    if (pathname === '/api/tournaments') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (method === 'GET') {
        return sendJson(res, 200, { ok: true, tournaments: localStore.listTournaments(ctx?.user?.id || null) });
      }
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Sign in required' });
      const body = await readJson(req);
      if (method === 'POST') {
        const resT = localStore.createTournament({ organizerId: ctx.user.id, organizerName: ctx.user.name, ...body });
        return resT.ok ? sendJson(res, 201, resT) : sendJson(res, 403, resT);
      }
      if (method === 'PATCH') {
        if (body?.action === 'join') {
          const r = localStore.joinTournament(body.tournamentIdOrCode, ctx.user);
          return r.ok ? sendJson(res, 200, r) : sendJson(res, 400, r);
        }
        if (body?.action === 'start') {
          const r = localStore.startTournament(body.tournamentId, ctx.user.id);
          return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
        }
        if (body?.action === 'record_winner') {
          const r = localStore.recordTournamentMatchWinner(body.tournamentId, body.matchId, body.winnerId, ctx.user.id);
          return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
        }
        if (body?.action === 'cancel') {
          const r = localStore.cancelTournament(body.tournamentId, ctx.user.id);
          return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
        }
        return sendJson(res, 400, { ok: false, error: 'Unsupported tournament action.' });
      }
    }

    // --- CLASSROOMS ---
    if (pathname === '/api/classrooms') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      if (method === 'GET') {
        const classes = localStore.getClassroomsForEducator(ctx.user.id).map((c) => ({
          ...c,
          memberCount: localStore.getClassroomMembers(c.id).length,
          assignments: localStore.getClassroomAssignments(c.id),
        }));
        const joinedIds = new Set(localStore.data.classroomMembers.filter((m) => m.studentId === ctx.user.id).map((m) => m.classroomId));
        const joinedClassrooms = localStore.data.classrooms
          .filter((c) => joinedIds.has(c.id))
          .map((c) => ({
            ...c,
            memberCount: localStore.getClassroomMembers(c.id).length,
            assignments: localStore.getClassroomAssignments(c.id),
          }));
        return sendJson(res, 200, { ok: true, classrooms: classes, joinedClassrooms });
      }
      if (method === 'POST') {
        const body = await readJson(req);
        if (!String(body?.name || '').trim()) return sendJson(res, 400, { ok: false, error: 'Classroom name required.' });
        const classroom = localStore.createClassroom({ educatorId: ctx.user.id, name: body.name.trim(), subject: String(body.subject || 'General').trim() });
        return sendJson(res, 201, { ok: true, classroom });
      }
    }

    const clsSingleMatch = pathname.match(/^\/api\/classrooms\/([^/]+)$/);
    if (clsSingleMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const cid = decodeURIComponent(clsSingleMatch[1]);
      const classroom = localStore.data.classrooms.find((c) => c.id === cid);
      if (!classroom || (classroom.educatorId !== ctx.user.id && ctx.user.role !== 'admin')) {
        return sendJson(res, 404, { ok: false, error: 'Classroom not found or unauthorized' });
      }
      return sendJson(res, 200, { ok: true, classroom, members: localStore.getClassroomMembers(cid) });
    }

    if (pathname === '/api/classrooms/join' && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const resJ = localStore.joinClassroom(ctx.user.id, body?.code);
      return resJ.ok ? sendJson(res, 200, resJ) : sendJson(res, 404, resJ);
    }

    const clsAnalyticsMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/analytics$/);
    if (clsAnalyticsMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const resA = localStore.getClassroomAnalytics(decodeURIComponent(clsAnalyticsMatch[1]), ctx.user.id);
      return resA.ok ? sendJson(res, 200, resA) : sendJson(res, 403, resA);
    }

    const clsExportMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/export$/);
    if (clsExportMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const cid = decodeURIComponent(clsExportMatch[1]);
      const resA = localStore.getClassroomAnalytics(cid, ctx.user.id);
      if (!resA.ok) return sendJson(res, 403, resA);
      const rows = [['Student', 'ID', 'Games Played', 'Average Score'], ...resA.memberMetrics.map((m) => [m.name, m.studentId, m.gamesPlayed, m.averageScore])];
      const csv = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\n') + '\n';
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="classroom-${cid}.csv"` });
      return res.end(csv);
    }

    const clsAssignMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/assignments$/);
    if (clsAssignMatch) {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const cid = decodeURIComponent(clsAssignMatch[1]);
      if (method === 'GET') {
        const r = localStore.getClassroomAssignments(cid, ctx.user.id);
        return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
      }
      if (method === 'POST') {
        const body = await readJson(req);
        const r = localStore.createClassroomAssignment({ classroomId: cid, quizId: body?.quizId, educatorId: ctx.user.id, dueAt: body?.dueAt });
        return r.ok ? sendJson(res, 201, r) : sendJson(res, 403, r);
      }
    }

    const clsAttemptMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/assignments\/([^/]+)\/attempt$/);
    if (clsAttemptMatch && method === 'POST') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const body = await readJson(req);
      const r = localStore.submitClassroomAssignmentAttempt({
        classroomId: decodeURIComponent(clsAttemptMatch[1]),
        assignmentId: decodeURIComponent(clsAttemptMatch[2]),
        studentId: ctx.user.id,
        answers: body?.answers,
      });
      return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
    }

    const clsAssignCloseMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/assignments\/([^/]+)$/);
    if (clsAssignCloseMatch && method === 'PATCH') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const r = localStore.closeClassroomAssignment(decodeURIComponent(clsAssignCloseMatch[2]), ctx.user.id);
      return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
    }

    const clsResultsMatch = pathname.match(/^\/api\/classrooms\/([^/]+)\/results$/);
    if (clsResultsMatch && method === 'GET') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      const r = localStore.getClassroomResults(decodeURIComponent(clsResultsMatch[1]), ctx.user.id);
      return r.ok ? sendJson(res, 200, r) : sendJson(res, 403, r);
    }

    // --- REPORTS, ANALYTICS, ERRORS, ADMIN ---
    if (pathname === '/api/reports') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (method === 'POST') {
        const limit = checkRateLimit(`report:${clientIp}`, 10, 60_000);
        if (!limit.allowed) return sendRateLimit(res, limit, 'Report submission rate limit exceeded.');
        const body = await readJson(req);
        const parsed = reportSchema.safeParse(body);
        if (!parsed.success) return sendJson(res, 400, { ok: false, error: 'Valid report reason required.' });
        const report = localStore.createReport({ reporterId: ctx?.user?.id, ...parsed.data });
        return sendJson(res, 201, { ok: true, report });
      }
      if (!ctx || !['admin', 'moderator'].includes(ctx.user.role)) return sendJson(res, 403, { ok: false, error: 'Forbidden' });
      if (method === 'GET') return sendJson(res, 200, { ok: true, reports: localStore.getReports(urlObj.searchParams.get('status') || undefined) });
      if (method === 'PUT') {
        const body = await readJson(req);
        const r = localStore.updateReportStatus(body?.reportId, body?.status);
        return r ? sendJson(res, 200, { ok: true, report: r }) : sendJson(res, 404, { ok: false, error: 'Not found' });
      }
    }

    if (pathname === '/api/analytics') {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (method === 'GET') {
        if (!ctx || ctx.user.role !== 'admin') return sendJson(res, 403, { ok: false, error: 'Forbidden' });
        return sendJson(res, 200, { ok: true, summary: localStore.getAnalyticsSummary() });
      }
      if (method === 'POST') {
        if (req.headers.dnt === '1' || ctx?.user?.analyticsOptOut) return sendJson(res, 200, { ok: true, skipped: true });
        const body = await readJson(req);
        if (body?.event) localStore.recordAnalyticsEvent({ event: String(body.event).slice(0, 60), mode: body.mode || null, role: ctx?.user?.role || 'guest' });
        return sendJson(res, 200, { ok: true });
      }
    }

    if (pathname === '/api/errors' && method === 'POST') {
      const limit = checkRateLimit(`error-ingest:${clientIp}`, 30, 60_000);
      if (!limit.allowed) return sendRateLimit(res, limit, 'Rate limit exceeded.');
      const body = await readJson(req);
      const rawMsg = String(body?.message || 'Client error').slice(0, 300);
      const safeMessage = /password|token|authorization|cookie|secret/i.test(rawMsg) ? 'Client error (sensitive content redacted)' : rawMsg;
      localStore.recordErrorLog({ level: 'error', source: String(body?.source || 'window_error').slice(0, 40), message: safeMessage, correlationId, path: body?.path || null });
      return sendJson(res, 200, { ok: true, correlationId });
    }

    if (pathname === '/api/admin/bootstrap' && method === 'POST') {
      const ip = getClientIp(req);
      const rl = checkRateLimit(`admin-bootstrap:${ip}`, 5, 15 * 60 * 1000);
      if (!rl.allowed) return sendJson(res, 429, { ok: false, error: 'Too many bootstrap attempts. Try again later.' });

      const expectedSecret = process.env.ADMIN_BOOTSTRAP_SECRET?.trim() || '';
      const isProd = process.env.NODE_ENV === 'production';
      if (isProd && expectedSecret.length < 16) {
        return sendJson(res, 503, { ok: false, error: 'Admin bootstrap is disabled in production (ADMIN_BOOTSTRAP_SECRET >= 16 chars required).' });
      }
      if (localStore.data.users.some((u) => u.role === 'admin')) {
        return sendJson(res, 409, { ok: false, error: 'Initial administrator already provisioned; bootstrap is permanently locked.' });
      }
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx) return sendJson(res, 401, { ok: false, error: 'Sign in first before claiming initial admin.' });

      if (expectedSecret.length >= 16) {
        const body = await readJson(req);
        const provided = String(body?.secret || '');
        const a = Buffer.from(provided);
        const b = Buffer.from(expectedSecret);
        if (a.length !== b.length || !timingSafeEqual(a, b)) {
          return sendJson(res, 403, { ok: false, error: 'Invalid bootstrap secret.' });
        }
      }
      const updated = localStore.updateUserRole(ctx.user.id, 'admin');
      localStore.recordAuditLog?.({ actorId: ctx.user.id, action: 'admin_bootstrap', targetId: ctx.user.id, details: 'Initial administrator provisioned' });
      return sendJson(res, 200, { ok: true, user: { id: updated.id, name: updated.name, email: updated.email, role: updated.role } });
    }

    if (pathname.startsWith('/api/admin/')) {
      const ctx = (await resolveAuthenticatedUser(req, res));
      if (!ctx || ctx.user.role !== 'admin') return sendJson(res, 403, { ok: false, error: 'Forbidden: Administrator access required.' });
      if (pathname === '/api/admin/users' && method === 'GET') {
        return sendJson(res, 200, { ok: true, users: localStore.getAllUsers(urlObj.searchParams.get('search') || '') });
      }
      if (pathname === '/api/admin/users' && method === 'PUT') {
        const body = await readJson(req);
        const updated = body?.suspended !== undefined
          ? localStore.updateUserSuspension(body.userId, Boolean(body.suspended), body.reason)
          : localStore.updateUserRole(body.userId, body.role);
        if (!updated) return sendJson(res, 404, { ok: false, error: 'User not found' });
        const safeUser = { id: updated.id, name: updated.name, email: updated.email, role: updated.role, suspendedAt: updated.suspendedAt || null };
        return sendJson(res, 200, { ok: true, user: safeUser });
      }
      if (pathname === '/api/admin/audit-logs' && method === 'GET') {
        const limit = Number(urlObj.searchParams.get('limit') || 25);
        return sendJson(res, 200, { ok: true, logs: localStore.getAuditLogs(limit) });
      }
      if (pathname === '/api/admin/backups' && method === 'GET') {
        return sendJson(res, 200, { ok: true, engine: 'local_persistent_store', backups: await listBackups() });
      }
      if (pathname === '/api/admin/backups' && method === 'POST') {
        const backup = await createDatabaseBackup(localStore, `manual:${ctx.user.id}`);
        localStore.logAudit(ctx.user.id, 'database_backup_created', 'database', backup.filename);
        return sendJson(res, 200, { ok: true, backup });
      }
      if (pathname === '/api/admin/backups/restore' && method === 'POST') {
        const body = await readJson(req);
        if (body?.confirmation !== 'RESTORE' || !body?.filename) return sendJson(res, 400, { ok: false, error: 'Filename and confirmation="RESTORE" required.' });
        const result = await restoreBackupFile(localStore, body.filename);
        localStore.logAudit(ctx.user.id, 'database_backup_restored', 'database', body.filename, result);
        return sendJson(res, 200, { ok: true, ...result });
      }
      if (pathname === '/api/admin/overview' && method === 'GET') {
        return sendJson(res, 200, { ok: true, ...localStore.getAdminOverview(), maintenanceMode: process.env.MAINTENANCE_MODE === 'true' });
      }
      if (pathname === '/api/admin/maintenance' && method === 'POST') {
        const body = await readJson(req);
        const enabled = Boolean(body?.enabled);
        process.env.MAINTENANCE_MODE = enabled ? 'true' : 'false';
        localStore.logAudit(ctx.user.id, 'maintenance_mode_toggled', 'system', 'server', { enabled });
        return sendJson(res, 200, { ok: true, maintenanceMode: enabled });
      }
      if (pathname === '/api/admin/diagnostics' && method === 'GET') {
        const antiCheat = getAntiCheatTelemetry(true);
        return sendJson(res, 200, {
          ok: true,
          environment: validateEnvironment(),
          telemetry: await getDatabaseResourceTelemetry(),
          capacity: getServerCapacityTelemetry({ antiCheat }),
          antiCheat,
          analytics: localStore.getAnalyticsSummary(),
          errors: localStore.getErrorLogs(50),
          backups: await listBackups(),
          intelligence: localStore.getProductIntelligence(),
        });
      }
    }

    return sendJson(res, 404, { ok: false, error: 'API endpoint not found.' });
  } catch (err) {
    logger.error('api_unhandled_error', { path: pathname, correlationId, error: err?.message || String(err) });
    return sendJson(res, 500, { ok: false, error: 'Unable to process the request. Please try again.' });
  }
}
