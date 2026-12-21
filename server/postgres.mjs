import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { getRuntimeDataDir, isServerlessRuntime, loadDotEnvIfPresent } from './env.mjs';
import { logger } from './logger.mjs';

loadDotEnvIfPresent();

const { Pool } = pg;

let sharedPool = null;
let lastDbError = null;
let dbErrorCount = 0;
const userSyncState = new Map();
const pendingSyncUserIds = new Set();

export function getUserSyncStatus(userId) {
  const configured = isPostgresConfigured();
  const entry = userId ? userSyncState.get(userId) : null;
  if (!configured) {
    return {
      configured: false,
      state: 'local_only',
      label: 'Saved locally (Supabase optional)',
      lastSyncedAt: null,
      lastError: null,
      pending: false,
      pendingTotal: pendingSyncUserIds.size,
    };
  }
  const state = entry?.state || (userId && pendingSyncUserIds.has(userId) ? 'pending_retry' : 'idle');
  return {
    configured: true,
    state,
    label: state === 'synced' ? 'Synced to Supabase Cloud' : state === 'pending_retry' ? 'Cloud sync pending — kept locally' : 'Ready to sync',
    lastSyncedAt: entry?.lastSyncedAt || null,
    lastError: entry?.lastError || null,
    pending: state === 'pending_retry',
    pendingTotal: pendingSyncUserIds.size,
  };
}

export function getDatabaseUrl() {
  return (process.env.SUPABASE_DB_URL || process.env.DATABASE_URL || '').trim();
}

export function isPostgresConfigured() {
  return Boolean(getDatabaseUrl());
}

export function getPool() {
  const connectionString = getDatabaseUrl();
  if (!connectionString) return null;
  if (!sharedPool) {
    const isLocal = /localhost|127\.0\.0\.1/i.test(connectionString);
    sharedPool = new Pool({
      connectionString,
      max: Math.max(1, Math.min(20, Number(process.env.PG_POOL_MAX || (isServerlessRuntime() ? 3 : 10)))),
      idleTimeoutMillis: isServerlessRuntime() ? 10_000 : 30_000,
      connectionTimeoutMillis: 8_000,
      ssl: isLocal ? false : { rejectUnauthorized: process.env.PG_SSL_REJECT_UNAUTHORIZED === 'true' },
    });
    sharedPool.on('error', (err) => {
      dbErrorCount += 1;
      lastDbError = err?.message || 'Unexpected pool error';
      logger.error('pg_pool_error', { error: lastDbError });
    });
  }
  return sharedPool;
}

export async function pgQuery(text, params = []) {
  const pool = getPool();
  if (!pool) throw new Error('PostgreSQL DATABASE_URL is not configured.');
  const started = Date.now();
  try {
    const result = await pool.query(text, params);
    return { ...result, latencyMs: Date.now() - started };
  } catch (err) {
    dbErrorCount += 1;
    lastDbError = err?.message || 'Query failure';
    logger.error('pg_query_failed', { error: lastDbError });
    throw err;
  }
}

export async function pgTransaction(fn) {
  const pool = getPool();
  if (!pool) throw new Error('PostgreSQL DATABASE_URL is not configured.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    dbErrorCount += 1;
    lastDbError = err?.message || 'Transaction failure';
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Executes a scoped query with PostgreSQL RLS session context applied inside a transaction.
 */
export async function withUserRls(userId, fn) {
  return pgTransaction(async (client) => {
    await client.query(`SELECT set_config('app.current_user_id', $1, true)`, [userId ? String(userId) : '']);
    return fn(client);
  });
}

export async function applyMigrations() {
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  if (!fs.existsSync(migrationsDir)) return { applied: [] };
  const files = fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  const applied = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, '');
    const exists = await pgQuery(
      `SELECT to_regclass('public.schema_migrations') AS tbl`
    );
    if (exists.rows[0]?.tbl) {
      const done = await pgQuery(`SELECT 1 FROM schema_migrations WHERE version = $1`, [version]);
      if (done.rowCount > 0) continue;
    }
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
    await pgTransaction(async (client) => {
      await client.query(sql);
      await client.query(
        `INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING`,
        [version]
      );
    });
    applied.push(version);
  }
  return { applied };
}

