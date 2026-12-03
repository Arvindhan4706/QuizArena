import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseBackup, restoreBackupFile, verifyBackupFile } from '../server/backups.mjs';

async function main() {
  console.log('=== Andzee Isolated Backup & Restore Verification ===');

  const sampleUsers = [{ id: 'u-bkp-1', name: 'BackupHero', nickname: 'BackupHero', isGuest: true }];
  const sampleProfiles = [{ userId: 'u-bkp-1', xp: 750, totalPoints: 1200, level: 4, unlockedRewards: ['reward:first-match'] }];
  const sampleAchievements = [{ id: 'ua-1', userId: 'u-bkp-1', achievementId: 'first-game', unlockedAt: new Date().toISOString() }];

  const sourceStore = {
    exportSnapshot: () => ({
      users: sampleUsers,
      userSessions: [],
      authTokens: [],
      userProfiles: sampleProfiles,
      achievements: [],
      userAchievements: sampleAchievements,
    }),
  };

  // 1. Create verified backup
  const bkp = await createDatabaseBackup(sourceStore, 'isolated-test');
  assert.ok(bkp.filename);
  assert.equal(bkp.integrityValid, true);
  assert.equal(bkp.counts.users, 1);
  assert.equal(bkp.counts.userProfiles, 1);

  const verified = await verifyBackupFile(bkp.filename);
  assert.equal(verified.integrityValid, true);

  // 2. Restore into isolated target store (never touching real localStore)
  let restoredPayload = null;
  const isolatedTarget = {
    exportSnapshot: () => ({ users: [], userSessions: [], authTokens: [], userProfiles: [], achievements: [], userAchievements: [] }),
    restoreSnapshot(payload) {
      restoredPayload = payload;
    },
    flush: async () => {},
  };
  const res = await restoreBackupFile(isolatedTarget, bkp.filename);
  assert.equal(res.restoredFrom, bkp.filename);
  assert.equal(restoredPayload.users[0].nickname, 'BackupHero');
  assert.equal(restoredPayload.userProfiles[0].xp, 750);
  assert.equal(restoredPayload.userAchievements.length, 1);

  // 3. Tamper detection: corrupting backup must reject restore
  const bkpPath = path.resolve(process.cwd(), 'data', 'backups', bkp.filename);
  const raw = JSON.parse(fs.readFileSync(bkpPath, 'utf8'));
  raw.payload.userProfiles[0].xp = 999999;
  fs.writeFileSync(bkpPath, JSON.stringify(raw), 'utf8');
  await assert.rejects(() => restoreBackupFile(isolatedTarget, bkp.filename), /integrity check failed/i);

  fs.unlinkSync(bkpPath);
  console.log('✓ Isolated backup creation, SHA-256 verification, isolated restore, and tamper rejection passed!');
}

main().catch((err) => {
  console.error('❌ Backup test failed:', err);
  process.exit(1);
});
