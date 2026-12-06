import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localStore } from '../server/db.mjs';
import { createDatabaseBackup } from '../server/backups.mjs';
import { applyMigrations, closePostgresPool, getPool, isPostgresConfigured } from '../server/postgres.mjs';

function toUuidOrNull(v) {
  if (!v) return null;
  const s = String(v);
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s) ? s : null;
}

/**
 * Migrates strictly player identity (guest & linked), display/nickname, avatar,
 * account-linking metadata, total XP, total points, level, unlocked rewards,
 * streaks, and achievements into Supabase PostgreSQL.
 */
export async function migrateJsonSnapshotToPostgres(pool, snapshot) {
  const client = await pool.connect();
  const report = { migrated: {} };
  try {
    await client.query('BEGIN');

    const validUserIds = new Set();
    let usersCount = 0;
    for (const u of snapshot.users || []) {
      const uid = toUuidOrNull(u.id);
      if (!uid) continue;
      validUserIds.add(uid);
      await client.query(
        `INSERT INTO profiles (
           id, email, password_hash, nickname, name, role, avatar,
           is_guest, account_linked, linked_at, linked_from_guest_id, recovery_code_hash,
           email_verified, onboarding_completed, suspended_at, suspension_reason, created_at, updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         ON CONFLICT (id) DO NOTHING`,
        [
          uid, u.email || null, u.passwordHash || null, u.nickname || u.name, u.name,
          u.role || 'user', u.avatar || 'kaelen',
          Boolean(u.isGuest), Boolean(u.accountLinked), u.linkedAt || null, toUuidOrNull(u.linkedFromGuestId),
          u.recoveryCodeHash || null, Boolean(u.emailVerified), Boolean(u.onboardingCompleted),
          u.suspendedAt || null, u.suspensionReason || null, u.createdAt || new Date().toISOString(),
          u.updatedAt || new Date().toISOString(),
        ]
      );
      await client.query(
        `INSERT INTO user_settings (user_id, analytics_opt_out, region, locale) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING`,
        [uid, Boolean(u.analyticsOptOut), u.region || 'global', ['en', 'hi', 'es'].includes(u.locale) ? u.locale : 'en']
      );
      await client.query(
        `INSERT INTO user_preferences (user_id, reduced_motion, low_bandwidth, sound_pack) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING`,
        [uid, Boolean(u.preferences?.reducedMotion), Boolean(u.preferences?.lowBandwidth), u.preferences?.soundPack || 'default']
      );
      usersCount += 1;
    }
    report.migrated.profiles = usersCount;

    let xpCount = 0;
    for (const p of snapshot.userProfiles || []) {
      const uid = toUuidOrNull(p.userId);
      if (!uid || !validUserIds.has(uid)) continue;
      await client.query(
        `INSERT INTO user_xp (user_id, xp, total_points, level, unlocked_rewards, games_played, games_won, mode_stats, last_active_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (user_id) DO NOTHING`,
        [
          uid, p.xp || 0, p.totalPoints || 0, p.level || 1,
          JSON.stringify(p.unlockedRewards || []),
          p.gamesPlayed || 0, p.gamesWon || 0, JSON.stringify(p.modeStats || {}),
          p.lastActiveAt || new Date().toISOString(), new Date().toISOString(),
        ]
      );
      await client.query(
        `INSERT INTO user_streaks (user_id, current_streak, highest_streak, last_activity_date)
         VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING`,
        [uid, p.currentStreak || 0, p.highestStreak || 0, p.lastActivityDate || null]
      );
      xpCount += 1;
    }
    report.migrated.user_xp = xpCount;

    let achCount = 0;
    for (const ua of snapshot.userAchievements || []) {
      const id = toUuidOrNull(ua.id);
      const uid = toUuidOrNull(ua.userId);
      if (!id || !uid || !validUserIds.has(uid) || !ua.achievementId) continue;
      await client.query(
        `INSERT INTO user_achievements (id, user_id, achievement_id, unlocked_at)
         VALUES ($1, $2, $3, $4) ON CONFLICT (user_id, achievement_id) DO NOTHING`,
        [id, uid, ua.achievementId, ua.unlockedAt || new Date().toISOString()]
      );
      achCount += 1;
    }
    report.migrated.user_achievements = achCount;

    const countsCheck = await client.query(`
      SELECT
        (SELECT COUNT(*) FROM profiles)::int AS profiles,
        (SELECT COUNT(*) FROM user_xp)::int AS user_xp,
        (SELECT COUNT(*) FROM user_streaks)::int AS user_streaks,
        (SELECT COUNT(*) FROM user_achievements)::int AS user_achievements
    `);
    report.verifiedCounts = countsCheck.rows[0];
    await client.query('COMMIT');
    return report;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  (async () => {
    if (!isPostgresConfigured()) {
      console.error('DATABASE_URL or SUPABASE_DB_URL must be configured in environment before migrating.');
      process.exit(1);
    }
    const backup = await createDatabaseBackup(localStore, 'pre-supabase-migration');
    console.log(`1. Verified pre-migration backup created: ${backup.filename}`);
    const mig = await applyMigrations();
    console.log(`2. Applied SQL migrations: ${mig.applied.length ? mig.applied.join(', ') : 'all up to date'}`);
    const pool = getPool();
    const res = await migrateJsonSnapshotToPostgres(pool, localStore.exportSnapshot());
    console.log('3. Guest & linked player progression migrated cleanly:', JSON.stringify(res));
    await closePostgresPool();
  })().catch(async (err) => {
    console.error('Migration failed:', err);
    await closePostgresPool();
    process.exit(1);
  });
}