export async function getDatabaseResourceTelemetry() {
  const warnPct = Number(process.env.DB_WARN_THRESHOLD_PCT || 70);
  const critPct = Number(process.env.DB_CRITICAL_THRESHOLD_PCT || 85);
  const dbLimitMb = Math.max(50, Number(process.env.DB_STORAGE_LIMIT_MB || 500));

  const memMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const pool = getPool();

  if (!pool) {
    const dataFile = path.join(getRuntimeDataDir(), 'local-quiz-arena.json');
    const fileBytes = fs.existsSync(dataFile) ? fs.statSync(dataFile).size : 0;
    const usedMb = Number((fileBytes / (1024 * 1024)).toFixed(3));
    const usagePct = Number(((usedMb / dbLimitMb) * 100).toFixed(2));
    return {
      engine: 'local_persistent_store',
      supabaseConnected: false,
      latencyMs: 0,
      dbSizeBytes: fileBytes,
      dbSizeMb: usedMb,
      dbLimitMb,
      dbUsagePct: usagePct,
      storageAlertLevel: usagePct >= critPct ? 'critical' : usagePct >= warnPct ? 'warning' : 'ok',
      thresholds: { warnPct, critPct },
      poolConnections: { total: 0, idle: 0, waiting: 0, max: 0 },
      queryErrorCount: dbErrorCount,
      lastDbError,
      processMemoryMb: memMb,
    };
  }

  try {
    const started = Date.now();
    const sizeRes = await pool.query(`SELECT pg_database_size(current_database())::bigint AS bytes`);
    const latencyMs = Date.now() - started;
    const dbSizeBytes = Number(sizeRes.rows[0]?.bytes || 0);
    const usedMb = Number((dbSizeBytes / (1024 * 1024)).toFixed(3));
    const usagePct = Number(((usedMb / dbLimitMb) * 100).toFixed(2));
    return {
      engine: 'supabase_postgres',
      supabaseConnected: true,
      latencyMs,
      dbSizeBytes,
      dbSizeMb: usedMb,
      dbLimitMb,
      dbUsagePct: usagePct,
      storageAlertLevel: usagePct >= critPct ? 'critical' : usagePct >= warnPct ? 'warning' : 'ok',
      thresholds: { warnPct, critPct },
      poolConnections: {
        total: pool.totalCount,
        idle: pool.idleCount,
        waiting: pool.waitingCount,
        max: pool.options?.max || 10,
      },
      queryErrorCount: dbErrorCount,
      lastDbError,
      processMemoryMb: memMb,
    };
  } catch (err) {
    dbErrorCount += 1;
    lastDbError = err?.message || 'Telemetry query failed';
    return {
      engine: 'supabase_postgres_degraded',
      supabaseConnected: false,
      latencyMs: null,
      dbSizeBytes: 0,
      dbSizeMb: 0,
      dbLimitMb,
      dbUsagePct: 0,
      storageAlertLevel: 'warning',
      thresholds: { warnPct, critPct },
      poolConnections: { total: pool.totalCount, idle: pool.idleCount, waiting: pool.waitingCount, max: pool.options?.max || 10 },
      queryErrorCount: dbErrorCount,
      lastDbError,
      processMemoryMb: memMb,
    };
  }
}

