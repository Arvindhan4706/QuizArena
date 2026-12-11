import { localStore } from './db.mjs';
import { applyMigrations, getPool, isPostgresConfigured, pgTransaction } from './postgres.mjs';
import { logger } from './logger.mjs';

export const CLOUD_COLLECTION_KEYS = [
  'users',
  'userSessions',
  'authTokens',
  'userProfiles',
  'achievements',
  'userAchievements',
  'categories',
  'quizzes',
  'questions',
  'quizVersions',
  'gameSessions',
  'gameParticipants',
  'classrooms',
  'classroomMembers',
  'classroomAssignments',
  'classroomAssignmentProgress',
  'tournaments',
  'friendships',
  'clans',
  'rewardLedger',
  'contentReports',
  'auditLogs',
];

let schemaReadyPromise = null;

export async function ensureServerlessSchema() {
  if (!isPostgresConfigured()) return false;
  if (!schemaReadyPromise) {
    schemaReadyPromise = applyMigrations()
      .then(() => true)
      .catch((err) => {
        schemaReadyPromise = null;
        logger.error('serverless_schema_init_failed', { error: err?.message || String(err) });
        throw err;
      });
  }
  return schemaReadyPromise;
}

function getItemIdentity(collectionKey, item) {
  if (!item || typeof item !== 'object') return null;
  if (item.id !== undefined && item.id !== null) return `id:${item.id}`;
  if (collectionKey === 'userProfiles' && item.userId) return `userId:${item.userId}`;
  if (collectionKey === 'userSessions' && item.token) return `token:${item.token}`;
  if (collectionKey === 'authTokens' && item.tokenHash) return `tokenHash:${item.tokenHash}`;
  if (collectionKey === 'rewardLedger' && item.key) return `key:${item.key}`;
  if (collectionKey === 'classroomMembers' && item.classroomId && item.userId) {
    return `cm:${item.classroomId}:${item.userId}`;
  }
  if (collectionKey === 'classroomAssignmentProgress' && item.assignmentId && item.userId) {
    return `cap:${item.assignmentId}:${item.userId}`;
  }
  return null;
}

function mergeCollectionItems(collectionKey, beforeItems, afterItems, currentDbItems) {
  const beforeMap = new Map();
  for (const item of beforeItems || []) {
    const k = getItemIdentity(collectionKey, item);
    if (k === null) return afterItems; // Fallback to full array replacement if keyless
    beforeMap.set(k, JSON.stringify(item));
  }

  const afterMap = new Map();
  const changedOrAdded = new Map();
  for (const item of afterItems || []) {
    const k = getItemIdentity(collectionKey, item);
    if (k === null) return afterItems;
    const serialized = JSON.stringify(item);
    afterMap.set(k, item);
    if (beforeMap.get(k) !== serialized) {
      changedOrAdded.set(k, item);
    }
  }

  const deletedKeys = new Set();
  for (const k of beforeMap.keys()) {
    if (!afterMap.has(k)) deletedKeys.add(k);
  }

  if (changedOrAdded.size === 0 && deletedKeys.size === 0) {
    return currentDbItems;
  }

  const merged = [];
  const seen = new Set();

  // Preserve ordering: newly unshifted items (like gameSessions) stay at top if added first
  for (const [k, item] of changedOrAdded.entries()) {
    if (!beforeMap.has(k) && afterItems[0] === item) {
      merged.push(item);
      seen.add(k);
    }
  }

  for (const dbItem of currentDbItems || []) {
    const k = getItemIdentity(collectionKey, dbItem);
    if (k === null) continue;
    if (deletedKeys.has(k) || seen.has(k)) continue;
    if (changedOrAdded.has(k)) {
      merged.push(changedOrAdded.get(k));
      seen.add(k);
    } else {
      merged.push(dbItem);
      seen.add(k);
    }
  }

  for (const [k, item] of changedOrAdded.entries()) {
    if (!seen.has(k)) {
      merged.push(item);
      seen.add(k);
    }
  }

  return merged;
}

