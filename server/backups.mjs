import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { getRuntimeDataDir } from './env.mjs';
import { logger } from './logger.mjs';

const BACKUP_DIR = path.join(getRuntimeDataDir(), 'backups');
const SAFE_BACKUP_NAME = /^quizarena-backup-[A-Za-z0-9._-]+\.json$/;

function getRetentionCount() {
  const parsed = Number(process.env.BACKUP_RETENTION_COUNT || 10);
  return Number.isFinite(parsed) && parsed >= 2 && parsed <= 100 ? Math.floor(parsed) : 10;
}

function computePayloadHash(payload) {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

function summarizeCounts(payload) {
  const counts = {};
  for (const [k, v] of Object.entries(payload || {})) {
    if (Array.isArray(v)) counts[k] = v.length;
  }
  return counts;
}

export async function createDatabaseBackup(localStore, reason = 'manual') {
  try {
    await fs.promises.mkdir(BACKUP_DIR, { recursive: true });
    const payload = localStore.exportSnapshot();
    const sha256 = computePayloadHash(payload);
    const createdAt = new Date().toISOString();
    const filename = `quizarena-backup-${createdAt.replace(/[:.]/g, '-')}.json`;
    const filePath = path.join(BACKUP_DIR, filename);
    const tempPath = `${filePath}.tmp`;

    const envelope = {
      formatVersion: 1,
      engine: 'local_persistent_store',
      reason,
      createdAt,
      sha256,
      counts: summarizeCounts(payload),
      payload,
    };

    await fs.promises.writeFile(tempPath, JSON.stringify(envelope, null, 2), 'utf8');
    await fs.promises.rename(tempPath, filePath);

    const files = (await fs.promises.readdir(BACKUP_DIR)).filter((f) => SAFE_BACKUP_NAME.test(f)).sort().reverse();
    for (const stale of files.slice(getRetentionCount())) {
      await fs.promises.unlink(path.join(BACKUP_DIR, stale)).catch(() => {});
    }

    const stat = await fs.promises.stat(filePath);
    logger.info('database_backup_created', { filename, reason, sizeBytes: stat.size });
    return {
      filename,
      sizeBytes: stat.size,
      createdAt,
      reason,
      engine: 'local_persistent_store',
      sha256,
      integrityValid: true,
      counts: envelope.counts,
    };
  } catch (err) {
    logger.error('database_backup_failed', { reason, error: err?.message || String(err) });
    throw err;
  }
}

export async function verifyBackupFile(filename) {
  if (!SAFE_BACKUP_NAME.test(filename)) throw new Error('Invalid backup filename.');
  const filePath = path.join(BACKUP_DIR, filename);
  if (!fs.existsSync(filePath)) throw new Error('Backup file not found.');
  const stat = await fs.promises.stat(filePath);
  const parsed = JSON.parse(await fs.promises.readFile(filePath, 'utf8'));
  const integrityValid = Boolean(parsed.sha256 && parsed.sha256 === computePayloadHash(parsed.payload));
  return {
    filename,
    sizeBytes: stat.size,
    createdAt: String(parsed.createdAt || stat.mtime.toISOString()),
    reason: String(parsed.reason || 'unknown'),
    engine: String(parsed.engine || 'local_persistent_store'),
    sha256: String(parsed.sha256 || ''),
    integrityValid,
    counts: parsed.counts || {},
  };
}

export async function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  const files = (await fs.promises.readdir(BACKUP_DIR)).filter((f) => SAFE_BACKUP_NAME.test(f)).sort().reverse();
  const out = [];
  for (const f of files) {
    try { out.push(await verifyBackupFile(f)); } catch {}
  }
  return out;
}

export async function restoreBackupFile(localStore, filename) {
  const meta = await verifyBackupFile(filename);
  if (!meta.integrityValid) throw new Error('Backup integrity check failed.');
  const safety = await createDatabaseBackup(localStore, 'pre_restore_safety');
  const parsed = JSON.parse(await fs.promises.readFile(path.join(BACKUP_DIR, filename), 'utf8'));
  localStore.restoreSnapshot(parsed.payload);
  await localStore.flush();
  return { restoredFrom: filename, safetyBackup: safety.filename };
}