export async function syncUserProgressionToPostgres(user, profile, userAchievements = []) {
  if (!user?.id) return { ok: false, skipped: true };
  if (!isPostgresConfigured()) {
    pendingSyncUserIds.delete(user.id);
    userSyncState.set(user.id, { state: 'local_only', lastSyncedAt: null, lastError: null, pendingSince: null });
    return { ok: false, skipped: true, syncStatus: getUserSyncStatus(user.id) };
  }
  try {
    await pgTransaction(async (client) => {
      await client.query(
        `INSERT INTO profiles (
           id, email, password_hash, nickname, name, role, avatar,
           is_guest, account_linked, linked_at, linked_from_guest_id, recovery_code_hash,
           email_verified, onboarding_completed, suspended_at, suspension_reason, created_at, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (id) DO UPDATE SET
           email = EXCLUDED.email,
           password_hash = EXCLUDED.password_hash,
           nickname = EXCLUDED.nickname,
           name = EXCLUDED.name,
           avatar = EXCLUDED.avatar,
           is_guest = EXCLUDED.is_guest,
           account_linked = EXCLUDED.account_linked,
           linked_at = EXCLUDED.linked_at,
           linked_from_guest_id = EXCLUDED.linked_from_guest_id,
           recovery_code_hash = EXCLUDED.recovery_code_hash,
           email_verified = EXCLUDED.email_verified,
           onboarding_completed = EXCLUDED.onboarding_completed,
           updated_at = NOW()`,
        [
          user.id, user.email || null, user.passwordHash || null,
          user.nickname || user.name, user.name, user.role || 'user', user.avatar || 'kaelen',
          Boolean(user.isGuest), Boolean(user.accountLinked), user.linkedAt || null, user.linkedFromGuestId || null,
          user.recoveryCodeHash || null, Boolean(user.emailVerified), Boolean(user.onboardingCompleted),
          user.suspendedAt || null, user.suspensionReason || null, user.createdAt || new Date().toISOString(),
          user.updatedAt || new Date().toISOString(),
        ]
      );
      if (profile) {
        await client.query(
          `INSERT INTO user_xp (user_id, xp, total_points, level, unlocked_rewards, games_played, games_won, mode_stats, last_active_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             xp = EXCLUDED.xp,
             total_points = EXCLUDED.total_points,
             level = EXCLUDED.level,
             unlocked_rewards = EXCLUDED.unlocked_rewards,
             games_played = EXCLUDED.games_played,
             games_won = EXCLUDED.games_won,
             mode_stats = EXCLUDED.mode_stats,
             last_active_at = EXCLUDED.last_active_at,
             updated_at = NOW()`,
          [
            user.id, profile.xp || 0, profile.totalPoints || 0, profile.level || 1,
            JSON.stringify(profile.unlockedRewards || []),
            profile.gamesPlayed || 0, profile.gamesWon || 0,
            JSON.stringify(profile.modeStats || {}), profile.lastActiveAt || new Date().toISOString(),
          ]
        );
        await client.query(
          `INSERT INTO user_streaks (user_id, current_streak, highest_streak, last_activity_date)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (user_id) DO UPDATE SET
             current_streak = EXCLUDED.current_streak,
             highest_streak = EXCLUDED.highest_streak,
             last_activity_date = EXCLUDED.last_activity_date`,
          [user.id, profile.currentStreak || 0, profile.highestStreak || 0, profile.lastActivityDate || null]
        );
      }
      for (const ua of userAchievements) {
        if (!ua?.id || !ua?.achievementId) continue;
        await client.query(
          `INSERT INTO user_achievements (id, user_id, achievement_id, unlocked_at)
           VALUES ($1,$2,$3,$4) ON CONFLICT (user_id, achievement_id) DO NOTHING`,
          [ua.id, user.id, ua.achievementId, ua.unlockedAt || new Date().toISOString()]
        );
      }
    });
    pendingSyncUserIds.delete(user.id);
    userSyncState.set(user.id, { state: 'synced', lastSyncedAt: new Date().toISOString(), lastError: null, pendingSince: null });
    return { ok: true, syncStatus: getUserSyncStatus(user.id) };
  } catch (err) {
    const msg = err?.message || 'Cloud database temporarily unavailable';
    const prev = userSyncState.get(user.id);
    pendingSyncUserIds.add(user.id);
    userSyncState.set(user.id, {
      state: 'pending_retry',
      lastSyncedAt: prev?.lastSyncedAt || null,
      lastError: msg,
      pendingSince: prev?.pendingSince || new Date().toISOString(),
    });
    logger.warn('supabase_sync_degraded', { userId: user.id, error: msg });
    return { ok: false, error: msg, syncStatus: getUserSyncStatus(user.id) };
  }
}

export async function flushPendingPostgresSync(resolveBundle) {
  if (!isPostgresConfigured() || pendingSyncUserIds.size === 0 || typeof resolveBundle !== 'function') return { flushed: 0, remaining: pendingSyncUserIds.size };
  let flushed = 0;
  for (const uid of [...pendingSyncUserIds]) {
    const bundle = resolveBundle(uid);
    if (!bundle?.user) {
      pendingSyncUserIds.delete(uid);
      continue;
    }
    const r = await syncUserProgressionToPostgres(bundle.user, bundle.profile, bundle.achievements || []);
    if (r.ok) flushed += 1;
    else break;
  }
  return { flushed, remaining: pendingSyncUserIds.size };
}

let cloudTablesEnsured = false;