export async function hydrateLocalStoreFromCloud() {
  if (!isPostgresConfigured()) return { hydrated: false };
  await ensureServerlessSchema();
  const pool = getPool();
  if (!pool) return { hydrated: false };

  const res = await pool.query(`SELECT collection_key, items FROM serverless_collections`);
  const existingKeys = new Set();
  for (const row of res.rows) {
    if (Array.isArray(row.items)) {
      localStore.data[row.collection_key] = row.items;
      existingKeys.add(row.collection_key);
    }
  }

  // Bootstrap users & profiles from primary Supabase tables if serverless_collections is brand new
  if (!existingKeys.has('users')) {
    const profRes = await pool.query(`SELECT * FROM profiles`).catch(() => ({ rows: [] }));
    if (profRes.rows.length > 0 && localStore.data.users.length === 0) {
      const xpRes = await pool.query(`SELECT * FROM user_xp`).catch(() => ({ rows: [] }));
      const streakRes = await pool.query(`SELECT * FROM user_streaks`).catch(() => ({ rows: [] }));
      const achRes = await pool.query(`SELECT * FROM user_achievements`).catch(() => ({ rows: [] }));
      const xpByUid = new Map(xpRes.rows.map((r) => [r.user_id, r]));
      const stByUid = new Map(streakRes.rows.map((r) => [r.user_id, r]));

      localStore.data.users = profRes.rows.map((r) => ({
        id: r.id,
        email: r.email || null,
        passwordHash: r.password_hash || null,
        nickname: r.nickname || r.name,
        name: r.name,
        role: r.role || 'user',
        avatar: r.avatar || 'kaelen',
        isGuest: Boolean(r.is_guest),
        accountLinked: Boolean(r.account_linked),
        linkedAt: r.linked_at ? new Date(r.linked_at).toISOString() : null,
        linkedFromGuestId: r.linked_from_guest_id || null,
        recoveryCodeHash: r.recovery_code_hash || null,
        emailVerified: Boolean(r.email_verified),
        onboardingCompleted: Boolean(r.onboarding_completed),
        suspendedAt: r.suspended_at ? new Date(r.suspended_at).toISOString() : null,
        suspensionReason: r.suspension_reason || null,
        createdAt: r.created_at ? new Date(r.created_at).toISOString() : new Date().toISOString(),
        updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : new Date().toISOString(),
      }));

      localStore.data.userProfiles = profRes.rows.map((r) => {
        const xp = xpByUid.get(r.id);
        const st = stByUid.get(r.id);
        return {
          userId: r.id,
          xp: xp?.xp || 0,
          totalPoints: Number(xp?.total_points || 0),
          level: xp?.level || 1,
          unlockedRewards: Array.isArray(xp?.unlocked_rewards) ? xp.unlocked_rewards : [],
          currentStreak: st?.current_streak || 0,
          highestStreak: st?.highest_streak || 0,
          lastActivityDate: st?.last_activity_date ? String(st.last_activity_date).slice(0, 10) : undefined,
          gamesPlayed: xp?.games_played || 0,
          gamesWon: xp?.games_won || 0,
          modeStats: xp?.mode_stats && typeof xp.mode_stats === 'object' ? xp.mode_stats : {},
          lastActiveAt: xp?.last_active_at ? new Date(xp.last_active_at).toISOString() : new Date().toISOString(),
        };
      });

      localStore.data.userAchievements = achRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        achievementId: r.achievement_id,
        unlockedAt: r.unlocked_at ? new Date(r.unlocked_at).toISOString() : new Date().toISOString(),
      }));
    }
  }

  localStore.ensureDefaults();
  return { hydrated: true };
}

export function captureStoreBaseline() {
  const baseline = new Map();
  for (const key of CLOUD_COLLECTION_KEYS) {
    baseline.set(key, JSON.stringify(localStore.data[key] || []));
  }
  return baseline;
}

export async function flushDirtyStoreToCloud(baseline) {
  await localStore.flush();
  if (!isPostgresConfigured() || !baseline) return { syncedKeys: [] };

  const dirtyKeys = [];
  for (const key of CLOUD_COLLECTION_KEYS) {
    const currentSerialized = JSON.stringify(localStore.data[key] || []);
    if (currentSerialized !== baseline.get(key)) {
      dirtyKeys.push(key);
    }
  }

  if (dirtyKeys.length === 0) return { syncedKeys: [] };

  await pgTransaction(async (client) => {
    for (const key of dirtyKeys) {
      const beforeItems = JSON.parse(baseline.get(key) || '[]');
      const afterItems = localStore.data[key] || [];
      const existing = await client.query(
        `SELECT items FROM serverless_collections WHERE collection_key = $1 FOR UPDATE`,
        [key]
      );
      const currentDbItems = existing.rows[0]?.items || [];
      const merged = existing.rowCount > 0
        ? mergeCollectionItems(key, beforeItems, afterItems, currentDbItems)
        : afterItems;

      await client.query(
        `INSERT INTO serverless_collections (collection_key, items, version, updated_at)
         VALUES ($1, $2::jsonb, 1, NOW())
         ON CONFLICT (collection_key) DO UPDATE SET
           items = EXCLUDED.items,
           version = serverless_collections.version + 1,
           updated_at = NOW()`,
        [key, JSON.stringify(merged)]
      );
      localStore.data[key] = merged;
    }
  });

  return { syncedKeys: dirtyKeys };
}

let cloudStoreLock = Promise.resolve();

function withCloudStoreLock(fn) {
  const next = cloudStoreLock.then(fn, fn);
  cloudStoreLock = next.catch(() => {});
  return next;
}

export async function runWithCloudStore(isReadOnly, handlerFn) {
  if (!isPostgresConfigured()) {
    return handlerFn();
  }
  return withCloudStoreLock(async () => {
    await hydrateLocalStoreFromCloud();
    if (isReadOnly) {
      return handlerFn();
    }
    const baseline = captureStoreBaseline();
    try {
      return await handlerFn();
    } finally {
      await flushDirtyStoreToCloud(baseline);
    }
  });
}