export async function ensureCloudAppTables() {
  if (!isPostgresConfigured() || cloudTablesEnsured) return isPostgresConfigured();
  await pgQuery(`
    CREATE TABLE IF NOT EXISTS app_users (
      id TEXT PRIMARY KEY,
      email TEXT,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_app_users_email ON app_users (LOWER(email));

    CREATE TABLE IF NOT EXISTS app_sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      payload JSONB NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_quizzes (
      id TEXT PRIMARY KEY,
      creator_id TEXT,
      creator_email TEXT,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_app_quizzes_creator ON app_quizzes (creator_id);

    CREATE TABLE IF NOT EXISTS app_challenges (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL,
      creator_id TEXT,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  cloudTablesEnsured = true;
  return true;
}

export async function pgUpsertUser(user, profile = null) {
  if (!isPostgresConfigured() || !user?.id) return false;
  try {
    await ensureCloudAppTables();
    const payload = { user, ...(profile ? { profile } : {}) };
    await pgQuery(
      `INSERT INTO app_users (id, email, payload, updated_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email,
         payload = EXCLUDED.payload,
         updated_at = NOW()`,
      [user.id, user.email || null, JSON.stringify(payload)]
    );
    return true;
  } catch (err) {
    logger.warn('pg_upsert_user_failed', { userId: user?.id, error: err?.message });
    return false;
  }
}

export async function pgUpsertSession(session) {
  if (!isPostgresConfigured() || !session?.tokenHash) return false;
  try {
    await ensureCloudAppTables();
    await pgQuery(
      `INSERT INTO app_sessions (token_hash, user_id, payload, expires_at)
       VALUES ($1, $2, $3::jsonb, $4::timestamptz)
       ON CONFLICT (token_hash) DO UPDATE SET
         user_id = EXCLUDED.user_id,
         payload = EXCLUDED.payload,
         expires_at = EXCLUDED.expires_at`,
      [session.tokenHash, session.userId, JSON.stringify(session), session.expiresAt]
    );
    return true;
  } catch (err) {
    logger.warn('pg_upsert_session_failed', { error: err?.message });
    return false;
  }
}

export async function pgDeleteSession(tokenHash) {
  if (!isPostgresConfigured() || !tokenHash) return false;
  try {
    await ensureCloudAppTables();
    await pgQuery(`DELETE FROM app_sessions WHERE token_hash = $1`, [tokenHash]);
    return true;
  } catch {
    return false;
  }
}

export async function pgUpsertQuiz(quizWithQuestions) {
  if (!isPostgresConfigured() || !quizWithQuestions?.id) return false;
  try {
    await ensureCloudAppTables();
    await pgQuery(
      `INSERT INTO app_quizzes (id, creator_id, creator_email, payload, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         creator_id = EXCLUDED.creator_id,
         creator_email = COALESCE(EXCLUDED.creator_email, app_quizzes.creator_email),
         payload = EXCLUDED.payload,
         updated_at = NOW()`,
      [
        quizWithQuestions.id,
        quizWithQuestions.creatorId || null,
        quizWithQuestions.creatorEmail || null,
        JSON.stringify(quizWithQuestions),
      ]
    );
    return true;
  } catch (err) {
    logger.warn('pg_upsert_quiz_failed', { quizId: quizWithQuestions?.id, error: err?.message });
    return false;
  }
}

export async function pgDeleteQuiz(quizId) {
  if (!isPostgresConfigured() || !quizId) return false;
  try {
    await ensureCloudAppTables();
    await pgQuery(`DELETE FROM app_quizzes WHERE id = $1`, [quizId]);
    return true;
  } catch (err) {
    logger.warn('pg_delete_quiz_failed', { quizId, error: err?.message });
    return false;
  }
}

export async function pgUpsertChallenge(challenge) {
  if (!isPostgresConfigured() || !challenge?.id) return false;
  try {
    await ensureCloudAppTables();
    await pgQuery(
      `INSERT INTO app_challenges (id, code, creator_id, payload, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, NOW())
       ON CONFLICT (id) DO UPDATE SET
         payload = EXCLUDED.payload,
         updated_at = NOW()`,
      [challenge.id, challenge.code, challenge.creatorId || null, JSON.stringify(challenge)]
    );
    return true;
  } catch (err) {
    logger.warn('pg_upsert_challenge_failed', { error: err?.message });
    return false;
  }
}

export async function pgLoadCloudAppState() {
  if (!isPostgresConfigured()) return null;
  try {
    await ensureCloudAppTables();
    const [uRes, sRes, qRes, cRes] = await Promise.all([
      pgQuery(`SELECT payload FROM app_users`),
      pgQuery(`SELECT payload FROM app_sessions WHERE expires_at > NOW()`),
      pgQuery(`SELECT payload FROM app_quizzes ORDER BY updated_at DESC`),
      pgQuery(`SELECT payload FROM app_challenges ORDER BY updated_at DESC`),
    ]);
    return {
      users: uRes.rows.map((r) => r.payload?.user).filter(Boolean),
      profiles: uRes.rows.map((r) => r.payload?.profile).filter(Boolean),
      sessions: sRes.rows.map((r) => r.payload).filter(Boolean),
      quizzes: qRes.rows.map((r) => r.payload).filter(Boolean),
      challenges: cRes.rows.map((r) => r.payload).filter(Boolean),
    };
  } catch (err) {
    logger.warn('pg_load_cloud_state_failed', { error: err?.message });
    return null;
  }
}

export async function closePostgresPool() {
  if (sharedPool) {
    await sharedPool.end().catch(() => {});
    sharedPool = null;
  }
}
